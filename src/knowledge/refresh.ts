import * as fs from "node:fs";
import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath } from "../framework/paths.js";
import { assertRepoId } from "../config/scope.js";
import { CliError } from "../types/index.js";
import { applyStaged, assertNoSymlinkEscape, resolveManagedPath, writeContainedFile } from "../utils/filesystem.js";
import { currentSourceHead } from "./source-drift.js";
import { KNOWLEDGE_CATEGORIES, validateKnowledgeRoot, type KnowledgeValidationResult } from "./validator.js";
import type { KnowledgeValidationTarget } from "./target-resolver.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

export type RefreshRepositoryStatus = "refreshed" | "already-current" | "unavailable" | "failed";

export interface RefreshDemotion {
  relative_path: string;
  from_status: string;
  to_status: "draft";
}

export interface RefreshRepositoryResult {
  repository_id: string;
  status: RefreshRepositoryStatus;
  reason: string | null;
  content_revision: string | null;
  previous_content_revision: string | null;
  demoted: RefreshDemotion[];
  wrote_files: string[];
  errors: string[];
  warnings: string[];
}

interface RefreshBaseline {
  /** Commit of the described repository when this baseline was captured (source-drift detection). */
  source_head?: string | null;
  content_revision: string;
  artifact_hashes: Record<string, string>;
}

/**
 * Read-only-first, mechanically deterministic refresh for one already-resolved
 * repository knowledge target. Reuses `validateKnowledgeRoot` for the
 * deterministic content revision (no new hashing/diff engine). If the current
 * `content_revision` matches the persisted refresh baseline, nothing is
 * written (idempotency). If it differs, any file whose own content changed
 * while its persisted status was `approved` is demoted to `draft` in place —
 * refresh never re-approves and never overwrites the file's substantive
 * content, only its status/trust fields, so the prior approved text remains
 * recoverable from version control and a human must re-run knowledge-approve
 * (PG-005). Baseline bookkeeping is written only to `.poimen-local/`, never to
 * the knowledge documents' approval state outside a detected change.
 */
export function refreshRepositoryKnowledge(
  controlRoot: string,
  target: KnowledgeValidationTarget,
  options: { dryRun?: boolean } = {},
): RefreshRepositoryResult {
  const repoId = target.targetRepositoryId;
  const validation = validateKnowledgeRoot(target.targetKnowledgeRoot, repoId, false);

  if (validation.status === "invalid" && !fs.existsSync(target.targetKnowledgeRoot)) {
    return {
      repository_id: repoId,
      status: "unavailable",
      reason: validation.errors[0] ?? "knowledge root is unavailable",
      content_revision: null,
      previous_content_revision: null,
      demoted: [],
      wrote_files: [],
      errors: validation.errors,
      warnings: validation.warnings,
    };
  }

  const baselineFile = baselinePath(controlRoot, target);
  const baseline = readBaseline(baselineFile);

  if (baseline && baseline.content_revision === validation.content_revision) {
    return {
      repository_id: repoId,
      status: "already-current",
      reason: null,
      content_revision: validation.content_revision,
      previous_content_revision: baseline.content_revision,
      demoted: [],
      wrote_files: [],
      errors: validation.errors,
      warnings: validation.warnings,
    };
  }

  // Plan every knowledge rewrite in memory against the owning repository first, then apply
  // the whole set atomically through the contained writer (R05). A knowledge root, file, or
  // ancestor redirected outside the repository is refused before anything changes.
  const workspace = new KnowledgeWorkspace(target.targetRepositoryPath, target.targetKnowledgeRoot);
  const demoted = demoteChangedApprovedFiles(workspace, baseline, validation);
  if (demoted.length) recomputeAggregateStatuses(workspace, validation.layout);
  if (options.dryRun) {
    // Preview only: report what would be demoted and written, and change nothing.
    return {
      repository_id: repoId,
      status: "refreshed",
      reason: baseline ? "dry run: nothing was written" : "dry run: no prior refresh baseline; the current knowledge would be captured as the new baseline",
      content_revision: validation.content_revision,
      previous_content_revision: baseline?.content_revision ?? null,
      demoted: demoted.map((d) => ({ relative_path: d.relativePath, from_status: d.fromStatus, to_status: "draft" })),
      wrote_files: [],
      errors: validation.errors,
      warnings: validation.warnings,
    };
  }
  workspace.apply();
  const finalValidation = demoted.length ? recomputeAfterDemotion(target, repoId) : validation;
  writeBaseline(target.controlRoot, baselineFile, {
    source_head: currentSourceHead(target.targetRepositoryPath),
    content_revision: finalValidation.content_revision,
    artifact_hashes: finalValidation.artifact_hashes,
  });

  return {
    repository_id: repoId,
    status: "refreshed",
    reason: baseline ? null : "no prior refresh baseline; captured current knowledge as the new baseline",
    content_revision: finalValidation.content_revision,
    previous_content_revision: baseline?.content_revision ?? null,
    demoted: demoted.map((d) => ({ relative_path: d.relativePath, from_status: d.fromStatus, to_status: "draft" })),
    wrote_files: [baselineFile, ...demoted.map((d) => d.absolutePath)].map(portablePath),
    errors: finalValidation.errors,
    warnings: finalValidation.warnings,
  };
}

function recomputeAfterDemotion(target: KnowledgeValidationTarget, repoId: string): KnowledgeValidationResult {
  return validateKnowledgeRoot(target.targetKnowledgeRoot, repoId, false);
}

/**
 * Contained view of one repository's knowledge root: reads refuse links leading outside
 * the repository, and writes are staged in memory (later reads see them) until apply().
 */
class KnowledgeWorkspace {
  readonly repoReal: string;
  readonly root: string;
  private readonly reported: string;
  private readonly pending = new Map<string, string>();

  constructor(repositoryPath: string, knowledgeRoot: string) {
    // Keep both identities in the same Windows representation. A long-form repo
    // path and an 8.3-form child path can otherwise compare as unrelated paths.
    this.repoReal = fs.realpathSync.native(repositoryPath);
    this.reported = knowledgeRoot;
    let rootReal: string;
    try {
      rootReal = fs.realpathSync.native(knowledgeRoot);
    } catch {
      throw new CliError(`Knowledge root is unavailable: ${knowledgeRoot}`);
    }
    if (!(rootReal === this.repoReal || rootReal.startsWith(this.repoReal + path.sep))) {
      throw new CliError(`Refusing to refresh knowledge outside its repository: ${knowledgeRoot} resolves to ${rootReal}.`);
    }
    this.root = rootReal;
  }

  /** Path reported to the human (the resolved target's form), for a file below the root. */
  reportedPath(absolute: string): string {
    return path.join(this.reported, path.relative(this.root, absolute));
  }

  private check(absolute: string): void {
    assertNoSymlinkEscape(this.repoReal, absolute, path.relative(this.repoReal, absolute));
  }

  exists(absolute: string): boolean {
    if (this.pending.has(absolute)) return true;
    this.check(absolute);
    const stat = fs.lstatSync(absolute, { throwIfNoEntry: false });
    return Boolean(stat && (stat.isFile() || (stat.isSymbolicLink() && fs.statSync(absolute).isFile())));
  }

  read(absolute: string): string {
    const staged = this.pending.get(absolute);
    if (staged !== undefined) return staged;
    this.check(absolute);
    return readBoundedText(absolute, MAX_REPOSITORY_TEXT_BYTES, "refresh.ts input");
  }

  write(absolute: string, content: string): void {
    this.check(absolute);
    this.pending.set(absolute, content);
  }

  apply(): void {
    if (!this.pending.size) return;
    const writes = [...this.pending].map(([absolute, content]) => ({ relPath: path.relative(this.repoReal, absolute), content }));
    // applyStaged validates every path (traversal, out-of-root links) before any rename.
    applyStaged(this.repoReal, writes);
    this.pending.clear();
  }
}

function demoteChangedApprovedFiles(
  workspace: KnowledgeWorkspace,
  baseline: RefreshBaseline | null,
  validation: KnowledgeValidationResult,
): Array<{ relativePath: string; absolutePath: string; fromStatus: string }> {
  if (!baseline) return [];
  const demoted: Array<{ relativePath: string; absolutePath: string; fromStatus: string }> = [];
  for (const [relativePath, hash] of Object.entries(validation.artifact_hashes)) {
    const previousHash = baseline.artifact_hashes[relativePath];
    if (previousHash === hash) continue; // unchanged file — never touched
    if (path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes("..")) {
      throw new CliError(`Refusing unsafe knowledge path: ${relativePath}`);
    }
    const absolutePath = path.join(workspace.root, relativePath);
    if (!workspace.exists(absolutePath)) continue;
    const text = workspace.read(absolutePath);
    const demotedText = demoteApprovedFrontmatter(text);
    if (demotedText === null) continue; // not currently approved — nothing to demote
    workspace.write(absolutePath, demotedText);
    demoted.push({ relativePath, absolutePath: workspace.reportedPath(absolutePath), fromStatus: "approved" });
  }
  return demoted;
}

/** Flip `status: approved` (and matching `trust`) to `draft` in frontmatter only; returns null if not approved. */
function demoteApprovedFrontmatter(text: string): string | null {
  const normalized = text.replace(/^﻿/, "");
  if (!normalized.startsWith("---\n")) return null;
  const end = normalized.indexOf("\n---\n", 4);
  if (end === -1) return null;
  const frontmatter = normalized.slice(4, end);
  if (!/^status:\s*approved\s*$/m.test(frontmatter)) return null;
  const updated = frontmatter
    .replace(/^status:\s*approved\s*$/m, "status: draft")
    .replace(/^trust:\s*(approved|verified)\s*$/m, "trust: draft");
  return `---\n${updated}\n---\n${normalized.slice(end + 5)}`;
}

function baselinePath(controlRoot: string, target: KnowledgeValidationTarget): string {
  const discovery = discoverNamespace(controlRoot);
  if (discovery.status !== "configured") throw new Error("Refresh requires a configured Poimen namespace.");
  // Defence in depth: the id is validated at resolution, but it is also a filename here.
  assertRepoId(target.targetRepositoryId);
  // Resolved against the control repository so a redirected local-state directory is refused.
  return resolveManagedPath(controlRoot, localPath(discovery.ns, `knowledge-refresh/${target.targetRepositoryId}.json`));
}

function readBaseline(file: string): RefreshBaseline | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(readBoundedText(file, MAX_REPOSITORY_TEXT_BYTES, "refresh.ts input")) as RefreshBaseline;
  } catch {
    return null;
  }
}

function writeBaseline(controlRoot: string, file: string, baseline: RefreshBaseline): void {
  writeContainedFile(controlRoot, file, `${JSON.stringify(baseline, null, 2)}\n`);
}

function portablePath(value: string): string {
  return value.replaceAll("\\", "/");
}

const STATUS_WEIGHT: Record<string, number> = { approved: 0, draft: 1, stale: 2, conflicted: 3 };

function readStatus(workspace: KnowledgeWorkspace, absolutePath: string): string | null {
  if (!workspace.exists(absolutePath)) return null;
  const text = workspace.read(absolutePath);
  if (!text.startsWith("---\n")) return null;
  const end = text.indexOf("\n---\n", 4);
  if (end === -1) return null;
  const match = text.slice(4, end).match(/^status:\s*(\S+)\s*$/m);
  return match ? match[1]! : null;
}

function setIndexStatus(workspace: KnowledgeWorkspace, absolutePath: string, status: string): void {
  if (!workspace.exists(absolutePath)) return;
  const text = workspace.read(absolutePath);
  if (!text.startsWith("---\n")) return;
  const end = text.indexOf("\n---\n", 4);
  if (end === -1) return;
  let frontmatter = text.slice(4, end);
  frontmatter = /^status:\s*\S+\s*$/m.test(frontmatter)
    ? frontmatter.replace(/^status:\s*\S+\s*$/m, `status: ${status}`)
    : `${frontmatter}\nstatus: ${status}`;
  if (status === "draft") {
    frontmatter = /^trust:\s*\S+\s*$/m.test(frontmatter)
      ? frontmatter.replace(/^trust:\s*\S+\s*$/m, "trust: draft")
      : `${frontmatter}\ntrust: draft`;
  }
  workspace.write(absolutePath, `---\n${frontmatter}\n---\n${text.slice(end + 5)}`);
}

function worstStatus(statuses: (string | null)[]): string | undefined {
  const known = statuses.filter((value): value is string => value !== null && value in STATUS_WEIGHT);
  if (!known.length) return undefined;
  return known.reduce((a, b) => (STATUS_WEIGHT[b]! > STATUS_WEIGHT[a]! ? b : a));
}

function walkMarkdown(dir: string): string[] {
  const out: string[] = [];
  const walk = (directory: string) => {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && entry.name.endsWith(".md")) out.push(absolute);
    }
  };
  walk(dir);
  return out;
}

/**
 * Recompute ancestor aggregate `status` fields (service index, root index)
 * to the worst status among their children, mirroring
 * `validateAggregateStatuses` in `validator.ts`. Only invoked after a
 * demotion, and only ever moves a status to a worse (higher-weight) value,
 * so a demoted repo never regains a stale "approved" aggregate silently.
 */
function recomputeAggregateStatuses(workspace: KnowledgeWorkspace, layout: string | null): void {
  const knowledgeRoot = workspace.root;
  const readStatusOf = (file: string) => readStatus(workspace, file);
  if (layout === "repo-feature-oriented") {
    const rootIndex = path.join(knowledgeRoot, "index.md");
    const children: string[] = [];
    for (const category of KNOWLEDGE_CATEGORIES) children.push(...walkMarkdown(path.join(knowledgeRoot, category)));
    children.push(...walkMarkdown(path.join(knowledgeRoot, "system")));
    const aggregate = worstStatus(children.map(readStatusOf));
    if (aggregate && readStatusOf(rootIndex) !== aggregate) setIndexStatus(workspace, rootIndex, aggregate);
    return;
  }
  if (layout === "feature-oriented") {
    const servicesDir = path.join(knowledgeRoot, "services");
    if (!fs.existsSync(servicesDir)) return;
    const serviceStatuses: string[] = [];
    for (const entry of fs.readdirSync(servicesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const serviceIndex = path.join(servicesDir, entry.name, "index.md");
      const children = walkMarkdown(path.join(servicesDir, entry.name)).filter((file) => file !== serviceIndex);
      const aggregate = worstStatus(children.map(readStatusOf));
      if (aggregate && readStatusOf(serviceIndex) !== aggregate) setIndexStatus(workspace, serviceIndex, aggregate);
      const status = readStatusOf(serviceIndex);
      if (status) serviceStatuses.push(status);
    }
    const systemStatuses = walkMarkdown(path.join(knowledgeRoot, "system")).map(readStatusOf);
    const rootAggregate = worstStatus([...serviceStatuses, ...systemStatuses]);
    const rootIndex = path.join(knowledgeRoot, "index.md");
    if (rootAggregate && readStatusOf(rootIndex) !== rootAggregate) setIndexStatus(workspace, rootIndex, rootAggregate);
  }
}
