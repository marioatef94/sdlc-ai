import { spawnSync } from "node:child_process";
import { CliError } from "../types/index.js";

export const DEFAULT_BASE_BRANCH = "master";
export const MAX_TASK_BRANCH_LENGTH = 48;

export interface BranchNameInput {
  namespace: string;
  title: string;
  externalId?: string | null;
  existingNames?: readonly string[];
}

export interface BranchTarget {
  repoId: string;
  path: string;
  baseBranch?: string;
  reuseAllowed?: boolean;
}

export interface BranchProvisionResult {
  repo_id: string;
  branch: string;
  base_branch: string;
  base_revision: string;
  outcome: "created" | "reused";
}

export function taskManifestAllowsBranchReuse(
  manifest: unknown,
  expected: { taskId: string; branch: string; repoId: string; externalId?: string | null },
): boolean {
  if (!manifest || typeof manifest !== "object") return false;
  const value = manifest as any;
  if (value.task?.id !== expected.taskId || value.source_control?.branch !== expected.branch) return false;
  if (expected.externalId !== undefined && (value.source?.external_id ?? null) !== expected.externalId) return false;
  return Array.isArray(value.source_control?.repositories) &&
    value.source_control.repositories.some((entry: any) =>
      entry?.repo_id === expected.repoId && entry?.branch === expected.branch,
    );
}

interface GitResult { status: number | null; stdout: string; stderr: string }
export type GitRunner = (cwd: string, args: readonly string[]) => GitResult;

const runGit: GitRunner = (cwd, args) => {
  const result = spawnSync("git", ["-C", cwd, ...args], {
    encoding: "utf8", shell: false, timeout: 15_000,
  });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
};

/** Exact Jira-style IDs win; other sources use a short namespace-prefixed title slug. */
export function deriveRequirementsBranchName(input: BranchNameInput): string {
  const externalId = input.externalId?.trim();
  if (externalId && /^[A-Za-z][A-Za-z0-9]*-[0-9]+$/.test(externalId)) return externalId;

  const words = input.title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  let slug = words.join("-");
  const available = MAX_TASK_BRANCH_LENGTH - input.namespace.length - 1;
  if (slug.length > available) {
    slug = slug.slice(0, available).replace(/-[^-]*$/, "").replace(/-+$/, "");
  }
  if (slug) return `${input.namespace}-${slug}`;

  const names = new Set((input.existingNames ?? []).map((name) => name.toLowerCase()));
  for (let index = 1; index <= 99; index += 1) {
    const candidate = `${input.namespace}-${String(index).padStart(2, "0")}`;
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
  throw new CliError(`No numeric task branch is available for namespace "${input.namespace}".`);
}

export function assertValidGitBranchName(name: string, runner: GitRunner = runGit): void {
  if (!name || name.length > MAX_TASK_BRANCH_LENGTH || name.startsWith("-") || name.includes("..")) {
    throw new CliError(`Invalid task branch name "${name}".`);
  }
  const result = runner(process.cwd(), ["check-ref-format", "--branch", name]);
  if (result.status !== 0) throw new CliError(`Invalid task branch name "${name}".`);
}

interface PreparedTarget {
  target: BranchTarget;
  baseBranch: string;
  baseRef: string;
  baseRevision: string;
  originalBranch: string | null;
  originalRevision: string;
  action: "create" | "reuse-local" | "reuse-remote";
}

/**
 * Preflight every repo, then switch all of them. No fetch, push, tracking, merge, or PR
 * operation is ever issued. A mid-transaction failure restores the original refs.
 */
export function provisionTaskBranches(
  branch: string,
  targets: readonly BranchTarget[],
  runner: GitRunner = runGit,
): BranchProvisionResult[] {
  if (targets.length === 0) throw new CliError("At least one changing repository is required.");
  assertValidGitBranchName(branch, runner);
  const ids = new Set<string>();
  const paths = new Set<string>();
  const prepared = targets.map((target) => {
    if (ids.has(target.repoId)) throw new CliError(`Duplicate branch target repo ID "${target.repoId}".`);
    ids.add(target.repoId);
    const canonical = git(target, ["rev-parse", "--show-toplevel"], runner).trim();
    const pathKey = canonical.toLowerCase();
    if (paths.has(pathKey)) throw new CliError(`Multiple repo IDs resolve to the same Git worktree: ${canonical}.`);
    paths.add(pathKey);
    const dirty = git(target, ["status", "--porcelain", "--untracked-files=normal"], runner);
    if (dirty.trim()) throw new CliError(`Repository "${target.repoId}" has uncommitted changes; branch provisioning paused.`);

    const baseBranch = target.baseBranch?.trim() || DEFAULT_BASE_BRANCH;
    assertValidGitBranchName(baseBranch, runner);
    const localBase = succeeds(target, ["show-ref", "--verify", "--quiet", `refs/heads/${baseBranch}`], runner);
    const remoteBase = succeeds(target, ["show-ref", "--verify", "--quiet", `refs/remotes/origin/${baseBranch}`], runner);
    if (!localBase && !remoteBase) {
      throw new CliError(`Base branch "${baseBranch}" is unavailable in "${target.repoId}" locally and as origin/${baseBranch}; Poimen did not fetch.`);
    }
    const baseRef = localBase ? `refs/heads/${baseBranch}` : `refs/remotes/origin/${baseBranch}`;
    const baseRevision = git(target, ["rev-parse", baseRef], runner).trim();
    const originalRevision = git(target, ["rev-parse", "HEAD"], runner).trim();
    const branchProbe = runner(target.path, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
    const originalBranch = branchProbe.status === 0 ? branchProbe.stdout.trim() : null;
    const refs = git(target, ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"], runner)
      .split(/\r?\n/).filter(Boolean);
    const localRef = `refs/heads/${branch}`;
    const remoteRef = `refs/remotes/origin/${branch}`;
    const caseCollision = refs.find((ref) =>
      (ref.startsWith("refs/heads/") || ref.startsWith("refs/remotes/origin/")) &&
      ref.toLowerCase() === (ref.startsWith("refs/heads/") ? localRef : remoteRef).toLowerCase() &&
      ref !== localRef && ref !== remoteRef,
    );
    if (caseCollision) throw new CliError(`Branch "${branch}" conflicts by case with ${caseCollision} in "${target.repoId}".`);
    const hasLocal = refs.includes(localRef);
    const hasRemote = refs.includes(remoteRef);
    if ((hasLocal || hasRemote) && !target.reuseAllowed) {
      throw new CliError(`Branch "${branch}" already exists in "${target.repoId}" but is not recorded for this task.`);
    }
    return {
      target, baseBranch, baseRef, baseRevision, originalBranch, originalRevision,
      action: hasLocal ? "reuse-local" as const : hasRemote ? "reuse-remote" as const : "create" as const,
    };
  });

  const changed: Array<{ item: PreparedTarget; deleteBranch: boolean }> = [];
  try {
    const results: BranchProvisionResult[] = [];
    for (const item of prepared) {
      if (item.action === "reuse-local") {
        git(item.target, ["switch", branch], runner);
        changed.push({ item, deleteBranch: false });
      } else {
        const start = item.action === "reuse-remote" ? `refs/remotes/origin/${branch}` : item.baseRef;
        git(item.target, ["switch", "--no-track", "-c", branch, start], runner);
        changed.push({ item, deleteBranch: true });
      }
      results.push({
        repo_id: item.target.repoId,
        branch,
        base_branch: item.baseBranch,
        base_revision: item.baseRevision,
        outcome: item.action === "create" ? "created" : "reused",
      });
    }
    return results;
  } catch (error) {
    const rollbackErrors: string[] = [];
    for (const change of changed.reverse()) {
      const { item } = change;
      const restore = item.originalBranch
        ? runner(item.target.path, ["switch", item.originalBranch])
        : runner(item.target.path, ["switch", "--detach", item.originalRevision]);
      if (restore.status !== 0) rollbackErrors.push(`${item.target.repoId}: restore failed`);
      if (change.deleteBranch) {
        const remove = runner(item.target.path, ["branch", "-D", branch]);
        if (remove.status !== 0) rollbackErrors.push(`${item.target.repoId}: branch cleanup failed`);
      }
    }
    if (rollbackErrors.length) {
      throw new CliError(`Branch provisioning failed and rollback was incomplete (${rollbackErrors.join("; ")}). Original error: ${message(error)}`);
    }
    throw error;
  }
}

function succeeds(target: BranchTarget, args: readonly string[], runner: GitRunner): boolean {
  return runner(target.path, args).status === 0;
}

function git(target: BranchTarget, args: readonly string[], runner: GitRunner): string {
  const result = runner(target.path, args);
  if (result.status !== 0) {
    throw new CliError(`Git ${args[0]} failed for "${target.repoId}": ${(result.stderr || result.stdout || "unknown error").trim()}`);
  }
  return result.stdout;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
