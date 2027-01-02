import * as fs from "node:fs";
import * as path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import { CliError } from "../types/index.js";
import { sha256 } from "../utils/hashing.js";
import { readBoundedText } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { adoptionRootOrUndefined, readAdoptionApprovals, verifyAdoptedApprovals, type AdoptedApprovalState } from "./adoption-approval.js";

/**
 * Adoption of existing repository documentation (Task 07). Documents are indexed in place in a
 * separate Poimen-managed index; user files, names and structure are never modified, and no
 * Poimen frontmatter is required. Adopted documents are unverified drafts until a human approves
 * their exact content (`knowledge approve-adopted`, see adoption-approval.ts); any later change,
 * deletion or move makes them unverified again.
 */
export const CANDIDATE_DIRECTORIES = ["knowledge", "docs", "documentation", "architecture"] as const;
export type AdoptionMode = "index" | "enrich" | "migrate";

const SKIP_DIRECTORIES = new Set(["node_modules", "dist", "build", "out", "coverage", "vendor", "target", "__pycache__", ".git", ".next", ".venv", "venv"]);
const MAX_FILES = 5000;
const MAX_DEPTH = 10;
const MAX_FILE_BYTES = 1024 * 1024;

export interface AdoptedEntry {
  path: string;
  sha256: string;
  bytes: number;
  title: string;
  category: string;
  status: "draft";
  trust: "draft";
  provenance: "adopted";
  topic_triggers: string[];
  duplicate_of?: string;
  /** Other documents with the same title. A warning only; it never blocks selection. */
  title_collision_with?: string[];
}
export interface AdoptionIndex {
  schema_version: 1;
  repo_id: string;
  mode: AdoptionMode;
  /** True only when the human explicitly authorized generating missing knowledge for this repository. */
  enrich_authorized: boolean;
  sources: string[];
  generated_at: string;
  truncated: boolean;
  entries: AdoptedEntry[];
}
export interface AdoptionDiff { added: string[]; changed: string[]; deleted: string[]; moved: Array<{ from: string; to: string }>; duplicates: string[]; collisions: string[]; }
export interface CandidateDirectory { path: string; documents: number; truncated: boolean; }

const isProjectDirectory = (name: string) => /^\.[a-z0-9-]+-(project|local)$/.test(name) || name === ".poimen";

/** Validate a human-provided directory: repository-relative, no traversal, no escape through symlinks. */
export function normalizeSourceDirectory(root: string, input: string): string {
  const cleaned = input.trim().replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (!cleaned || path.isAbsolute(cleaned) || /^[A-Za-z]:/.test(cleaned) || cleaned.split("/").includes("..")) throw new CliError(`Documentation directory must be a repository-relative path (not absolute, and without ".."): ${input}`);
  if (cleaned.split("/").some((segment) => isProjectDirectory(segment) || segment === ".git")) throw new CliError(`Documentation directory must not be Poimen-managed or Git metadata: ${input}`);
  const abs = path.join(root, cleaned);
  const stat = fs.lstatSync(abs, { throwIfNoEntry: false });
  if (!stat) throw new CliError(`Documentation directory does not exist: ${cleaned}`);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new CliError(`Documentation directory must be a real directory (not a symlink): ${cleaned}`);
  const real = fs.realpathSync(abs); const rootReal = fs.realpathSync(root);
  if (path.relative(rootReal, real).startsWith("..")) throw new CliError(`Documentation directory resolves outside the repository: ${cleaned}`);
  return cleaned;
}

interface Walk { files: string[]; truncated: boolean; }
function walkMarkdown(root: string, directory: string, excluded: readonly string[] = []): Walk {
  const files: string[] = []; let truncated = false;
  const visit = (rel: string, depth: number) => {
    if (depth > MAX_DEPTH) { truncated = true; return; }
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); } catch { return; }
    for (const entry of entries) {
      if (files.length >= MAX_FILES) { truncated = true; return; }
      const child = `${rel}/${entry.name}`;
      if (excluded.includes(child)) continue;
      if (entry.isSymbolicLink()) continue; // never follow links out of, or around, the documentation tree
      if (entry.isDirectory()) { if (!SKIP_DIRECTORIES.has(entry.name) && !entry.name.startsWith(".") ) visit(child, depth + 1); }
      else if (entry.isFile() && /\.(md|markdown)$/i.test(entry.name)) files.push(child);
    }
  };
  visit(directory, 0);
  return { files, truncated };
}

/** Bounded, read-only discovery of the usual documentation locations plus any human-provided ones. */
export function discoverCandidateDirectories(root: string, extra: readonly string[] = [], excluded: readonly string[] = []): CandidateDirectory[] {
  const names = [...new Set([...CANDIDATE_DIRECTORIES, ...extra.map((value) => normalizeSourceDirectory(root, value))])];
  const found: CandidateDirectory[] = [];
  for (const name of names) {
    if (excluded.includes(name)) continue;
    const stat = fs.lstatSync(path.join(root, name), { throwIfNoEntry: false });
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) continue;
    const walk = walkMarkdown(root, name, excluded);
    if (walk.files.length) found.push({ path: name, documents: walk.files.length, truncated: walk.truncated });
  }
  return found;
}

function titleOf(text: string, file: string): string {
  const heading = /^#\s+(.+?)\s*#*\s*$/m.exec(text.replace(/^---\n[\s\S]*?\n---\n/, ""));
  return (heading?.[1] ?? path.basename(file, path.extname(file)).replace(/[-_]+/g, " ")).trim().slice(0, 160);
}
function categoryOf(file: string): string {
  const value = file.toLowerCase();
  for (const [category, pattern] of [["architecture", /architect|design|adr|decision/], ["domain", /domain|business|model/], ["operations", /ops|operat|deploy|runbook|infra/], ["testing", /test|qa/], ["api", /api|reference/]] as const) if (pattern.test(value)) return category;
  return "general";
}
const TRIGGER_STOPWORDS = new Set(["the", "and", "for", "with", "from", "this", "that", "docs", "doc", "documentation", "readme", "index", "notes", "md"]);
/** Title, file name and directory words (3+ characters, so "API" counts) plus the category. */
function triggersOf(title: string, file: string, category: string): string[] {
  const segments = file.split("/");
  const text = [title, path.basename(file, path.extname(file)), ...segments.slice(0, -1)].join(" ").toLowerCase();
  const words = text.split(/[^a-z0-9]+/).filter((word) => word.length >= 3 && !TRIGGER_STOPWORDS.has(word));
  return [...new Set([...words, ...(category === "general" ? [] : [category])])].slice(0, 16);
}

/** Build the managed index for the given directories without touching any document. */
export function buildAdoptionEntries(root: string, directories: readonly string[], excluded: readonly string[] = []): { entries: AdoptedEntry[]; truncated: boolean } {
  const entries: AdoptedEntry[] = []; let truncated = false;
  const seen = new Set<string>();
  for (const directory of directories) {
    const walk = walkMarkdown(root, directory, excluded); truncated ||= walk.truncated;
    for (const file of walk.files) {
      if (seen.has(file)) continue; seen.add(file);
      let text: string;
      try { text = readBoundedText(path.join(root, file), MAX_FILE_BYTES, file, { noFollow: true }); } catch { truncated = true; continue; }
      const title = titleOf(text, file);
      entries.push({ path: file, sha256: sha256(text), bytes: Buffer.byteLength(text, "utf8"), title, category: categoryOf(file), status: "draft", trust: "draft", provenance: "adopted", topic_triggers: triggersOf(title, file, categoryOf(file)) });
    }
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  const byHash = new Map<string, AdoptedEntry>();
  for (const entry of entries) { const first = byHash.get(entry.sha256); if (first) entry.duplicate_of = first.path; else byHash.set(entry.sha256, entry); }
  const byTitle = new Map<string, AdoptedEntry[]>();
  for (const entry of entries) if (!entry.duplicate_of) byTitle.set(entry.title.toLowerCase(), [...(byTitle.get(entry.title.toLowerCase()) ?? []), entry]);
  for (const group of byTitle.values()) if (group.length > 1) for (const entry of group) entry.title_collision_with = group.filter((other) => other !== entry).map((other) => other.path);
  return { entries, truncated };
}

export function diffAdoption(previous: AdoptionIndex | undefined, next: readonly AdoptedEntry[]): AdoptionDiff {
  const before = new Map((previous?.entries ?? []).map((entry) => [entry.path, entry]));
  const after = new Map(next.map((entry) => [entry.path, entry]));
  const diff: AdoptionDiff = { added: [], changed: [], deleted: [], moved: [], duplicates: [], collisions: [] };
  const goneByHash = new Map<string, string>();
  for (const [file, entry] of before) if (!after.has(file)) goneByHash.set(entry.sha256, file);
  for (const [file, entry] of after) {
    const old = before.get(file);
    if (!old) { const from = goneByHash.get(entry.sha256); if (from) { diff.moved.push({ from, to: file }); goneByHash.delete(entry.sha256); } else diff.added.push(file); }
    else if (old.sha256 !== entry.sha256) diff.changed.push(file);
    if (entry.duplicate_of) diff.duplicates.push(file);
    if (entry.title_collision_with?.length) diff.collisions.push(file);
  }
  diff.deleted = [...before.keys()].filter((file) => !after.has(file) && [...goneByHash.values()].includes(file));
  return diff;
}

export const adoptionIndexRelative = (projectDir: string, repoId: string) => `${projectDir}/knowledge-adoption/${repoId}.yaml`;

export function readAdoptionIndex(root: string, projectDir: string, repoId: string): AdoptionIndex | undefined {
  const file = path.join(root, adoptionIndexRelative(projectDir, repoId));
  if (!fs.existsSync(file)) return undefined;
  const value = readBoundedYaml(file, adoptionIndexRelative(projectDir, repoId));
  if (!value || value.schema_version !== 1 || value.repo_id !== repoId ||
      !Array.isArray(value.sources) || !value.sources.every((item: unknown) => typeof item === "string") ||
      !Array.isArray(value.entries) || !value.entries.every((entry: AdoptedEntry) => entry && typeof entry.path === "string" &&
        typeof entry.title === "string" && typeof entry.category === "string" && typeof entry.sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(entry.sha256) && Array.isArray(entry.topic_triggers) && entry.topic_triggers.every(trigger => typeof trigger === "string"))) throw new CliError(`${adoptionIndexRelative(projectDir, repoId)} is not a valid adoption index. Remove it and re-run "poimen knowledge adopt".`);
  return value as AdoptionIndex;
}
export const renderAdoptionIndex = (index: AdoptionIndex) => `# Managed by Poimen: index of existing documentation. Documents are not modified or verified by this file.\n${stringifyYaml(index)}`;

export interface AdoptionSummary {
  repo_id: string; mode: AdoptionMode; documents: number; duplicates: number; title_collisions: number; truncated: boolean; generated_at: string;
  /** Documents whose exact current content a human approved. */
  approved: number;
  /** Recorded approvals that no longer apply because the document changed, moved or was deleted (or cannot be checked). */
  approvals_withdrawn: number;
  /** Set when the approval record itself could not be read; every document is then treated as unverified. */
  approval_error?: string;
  verification: "unverified-draft" | "partly-human-approved" | "human-approved";
}

/** Summarize one adoption index. Documents are unverified drafts unless `approval` shows a still-valid human approval. */
export function summarizeAdoption(index: AdoptionIndex, approval: AdoptedApprovalState = { approved: [], withdrawn: [] }, approvalError?: string): AdoptionSummary {
  const documents = index.entries.filter((entry) => !entry.duplicate_of).length;
  const approved = approval.approved.length;
  return {
    repo_id: index.repo_id, mode: index.mode, documents,
    duplicates: index.entries.filter((entry) => entry.duplicate_of).length,
    title_collisions: index.entries.filter((entry) => entry.title_collision_with?.length).length,
    truncated: Boolean(index.truncated), generated_at: index.generated_at,
    approved, approvals_withdrawn: approval.withdrawn.length, ...(approvalError ? { approval_error: approvalError } : {}),
    verification: approved === 0 ? "unverified-draft" : approved === documents ? "human-approved" : "partly-human-approved",
  };
}

/**
 * Summaries of every adoption index recorded in the control repository (read-only; unreadable indexes are skipped).
 * Approvals are verified against the documents on disk; a repository that cannot be resolved here has none verified.
 */
export function listAdoptionSummaries(controlRoot: string, projectDir: string, onlyRepoId?: string): AdoptionSummary[] {
  const dir = path.join(controlRoot, projectDir, "knowledge-adoption");
  let names: string[];
  try { names = fs.readdirSync(dir).filter((name) => name.endsWith(".yaml")).sort(); } catch { return []; }
  const result: AdoptionSummary[] = [];
  for (const name of names) {
    const repoId = name.slice(0, -".yaml".length);
    if (onlyRepoId && repoId !== onlyRepoId) continue;
    let index: AdoptionIndex | undefined;
    try { index = readAdoptionIndex(controlRoot, projectDir, repoId); } catch { continue; /* an invalid index is reported by `knowledge adopt` */ }
    if (!index) continue;
    try {
      const approvals = readAdoptionApprovals(controlRoot, projectDir, repoId);
      const state = approvals?.approvals.length ? verifyAdoptedApprovals(index, approvals, adoptionRootOrUndefined(controlRoot, repoId)) : undefined;
      result.push(summarizeAdoption(index, state));
    } catch (error) {
      result.push(summarizeAdoption(index, undefined, error instanceof Error ? error.message : String(error)));
    }
  }
  return result;
}

export function describeAdoption(summary: AdoptionSummary): string {
  const details = `(${summary.mode}${summary.truncated ? ", scan limit reached" : ""}${summary.duplicates ? `, ${summary.duplicates} duplicate(s)` : ""}${summary.title_collisions ? `, ${summary.title_collisions} shared title(s)` : ""})`;
  const withdrawn = summary.approvals_withdrawn ? `; ${summary.approvals_withdrawn} earlier approval(s) withdrawn because the document changed, moved or was deleted` : "";
  const unreadable = summary.approval_error ? `; approvals could not be read (${summary.approval_error})` : "";
  if (!summary.approved) return `${summary.repo_id}: ${summary.documents} adopted document(s) indexed as unverified drafts ${details}${withdrawn}${unreadable}; not part of approved knowledge`;
  return `${summary.repo_id}: ${summary.documents} adopted document(s) indexed ${details}: ${summary.approved} approved by a human for their exact current content, ${summary.documents - summary.approved} unverified draft(s)${withdrawn}`;
}
