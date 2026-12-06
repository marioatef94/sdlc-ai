import * as fs from "node:fs";
import * as path from "node:path";
import { checkbox } from "../ui/native-prompts.js";
import { parse as parseYaml } from "yaml";
import { POIMEN_VERSION } from "../version.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { projectPath, runtimePath } from "../framework/paths.js";
import { prepareConfigurationCommand, postValidateConfiguration, type PreparedConfiguration } from "./config-command.js";
import { planDeletes, planHasConflicts, planWrites } from "../materialization/planner.js";
import { BASELINE_DIR, BASELINE_PRUNE_REASON, CLASSIFICATION_LABEL, ledgerPath } from "../materialization/generation-ledger.js";
import { applyPlanWithJournal, backupStamp, changedUpgradeTargets, incompleteJournals, journalDir, recoverJournal, staleUpgradeMessage, upgradeTargetHash } from "../materialization/upgrade-journal.js";
import { checkInvariants } from "../materialization/merge/invariants.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { applyDecisions, interactiveDecisions, mergeGroup, parseResolutions, printMergeSummary, reportConflict, smartProposals, summarizeOutcome, type Resolution } from "./upgrade-merge.js";
import type { UpgradePrompts } from "../ui/upgrade-prompts.js";
import { poimenPromptTheme } from "../ui/prompt-theme.js";
import type { Deps } from "../types/index.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export interface UpgradeOptions {
  workspace?: string;
  root?: string;
  all?: boolean;
  dryRun?: boolean;
  yes?: boolean;
  /** Print a full unified diff for each generated-file conflict. */
  diff?: boolean;
  /** Explicit per-file conflict decisions: `<path>=generated|keep|merge` (requires --workspace). */
  resolve?: string[];
  /** `smart`: apply only verified, guardrail-safe merges without prompting; everything else still needs a decision. */
  strategy?: string;
  /** Restore interrupted upgrades from their journals (requires --workspace). */
  recover?: boolean;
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
    const doc = readBoundedYaml(projectFile) as Record<string, any>;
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
  reviewed: Map<string, string | undefined>;
}

export { parseResolutions } from "./upgrade-merge.js";
export type { Resolution } from "./upgrade-merge.js";

type PreviewOptions = Pick<UpgradeOptions, "diff" | "strategy" | "dryRun" | "yes">;

/** Plan every selected workspace before asking permission to change any of them. */
async function previewUpgrade(
  candidate: WorkspaceCandidate,
  deps: Deps,
  opts: PreviewOptions,
  resolutions: Map<string, Resolution>,
  prompts: UpgradePrompts | undefined,
): Promise<PreparedUpgrade | "blocked" | "cancelled"> {
  deps.out("");
  deps.out(`Workspace: ${candidate.root}`);
  deps.out(`  Installed CLI: ${POIMEN_VERSION} | Workspace CLI: ${candidate.version} (${candidate.state})`);
  if (candidate.state === "current") deps.out("  Same version: generated files are still compared by content; a matching version is not proof they are identical.");
  const source = versionParts(candidate.version);
  const target = versionParts(POIMEN_VERSION);
  if (source && target && (source[0] !== target[0] || source[1] !== target[1])) {
    deps.err("  BLOCKED: cross-release migration needs an explicit compatibility recipe; no implicit conversion.");
    return "blocked";
  }
  if (candidate.state === "newer" || candidate.state === "unknown") {
    deps.err("  BLOCKED: workspace version cannot be safely migrated with this CLI.");
    return "blocked";
  }
  if (!candidate.agents.length) {
    deps.err("  BLOCKED: no enabled AI coding agents found.");
    return "blocked";
  }
  const discovery = discoverNamespace(candidate.root);
  if (discovery.status === "configured") {
    const interrupted = incompleteJournals(candidate.root, discovery.ns);
    if (interrupted.length) {
      deps.err(`  BLOCKED: ${interrupted.length} interrupted upgrade(s) must be recovered first (${interrupted.map(item => item.id).join(", ")}).`);
      deps.err(`    poimen upgrade --workspace "${candidate.root}" --recover`);
      return "blocked";
    }
  }
  const configuration = prepareConfigurationCommand(candidate.root, {
    agents: candidate.agents, dryRun: true, yes: false,
  }, deps);
  if (!configuration) return "blocked";

  // Conflict decisions can turn conflicts, the ledger, and stored baselines into writes or removals.
  const { plan, ns } = configuration;
  const baselinePrefix = runtimePath(ns, `${BASELINE_DIR}/`);
  const previewTargets = plan.entries.filter(entry =>
    entry.action === "CREATE" || entry.action === "UPDATE" || entry.action === "DELETE" ||
    (entry.action === "CONFLICT" && entry.proposedContent !== undefined) ||
    entry.path === ledgerPath(ns) || entry.path.startsWith(baselinePrefix));
  const previewHashes = new Map(previewTargets.map(entry => [entry.path, upgradeTargetHash(candidate.root, entry.path)]));
  const proposals = smartProposals(configuration);
  const decisions = new Map(resolutions);
  const strategyChosen = new Set<string>();
  if (opts.strategy === "smart") {
    for (const proposal of proposals.values()) {
      if (proposal.groupSafe && !decisions.has(proposal.path)) { decisions.set(proposal.path, "merge"); strategyChosen.add(proposal.path); }
    }
  }
  const pending = [...proposals.values()].filter(item => !decisions.has(item.path));
  const unchanged = plan.entries.filter(entry => entry.action === "NO_CHANGE").length;
  const generatedUpdates = plan.entries.filter(entry => entry.action === "UPDATE" && entry.classification === "generated-update");
  if (pending.length && prompts && deps.isInteractive() && !opts.yes && !opts.dryRun) {
    const chosen = await interactiveDecisions(candidate.root, pending, prompts, deps, unchanged, generatedUpdates);
    if (chosen === "cancelled") { deps.out("  Cancelled for this workspace; nothing will be written here."); return "cancelled"; }
    for (const [relPath, decision] of chosen) decisions.set(relPath, decision);
  } else if (generatedUpdates.length) {
    printMergeSummary([...proposals.values()], unchanged, generatedUpdates, line => deps.out(line));
  }
  if (decisions.size) {
    const flagged = new Set(resolutions.keys());
    const groups = new Map<string, Map<string, Resolution>>();
    for (const [relPath, decision] of decisions) {
      const origin = flagged.has(relPath) ? "explicit --resolve" : strategyChosen.has(relPath) ? "--strategy smart" : "explicit decision";
      groups.set(origin, (groups.get(origin) ?? new Map()).set(relPath, decision));
    }
    const problems: string[] = [];
    for (const [origin, group] of groups) problems.push(...applyDecisions(configuration, proposals, group, origin));
    if (problems.length) {
      deps.err(`  BLOCKED: ${problems.length} --resolve decision(s) could not be applied. No changes applied.`);
      for (const problem of problems) deps.err(`    ${problem}`);
      return "blocked";
    }
  }

  const conflicts = configuration.plan.entries.filter(e => e.action === "CONFLICT");
  const removals = planDeletes(configuration.plan);
  // Exact-match retired workflow cleanup already checked file ownership, and
  // baseline pruning verified each stored file against its hash. Never extend
  // this exception to arbitrary DELETE entries or user files.
  const safeRemoval = (entry: (typeof removals)[number]): boolean =>
    (entry.reason === "retire old Poimen-managed knowledge command materialization (D-087)" &&
      /-workspace-knowledge(?:\/|\.toml$)/.test(entry.path)) ||
    (entry.reason === BASELINE_PRUNE_REASON && entry.path.startsWith(runtimePath(configuration.ns, `${BASELINE_DIR}/`)));
  const unsupportedRemovals = removals.filter(entry => !safeRemoval(entry));
  if (planHasConflicts(configuration.plan) || unsupportedRemovals.length) {
    deps.err(`  BLOCKED: ${conflicts.length} conflicts and ${unsupportedRemovals.length} unsupported removal(s). No changes applied.`);
    const undecided = [...proposals.values()].filter(item => !decisions.has(item.path));
    if (undecided.length) {
      const count = (group: string): number => undecided.filter(item => mergeGroup(item) === group).length;
      deps.err(`  Smart Merge summary: ${count("safe")} safe to merge, ${count("unresolved")} unresolved conflict(s), ${count("special")} need special review.`);
    }
    for (const entry of [...conflicts, ...unsupportedRemovals]) reportConflict(entry, candidate.root, proposals.get(entry.path), opts, deps);
    deps.err("  Resolve conflicts individually after reviewing local changes; never overwrite generated files blindly.");
    if (conflicts.some(entry => entry.proposedContent !== undefined)) {
      const root = candidate.root.includes(" ") ? `"${candidate.root}"` : candidate.root;
      deps.err("  Review each difference with --dry-run --diff, then decide (interactively, or per file):");
      if ([...proposals.values()].some(item => item.groupSafe)) {
        deps.err(`    poimen upgrade --workspace ${root} --strategy smart            (apply only verified safe merges)`);
      }
      if ([...proposals.values()].some(item => item.bulkSafe && !item.groupSafe)) {
        deps.err(`    poimen upgrade --workspace ${root}                             (interactive: Accept All Safe Merges)`);
      }
      deps.err(`    poimen upgrade --workspace ${root} --resolve <path>=merge      (accept the Smart Merge proposal for one file)`);
      deps.err(`    poimen upgrade --workspace ${root} --resolve <path>=generated  (replace with the current render; original is backed up)`);
      deps.err(`    poimen upgrade --workspace ${root} --resolve <path>=keep       (leave the local file unchanged for this run)`);
    }
    deps.err("  The --dry-run flag also reports blockers and makes no changes.");
    return "blocked";
  }
  const writes = planWrites(configuration.plan);
  const adoptions = configuration.plan.entries.filter(entry => entry.upgradeDecision === "adopt");
  const reviewed = new Map([...writes, ...removals, ...adoptions].map(entry => [entry.path, previewHashes.get(entry.path)]));
  deps.out(`  Preview: ${writes.length} managed file(s) to create/update; ${removals.length} proven Poimen-owned file(s) to remove.`);
  for (const entry of [...writes, ...removals]) {
    const detail = entry.classification === "generated-update" ? ` — ${CLASSIFICATION_LABEL["generated-update"]}`
      : entry.upgradeDecision ? ` — ${entry.reason}` : "";
    deps.out(`    ${entry.action} ${entry.path}${detail}`);
  }
  for (const entry of configuration.plan.entries.filter(item => item.action === "PRESERVE" && item.upgradeDecision)) {
    deps.out(`    ${entry.upgradeDecision === "adopt" ? "ADOPT" : "KEEP"} ${entry.path} — ${entry.reason}`);
  }
  for (const entry of configuration.plan.entries.filter(item => item.classification === "local-customization")) {
    deps.out(`    KEEP ${entry.path} — ${entry.reason}`);
    for (const violation of checkInvariants(entry.path, entry.proposedContent ?? "", readTextIfExists(path.join(candidate.root, entry.path)) ?? "")) {
      deps.out(`      ! note: your local change affects Poimen-owned content: ${violation}`);
    }
  }
  const summary = summarizeOutcome(configuration.plan.entries);
  if (summary.length) deps.out(`  Summary: ${summary.join("; ")}.`);
  return { candidate, configuration, changeCount: writes.length + removals.length, reviewed };
}

/** Restore interrupted upgrades for one workspace from their journals. */
function recoverWorkspace(root: string, dryRun: boolean, deps: Deps): number {
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") {
    deps.err(`No configured Poimen workspace at ${root}.`);
    return 1;
  }
  const journals = incompleteJournals(root, discovery.ns);
  if (!journals.length) {
    deps.out(`No interrupted upgrade found for ${root}. Nothing to recover.`);
    return 0;
  }
  let failed = 0;
  for (const journal of journals) {
    deps.out(`Interrupted upgrade ${journal.id} (${journal.files.length} file(s), backups in ${journalDir(discovery.ns, journal.id)}/files/)`);
    if (dryRun) {
      for (const file of journal.files) deps.out(`    ${file.existed ? "RESTORE-IF-CHANGED" : "REMOVE-IF-CREATED"} ${file.path}`);
      continue;
    }
    const report = recoverJournal({ root }, discovery.ns, journal);
    if (report.problems.length) {
      failed += 1;
      const changed = report.restored.length + report.removed.length;
      deps.err(changed
        ? `  Recovery incomplete after ${report.restored.length} restore(s) and ${report.removed.length} removal(s); the journal remains open:`
        : `  Recovery refused; nothing was changed:`);
      for (const problem of report.problems) deps.err(`    ${problem}`);
      continue;
    }
    deps.out(`  Recovered: ${report.restored.length} restored, ${report.removed.length} removed, ${report.unchanged.length} already original.`);
  }
  if (dryRun) deps.out("Dry run: recovery previewed. No files changed.");
  return failed ? 1 : 0;
}

export async function runUpgradeCommand(cwd: string, opts: UpgradeOptions, deps: Deps, prompts?: UpgradePrompts): Promise<number> {
  if (opts.yes && !opts.workspace && !opts.all) {
    deps.err("--yes requires --workspace or --all; implicit bulk approval is not permitted.");
    return 1;
  }
  if (opts.workspace && opts.root) {
    deps.err("Choose either --workspace or --root, not both.");
    return 1;
  }
  if (opts.strategy !== undefined && opts.strategy !== "smart") {
    deps.err(`Invalid --strategy "${opts.strategy}": the only supported strategy is smart.`);
    return 1;
  }
  if (opts.recover) {
    if (!opts.workspace) { deps.err("--recover requires --workspace."); return 1; }
    return recoverWorkspace(path.resolve(opts.workspace), Boolean(opts.dryRun), deps);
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
  let cancelled = 0;
  for (const candidate of selected) {
    try {
      const plan = await previewUpgrade(candidate, deps, opts, resolutions, prompts);
      if (plan === "blocked") blockers += 1;
      else if (plan === "cancelled") cancelled += 1;
      else prepared.push(plan);
    } catch (error) {
      // Ctrl+C cancels the whole run; nothing has been written yet.
      if (error instanceof Error && error.name === "ExitPromptError") throw error;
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
  if (!prepared.length && cancelled) { deps.out("Cancelled; no files changed."); return 0; }
  if (!changes) {
    deps.out(cancelled ? "Every remaining selected workspace is up to date. No files changed." : "Every selected workspace is up to date. No files changed.");
    return 0;
  }
  if (!opts.yes) {
    if (!deps.isInteractive()) {
      deps.err("Non-interactive upgrades require --workspace or --all with --yes after reviewing --dry-run.");
      return 1;
    }
    deps.out("Originals of every changed file are saved under .poimen-local/upgrade-backups/<timestamp>/ before anything is written.");
    const approved = await deps.confirm(`Apply ${changes} reviewed file change(s) across ${prepared.length} workspace(s)? [Y/n]`);
    if (!approved) { deps.out("Cancelled; no files changed."); return 0; }
  }
  const stale = prepared.flatMap(item => changedUpgradeTargets(item.candidate.root, item.reviewed)
    .map(relPath => path.join(item.candidate.root, relPath)));
  if (stale.length) {
    deps.err(`${staleUpgradeMessage(stale)} No changes applied.`);
    return 1;
  }
  let failures = 0;
  for (const item of prepared) {
    try {
      if (!item.changeCount) continue;
      const { configuration } = item;
      const now = deps.now();
      const { count, backupDir } = applyPlanWithJournal(configuration.target, configuration.ns, configuration.plan,
        () => postValidateConfiguration(configuration, deps), backupStamp(now), now, item.reviewed);
      const summary = summarizeOutcome(configuration.plan.entries);
      deps.out(`Upgraded ${item.candidate.root}: ${count} managed file(s)${summary.length ? ` (${summary.join("; ")})` : ""}. Originals: ${backupDir}/files/`);
    } catch (error) {
      failures += 1;
      deps.err(`Failed ${item.candidate.root}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  deps.out(`Upgrade summary: ${prepared.length - failures} successful, ${failures} failed.`);
  return failures ? 1 : 0;
}
