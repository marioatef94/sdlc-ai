import { parseDocument, isScalar } from "yaml";
import { assessTarget } from "./access.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath } from "../framework/paths.js";
import { assertRepoId } from "../config/scope.js";
import { CliError } from "../types/index.js";
import { applyStaged, assertNoSymlinkEscape, resolveManagedPath, writeContainedFile } from "../utils/filesystem.js";
import { currentSourceHead } from "./source-drift.js";
import { validateKnowledgeRoot, type KnowledgeValidationResult } from "./validator.js";
import type { KnowledgeValidationTarget } from "./target-resolver.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

export type RefreshRepositoryStatus = "refreshed" | "already-current" | "review-needed" | "unavailable" | "failed";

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
  semantic_hashes?: Record<string, string>;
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

  if (validation.status === "invalid") {
    return {
      repository_id: repoId,
      status: fs.existsSync(target.targetKnowledgeRoot) ? "failed" : "unavailable",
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

  const access = assessTarget(target, validation);
  const needsReview = Boolean(access.sourceChanges?.length) || ["stale", "conflicted"].includes(access.status);
  if (baseline && baseline.content_revision === validation.content_revision && baseline.semantic_hashes) {
    return {
      repository_id: repoId,
      status: needsReview ? "review-needed" : "already-current",
      reason: needsReview ? "Knowledge files unchanged. Reconcile outstanding source or freshness changes before relying on them." : null,
      content_revision: validation.content_revision,
      previous_content_revision: baseline.content_revision,
      demoted: [],
      wrote_files: [],
      errors: validation.errors,
      warnings: access.warnings,
    };
  }

  // Plan every knowledge rewrite in memory against the owning repository first, then apply
  // the whole set atomically through the contained writer (R05). A knowledge root, file, or
  // ancestor redirected outside the repository is refused before anything changes.
  const workspace = new KnowledgeWorkspace(target.targetRepositoryPath, target.targetKnowledgeRoot);
  const demoted = demoteChangedApprovedFiles(workspace, baseline, validation);
  // Input is already structurally valid. A demotion can only lower approved ancestors
  // to draft, never raise a draft index or change unrelated services.
  if (demoted.length) {
    const indexes = new Set(["index.md"]);
    for (const item of demoted) {
      const service = /^services\/([^/]+)\//.exec(item.relativePath);
      if (service) indexes.add(`services/${service[1]}/index.md`);
    }
    for (const index of indexes) {
      const file = path.join(workspace.root, index);
      const text = demoteApprovedFrontmatter(workspace.read(file));
      if (text !== null) workspace.write(file, text);
    }
  }
  const planned = demoted.length ? workspace.validate(repoId) : validation;
  if (planned.status === "invalid" || planned.content_revision !== validation.content_revision) {
    throw new CliError("Refusing invalid refresh or substantive edits: " + planned.errors.join("; "));
  }
  const written = workspace.paths();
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
  const finalValidation = validateKnowledgeRoot(target.targetKnowledgeRoot, repoId);
  if (finalValidation.status === "invalid" || finalValidation.content_revision !== planned.content_revision) {
    throw new CliError("Knowledge changed or became invalid during refresh. Baseline preserved. " + finalValidation.errors.join("; "));
  }
  writeBaseline(target.controlRoot, baselineFile, {
    // Refreshing metadata alone is not evidence that source changes were reviewed.
    source_head: baseline?.content_revision === finalValidation.content_revision ? baseline.source_head ?? null : currentSourceHead(target.targetRepositoryPath),
    semantic_hashes: finalValidation.semantic_hashes,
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
    wrote_files: [baselineFile, ...written].map(portablePath),
    errors: finalValidation.errors,
    warnings: finalValidation.warnings,
  };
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

  validate(repoId: string): KnowledgeValidationResult {
    return validateKnowledgeRoot(this.root, repoId, false, "knowledge", { staged: this.pending });
  }

  paths(): string[] { return [...this.pending.keys()].map(file => this.reportedPath(file)); }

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
): Array<{ relativePath: string; fromStatus: string }> {
  if (!baseline || baseline.content_revision === validation.content_revision) return [];
  const demoted: Array<{ relativePath: string; fromStatus: string }> = [];
  for (const [relativePath, hash] of Object.entries(validation.semantic_hashes ?? {})) {
    if (baseline.semantic_hashes
      ? baseline.semantic_hashes[relativePath] === hash
      : baseline.artifact_hashes[relativePath] === validation.artifact_hashes[relativePath]) continue; // unchanged file — never touched
    if (path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes("..")) {
      throw new CliError(`Refusing unsafe knowledge path: ${relativePath}`);
    }
    const absolutePath = path.join(workspace.root, relativePath);
    if (!workspace.exists(absolutePath)) continue;
    const text = workspace.read(absolutePath);
    const demotedText = demoteApprovedFrontmatter(text);
    if (demotedText === null) continue; // not currently approved — nothing to demote
    workspace.write(absolutePath, demotedText);
    demoted.push({ relativePath, fromStatus: "approved" });
  }
  return demoted;
}

/** Edit only YAML scalar tokens, retaining quoting-independent semantics, comments, BOM and line endings. */
function frontmatter(text: string) {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!match) return null;
  const doc = parseDocument(match[1]!);
  if (doc.errors.length) throw new CliError(doc.errors[0]!.message);
  return { doc, offset: text.indexOf("\n") + 1 };
}

function demoteApprovedFrontmatter(text: string): string | null {
  const parsed = frontmatter(text);
  if (!parsed || parsed.doc.get("status") !== "approved") return null;
  const edits = ["status", "trust"].map(key => {
    const node = parsed.doc.get(key, true);
    if (!isScalar(node) || !node.range || node.anchor) throw new CliError(`Cannot safely demote YAML ${key}. Use a plain scalar.`);
    return node.range;
  });
  for (const [start, end] of edits.sort((a, b) => b[0] - a[0])) {
    text = text.slice(0, parsed.offset + start) + "draft" + text.slice(parsed.offset + end);
  }
  return text;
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
