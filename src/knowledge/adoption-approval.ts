import { knowledgeRoleOf } from "./placement.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { resolveRepositoryFile, resolveRepositoryTarget } from "../context/repository-router.js";
import { CliError } from "../types/index.js";
import { sha256 } from "../utils/hashing.js";
import { readBoundedText } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { isAiIdentity } from "../lifecycle/task-closure.js";
import type { AdoptionIndex } from "./adoption.js";

/**
 * Human approval of adopted documents (F-06). It reuses the knowledge approval conventions:
 * `actor_type: human`, a non-AI `decided_by`, a `source_reference`, and the channel the decision
 * came through (`terminal` or `agent-session`, as for `poimen approve`). Each approval is bound to
 * the document's exact content hash. A changed, deleted or moved document is never approved:
 * verification compares the record with the index entry and the file on disk every time it is read,
 * and re-running `knowledge adopt` drops records that no longer match.
 */
export interface AdoptedApprovalRecord {
  path: string;
  sha256: string;
  approved_at: string;
  actor_type: "human";
  decided_by: string;
  source_reference: string;
  channel: "terminal" | "agent-session";
}
export interface AdoptedApprovalFile { schema_version: 1; repo_id: string; approvals: AdoptedApprovalRecord[]; }

/** Kept beside the adoption index, in its own directory so it is never read as an index. */
export const adoptionApprovalRelative = (projectDir: string, repoId: string) => `${projectDir}/knowledge-adoption/approvals/${repoId}.yaml`;
const MAX_DOCUMENT_BYTES = 1024 * 1024;

const isRecord = (value: unknown): value is AdoptedApprovalRecord => {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.path === "string" && typeof record.sha256 === "string" && /^[0-9a-f]{64}$/.test(record.sha256)
    && typeof record.approved_at === "string" && record.actor_type === "human" && typeof record.decided_by === "string" && record.decided_by.trim() !== "" && !isAiIdentity(record.decided_by)
    && typeof record.source_reference === "string" && (record.channel === "terminal" || record.channel === "agent-session");
};

/** The recorded approvals, or undefined when there are none. A malformed file is an error, never "no approvals" silently trusted. */
export function readAdoptionApprovals(controlRoot: string, projectDir: string, repoId: string): AdoptedApprovalFile | undefined {
  const rel = adoptionApprovalRelative(projectDir, repoId);
  const file = path.join(controlRoot, rel);
  if (!fs.existsSync(file)) return undefined;
  const value = readBoundedYaml(file, rel);
  if (!value || value.schema_version !== 1 || value.repo_id !== repoId || !Array.isArray(value.approvals) || !value.approvals.every(isRecord)) {
    throw new CliError(`${rel} is not a valid adopted-document approval record. Restore it from version control, or remove it (every adopted document then becomes an unverified draft).`);
  }
  return value as AdoptedApprovalFile;
}

export const renderAdoptionApprovals = (file: AdoptedApprovalFile) =>
  `# Managed by Poimen: human approvals of adopted documents. Each approval covers only the exact content hash recorded here.\n${stringifyYaml(file)}`;

/** sha256 of an adopted document as it is on disk now; undefined when it is missing, a link, not a regular file or too large. */
export function currentDocumentHash(root: string, relativePath: string): string | undefined {
  const absolute = path.join(root, relativePath);
  const stat = fs.lstatSync(absolute, { throwIfNoEntry: false });
  if (!stat || stat.isSymbolicLink() || !stat.isFile()) return undefined;
  try {
    resolveRepositoryFile(root, relativePath); // a linked parent folder must not lead outside the repository
    return sha256(readBoundedText(absolute, MAX_DOCUMENT_BYTES, relativePath, { noFollow: true }));
  } catch { return undefined; }
}

export interface AdoptedApprovalState {
  /** Paths whose recorded approval matches the index entry and the file on disk. */
  approved: string[];
  /** Recorded approvals that no longer apply, with the reason. */
  withdrawn: Array<{ path: string; reason: string }>;
}

/**
 * Which recorded approvals still hold. `root` is the repository the documents live in; when it cannot be
 * resolved, nothing can be verified and every approval is reported as withdrawn.
 */
export function verifyAdoptedApprovals(index: AdoptionIndex | undefined, approvals: AdoptedApprovalFile | undefined, root: string | undefined): AdoptedApprovalState {
  const entries = new Map((index?.entries ?? []).map((entry) => [entry.path, entry]));
  const state: AdoptedApprovalState = { approved: [], withdrawn: [] };
  for (const record of approvals?.approvals ?? []) {
    const entry = entries.get(record.path);
    let reason: string | undefined;
    if (!entry) reason = "no longer indexed (deleted or moved)";
    else if (entry.duplicate_of) reason = `now a duplicate of ${entry.duplicate_of}`;
    else if (entry.sha256 !== record.sha256) reason = "changed since it was approved";
    else if (root === undefined) reason = "repository is unavailable, so the approval cannot be verified";
    else {
      const current = currentDocumentHash(root, record.path);
      if (current === undefined) reason = "deleted, moved or unreadable since it was approved";
      else if (current !== record.sha256) reason = "changed since it was approved";
    }
    if (reason) state.withdrawn.push({ path: record.path, reason });
    else state.approved.push(record.path);
  }
  return state;
}

/** Deterministic identity of a set of (path, content hash) pairs: what a human reviews and approves. */
export function adoptedRevision(items: ReadonlyArray<{ path: string; sha256: string }>): string {
  const lines = [...items].sort((a, b) => a.path.localeCompare(b.path)).map((item) => `${item.path}\t${item.sha256}\n`).join("");
  return `adopted-sha256:${sha256(lines)}`;
}

export interface AdoptionTarget {
  controlRoot: string;
  projectDir: string;
  repoId: string;
  root: string;
  role: "standalone" | "control" | "member";
  policy: "target-repo" | "reference-only";
}

/** Resolve the repository whose adopted documentation a command works on (the control/standalone repository, or a registered member). */
export function resolveAdoptionTarget(cwd: string, repositoryId?: string): AdoptionTarget {
  const controlRoot = path.resolve(cwd);
  const discovery = discoverNamespace(controlRoot);
  if (discovery.status === "conflict") throw new CliError(discovery.reason);
  if (discovery.status !== "configured") throw new CliError("No configured Poimen namespace was found here. Run `poimen setup` first, then re-run from the repository or workspace control repository.");
  const projectDir = discovery.ns.projectDir;
  const project = readBoundedYaml(path.join(controlRoot, projectPath(discovery.ns, "project.yaml")));
  const controlId: string | undefined = project?.repo?.id;
  if (!controlId) throw new CliError("The project configuration does not declare repo.id.");
  const role = knowledgeRoleOf(discovery.manifest.identity);
  if (!repositoryId || repositoryId === controlId) return { controlRoot, projectDir, repoId: controlId, root: controlRoot, role, policy: "target-repo" };
  const localFile = path.join(controlRoot, localPath(discovery.ns, "config.yaml"));
  const local = fs.existsSync(localFile) ? readBoundedYaml(localFile) : {};
  const route = resolveRepositoryTarget({ controlRoot, namespace: discovery.ns.id, project, local }, repositoryId);
  return { controlRoot, projectDir, repoId: route.repoId, root: route.root, role: "member", policy: route.placement };
}

/** The documents' repository root for a status report, or undefined when it cannot be resolved here. */
export function adoptionRootOrUndefined(controlRoot: string, repoId: string): string | undefined {
  try { return resolveAdoptionTarget(controlRoot, repoId).root; } catch { return undefined; }
}
