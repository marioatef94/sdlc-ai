import * as fs from "node:fs";
import * as path from "node:path";
import { checkbox } from "@inquirer/prompts";
import { parse as parseYaml } from "yaml";
import { POIMEN_VERSION } from "../version.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { prepareConfigurationCommand, postValidateConfiguration, type PreparedConfiguration } from "./config-command.js";
import { applyPlanWithValidation } from "../materialization/executor.js";
import { planDeletes, planHasConflicts, planWrites, validatePlannedContent } from "../materialization/planner.js";
import { CLASSIFICATION_LABEL, ledgerPath, withLedgerEntry } from "../materialization/generation-ledger.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { diffStats, unifiedDiff } from "../utils/text-diff.js";
import { poimenPromptTheme } from "../ui/prompt-theme.js";
import type { Deps, PlanEntry } from "../types/index.js";

export interface UpgradeOptions {
  workspace?: string;
  root?: string;
  all?: boolean;
  dryRun?: boolean;
  yes?: boolean;
  /** Print a full unified diff for each generated-file conflict. */
  diff?: boolean;
  /** Explicit per-file conflict decisions: `<path>=generated|keep` (requires --workspace). */
  resolve?: string[];
}

interface WorkspaceCandidate {
  root: string;
  version: string;
  agents: string[];
  state: "current" | "outdated" | "newer" | "unknown";
}

interface ParsedVersion {
  parts: [number, number, number];
  prerelease: string[];
}

/** Compare SemVer precedence, including prerelease identifiers (beta.2 > beta.1). */
function parseVersion(version: string): ParsedVersion | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version);
  if (!match) return null;
  const parts = [Number(match[1]), Number(match[2]), Number(match[3])] as [number, number, number];
  if (!parts.every(Number.isSafeInteger)) return null;
  const prerelease = match[4]?.split(".") ?? [];
  if (prerelease.some(part => !part || (/^\d+$/.test(part) && part.length > 1 && part.startsWith("0")))) return null;
  return { parts, prerelease };
}

function comparePrerelease(left: string[], right: string[]): number {
  if (!left.length && right.length) return 1; // stable release comes after prerelease
  if (left.length && !right.length) return -1;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if (left[i] === undefined) return -1;
    if (right[i] === undefined) return 1;
    const a = left[i]!;
    const b = right[i]!;
    const numericA = /^\d+$/.test(a), numericB = /^\d+$/.test(b);
    if (numericA !== numericB) return numericA ? -1 : 1;
    if (a !== b) {
      if (numericA) return a.length === b.length ? (a < b ? -1 : 1) : (a.length < b.length ? -1 : 1);
      return a < b ? -1 : 1;
    }
  }
  return 0;
}

function compareVersions(existing: string, target: string): number | null {
  const left = parseVersion(existing), right = parseVersion(target);
  if (!left || !right) return null;
  for (let i = 0; i < 3; i++) {
    if (left.parts[i] !== right.parts[i]) return left.parts[i]! < right.parts[i]! ? -1 : 1;
  }
  return comparePrerelease(left.prerelease, right.prerelease);
}

function versionParts(version: string): number[] | null {
  return parseVersion(version)?.parts ?? null;
}

function classifyVersion(version: string): WorkspaceCandidate["state"] {
  const comparison = compareVersions(version, POIMEN_VERSION);
  return comparison === null ? "unknown" : comparison < 0 ? "outdated" : comparison > 0 ? "newer" : "current";
}

function inspect(root: string): WorkspaceCandidate | undefined {
  const result = discoverNamespace(root);
  if (result.status !== "configured") return undefined;
  const projectFile = path.join(root, projectPath(result.ns, "project.yaml"));
  if (!fs.existsSync(projectFile)) return undefined;
  try {
    const doc = parseYaml(fs.readFileSync(projectFile, "utf8")) as Record<string, any>;
    const agents = Object.entries<any>(doc?.ai_agents ?? {})
      .filter(([, value]) => value?.enabled === true).map(([id]) => id);
    return {
      root: fs.realpathSync(root),
      version: result.manifest.engine.cli_version ?? "unknown",
      agents,
      state: classifyVersion(result.manifest.engine.cli_version ?? "unknown"),
    };
  } catch {
    return undefined;
  }
}

/**
 * Bounded local discovery: current repo and siblings by default, or only
 * the selected scan root and its immediate children when --root is set. No arbitrary whole-disk crawl or symlink following.
 */
export function discoverUpgradeWorkspaces(cwd: string, root?: string): WorkspaceCandidate[] {
  const anchor = path.resolve(root ?? path.dirname(path.resolve(cwd)));
  const candidates = new Set(root ? [anchor] : [path.resolve(cwd), anchor]);
  let children: fs.Dirent[] = [];
  try { children = fs.readdirSync(anchor, { withFileTypes: true }); } catch { /* unavailable root */ }
  for (const entry of children) {
    if (entry.isDirectory() && !entry.isSymbolicLink()) candidates.add(path.join(anchor, entry.name));
  }
  const unique = new Map<string, WorkspaceCandidate>();
  for (const candidate of candidates) {
    const item = inspect(candidate);
    if (item) unique.set(item.root, item);
  }
  return [...unique.values()].sort((a, b) => a.root.localeCompare(b.root));
}

interface PreparedUpgrade {
  candidate: WorkspaceCandidate;
  configuration: PreparedConfiguration;
  changeCount: number;
}

export type Resolution = "generated" | "keep";

/** Parse repeatable `--resolve <path>=generated|keep` values into a per-file decision map. */
export function parseResolutions(values: readonly string[] = []): { resolutions: Map<string, Resolution>; errors: string[] } {
  const resolutions = new Map<string, Resolution>();
  const errors: string[] = [];
  for (const value of values) {
    const match = /^(.+)=(generated|keep)$/.exec(value.trim());
    if (!match) { errors.push(`Invalid --resolve "${value}": expected <path>=generated or <path>=keep.`); continue; }
    const relPath = match[1]!.replace(/\\/g, "/").replace(/^\.\//, "");
    if (path.posix.isAbsolute(relPath) || relPath.split("/").includes("..")) { errors.push(`Invalid --resolve path "${match[1]}": use a workspace-relative path.`); continue; }
    if (resolutions.has(relPath) && resolutions.get(relPath) !== match[2]) { errors.push(`Contradictory --resolve decisions for ${relPath}.`); continue; }
    resolutions.set(relPath, match[2] as Resolution);
  }
  return { resolutions, errors };
}

function backupStamp(now: string): string {
  return now.replace(/[:.]/g, "-");
}

/**
 * Apply explicit per-file decisions to generated-file conflicts. Only a
 * CONFLICT that carries a fresh render can be resolved here; every other
 * blocker still needs manual repair. `generated` stages a backup of the local
 * file under the machine-local backups directory in the same atomic apply;
 * `keep` is one-shot and leaves the ledger record untouched.
 */
function applyResolutions(configuration: PreparedConfiguration, resolutions: Map<string, Resolution>, deps: Deps): string[] {
  const { plan, target, ns } = configuration;
  const problems: string[] = [];
  const backupRoot = localPath(ns, `upgrade-backups/${backupStamp(deps.now())}`);
  const resolved: PlanEntry[] = [];
  for (const [relPath, decision] of resolutions) {
    const entry = plan.entries.find(candidate => candidate.path === relPath);
    if (!entry || entry.action !== "CONFLICT") {
      problems.push(`--resolve ${relPath}: not a current upgrade conflict (rerun --dry-run to see current conflicts).`);
      continue;
    }
    if (entry.proposedContent === undefined) {
      problems.push(`--resolve ${relPath}: this blocker is not a generated-file conflict and must be repaired manually (${entry.reason}).`);
      continue;
    }
    if (decision === "keep") {
      entry.action = "PRESERVE";
      entry.reason = "explicit --resolve keep: local file left unchanged for this run only; it is reported again on the next upgrade";
      continue;
    }
    const local = readTextIfExists(path.join(target.root, relPath));
    const backupPath = `${backupRoot}/${relPath}`;
    entry.action = "UPDATE";
    entry.desiredContent = entry.proposedContent;
    entry.reason = `explicit --resolve generated: replace with the current render; local copy backed up to ${backupPath}`;
    resolved.push(entry);
    if (local !== undefined) {
      plan.entries.push({ path: backupPath, owner: "core", action: "CREATE", reason: `backup of ${relPath} before explicit --resolve generated`, desiredContent: local });
    }
  }
  if (problems.length) return problems;
  configuration.plan = withLedgerEntry(plan, target, ns);
  // Re-validate only the content this resolution newly schedules (backups are verbatim local copies).
  const ledger = configuration.plan.entries.filter(entry => entry.path === ledgerPath(ns) && (entry.action === "CREATE" || entry.action === "UPDATE"));
  validatePlannedContent(configuration.ctx, ns, { entries: [...resolved, ...ledger] }, new SchemaValidator(configuration.ctx));
  return [];
}

function reportConflict(entry: PlanEntry, root: string, opts: Pick<UpgradeOptions, "diff">, deps: Deps): void {
  const label = entry.classification ? ` (${CLASSIFICATION_LABEL[entry.classification]})` : "";
  deps.err(`    ${entry.action} ${entry.path} [${entry.owner}]${label}: ${entry.reason}`);
  if (entry.proposedContent === undefined) return;
  const local = readTextIfExists(path.join(root, entry.path)) ?? "";
  const stats = diffStats(local, entry.proposedContent);
  deps.err(stats.lineEndingsOnly
    ? "      current render differs only in line endings"
    : `      current render vs local file: +${stats.added} -${stats.removed} line(s)${opts.diff ? "" : " (use --diff to show)"}`);
  if (opts.diff) {
    for (const line of unifiedDiff(local, entry.proposedContent, `local/${entry.path}`, `render/${entry.path}`)) deps.err(`      ${line}`);
  }
}

/** Plan every selected workspace before asking permission to change any of them. */
function previewUpgrade(candidate: WorkspaceCandidate, deps: Deps, opts: Pick<UpgradeOptions, "diff">, resolutions: Map<string, Resolution>): PreparedUpgrade | undefined {
  deps.out("");
  deps.out(`Workspace: ${candidate.root}`);
  deps.out(`  Installed CLI: ${POIMEN_VERSION} | Workspace CLI: ${candidate.version} (${candidate.state})`);
  if (candidate.state === "current") deps.out("  Same version: generated files are still compared by content; a matching version is not proof they are identical.");
  const source = versionParts(candidate.version);
  const target = versionParts(POIMEN_VERSION);
  if (source && target && (source[0] !== target[0] || source[1] !== target[1])) {
    deps.err("  BLOCKED: cross-release migration needs an explicit compatibility recipe; no implicit conversion.");
    return undefined;
  }
  if (candidate.state === "newer" || candidate.state === "unknown") {
    deps.err("  BLOCKED: workspace version cannot be safely migrated with this CLI.");
    return undefined;
  }
  if (!candidate.agents.length) {
    deps.err("  BLOCKED: no enabled AI coding agents found.");
    return undefined;
  }
  const configuration = prepareConfigurationCommand(candidate.root, {
    agents: candidate.agents, dryRun: true, yes: false,
  }, deps);
  if (!configuration) return undefined;
  if (resolutions.size) {
    const problems = applyResolutions(configuration, resolutions, deps);
    if (problems.length) {
      deps.err(`  BLOCKED: ${problems.length} --resolve decision(s) could not be applied. No changes applied.`);
      for (const problem of problems) deps.err(`    ${problem}`);
      return undefined;
    }
  }
  const conflicts = configuration.plan.entries.filter(e => e.action === "CONFLICT");
  const removals = planDeletes(configuration.plan);
  // Exact-match retired workflow cleanup already checked file ownership.
  // Never extend this exception to arbitrary DELETE entries or user files.
  const safeRetiredKnowledge = (entry: (typeof removals)[number]): boolean =>
    entry.reason === "retire old Poimen-managed knowledge command materialization (D-087)" &&
    /-workspace-knowledge(?:\/|\.toml$)/.test(entry.path);
  const unsupportedRemovals = removals.filter(entry => !safeRetiredKnowledge(entry));
  if (planHasConflicts(configuration.plan) || unsupportedRemovals.length) {
    deps.err(`  BLOCKED: ${conflicts.length} conflicts and ${unsupportedRemovals.length} unsupported removal(s). No changes applied.`);
    for (const entry of [...conflicts, ...unsupportedRemovals]) reportConflict(entry, candidate.root, opts, deps);
    deps.err("  Resolve conflicts individually after reviewing local changes; never overwrite generated files blindly.");
    if (conflicts.some(entry => entry.proposedContent !== undefined)) {
      deps.err("  Review each difference with --dry-run --diff, then decide per file:");
      deps.err(`    poimen upgrade --workspace ${candidate.root} --resolve <path>=generated   (replace with the current render; local copy is backed up)`);
      deps.err(`    poimen upgrade --workspace ${candidate.root} --resolve <path>=keep        (leave the local file unchanged for this run)`);
    }
    deps.err("  The --dry-run flag also reports blockers and makes no changes.");
    return undefined;
  }
  const writes = planWrites(configuration.plan);
  deps.out(`  Preview: ${writes.length} managed file(s) to create/update; ${removals.length} proven retired command file(s) to remove.`);
  for (const entry of [...writes, ...removals]) {
    const detail = entry.classification === "generated-update" ? ` — ${CLASSIFICATION_LABEL["generated-update"]}` : "";
    deps.out(`    ${entry.action} ${entry.path}${detail}`);
  }
  for (const entry of configuration.plan.entries.filter(item => item.action === "PRESERVE" && item.reason.startsWith("explicit --resolve keep"))) {
    deps.out(`    KEEP ${entry.path} — ${entry.reason}`);
  }
  return { candidate, configuration, changeCount: writes.length + removals.length };
}

export async function runUpgradeCommand(cwd: string, opts: UpgradeOptions, deps: Deps): Promise<number> {
  if (opts.yes && !opts.workspace && !opts.all) {
    deps.err("--yes requires --workspace or --all; implicit bulk approval is not permitted.");
    return 1;
  }
  if (opts.workspace && opts.root) {
    deps.err("Choose either --workspace or --root, not both.");
    return 1;
  }
  const { resolutions, errors: resolveErrors } = parseResolutions(opts.resolve);
  if (resolveErrors.length) {
    for (const error of resolveErrors) deps.err(error);
    return 1;
  }
  if (resolutions.size && !opts.workspace) {
    deps.err("--resolve requires --workspace; per-file decisions never apply to a batch of workspaces.");
    return 1;
  }
  const candidates = opts.workspace
    ? [inspect(path.resolve(opts.workspace))].filter((item): item is WorkspaceCandidate => Boolean(item))
    : discoverUpgradeWorkspaces(cwd, opts.root);
  deps.out(`Poimen CLI v${POIMEN_VERSION} — workspace upgrade`);
  deps.out("This checks workspace versions against the INSTALLED CLI, not the npm registry.");
  deps.out("A version is not called deprecated without an explicit support-policy declaration.");
  if (!candidates.length) {
    deps.err("No configured Poimen workspaces found. Use --workspace <path> or --root <directory>.");
    return 1;
  }
  deps.out(`Found ${candidates.length} configured workspace(s):`);
  for (const candidate of candidates) {
    deps.out(`  ${candidate.root} — ${candidate.version} (${candidate.state})`);
  }
  if (!opts.workspace && !opts.root) {
    deps.out("Discovery covers the current repository and immediate sibling directories only.");
    deps.out("Use --root to scan another parent directory; this is not a whole-computer inventory.");
  }
  const eligible = candidates.filter(item => (item.state === "outdated" || item.state === "current") &&
    versionParts(item.version)?.[0] === versionParts(POIMEN_VERSION)?.[0] &&
    versionParts(item.version)?.[1] === versionParts(POIMEN_VERSION)?.[1]);
  if (!eligible.length) return 1;
  let selected: WorkspaceCandidate[];
  if (opts.workspace || opts.all || opts.dryRun) selected = eligible;
  else if (!deps.isInteractive()) {
    deps.err("Select workspaces interactively or supply --all / --workspace.");
    return 1;
  } else {
    const selectedPaths = await checkbox({
      message: "Choose workspaces to upgrade (outdated selected; current can be checked/reconciled)",
      choices: eligible.map(item => ({ value: item.root, name: `${path.basename(item.root)} — ${item.version} (${item.state === "current" ? "check/reconcile" : "upgrade"})`, checked: item.state === "outdated" })),
      theme: poimenPromptTheme,
    });
    selected = eligible.filter(item => selectedPaths.includes(item.root));
  }
  if (!selected.length) { deps.out("Cancelled; no files changed."); return 0; }
  const prepared: PreparedUpgrade[] = [];
  let blockers = 0;
  for (const candidate of selected) {
    try {
      const plan = previewUpgrade(candidate, deps, opts, resolutions);
      if (plan) prepared.push(plan);
      else blockers += 1;
    } catch (error) {
      blockers += 1;
      deps.err(`  BLOCKED: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (blockers) {
    deps.err(`Upgrade blocked for ${blockers} selected workspace(s). No changes applied to any workspace.`);
    return 1;
  }
  const changes = prepared.reduce((sum, item) => sum + item.changeCount, 0);
  if (opts.dryRun) {
    deps.out(`Dry run: ${changes} potential managed-file change(s). No files changed.`);
    return 0;
  }
  if (!changes) {
    deps.out("Every selected workspace is up to date. No files changed.");
    return 0;
  }
  if (!opts.yes) {
    if (!deps.isInteractive()) {
      deps.err("Non-interactive upgrades require --workspace or --all with --yes after reviewing --dry-run.");
      return 1;
    }
    const approved = await deps.confirm(`Apply ${changes} reviewed file change(s) across ${prepared.length} workspace(s)? [Y/n]`);
    if (!approved) { deps.out("Cancelled; no files changed."); return 0; }
  }
  let failures = 0;
  for (const item of prepared) {
    try {
      if (!item.changeCount) continue;
      const { configuration } = item;
      const count = applyPlanWithValidation(configuration.target, configuration.plan,
        () => postValidateConfiguration(configuration, deps));
      deps.out(`Upgraded ${item.candidate.root}: ${count} managed file(s).`);
    } catch (error) {
      failures += 1;
      deps.err(`Failed ${item.candidate.root}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  deps.out(`Upgrade summary: ${prepared.length - failures} successful, ${failures} failed.`);
  return failures ? 1 : 0;
}
