import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { CliError } from "../types/index.js";

export const DEFAULT_BASE_BRANCH = "master";
export const MAX_TASK_BRANCH_LENGTH = 48;

export type DirtyResolution = "none" | "carried-to-task-branch" | "staged-and-carried" | "discarded-before-switch" | "isolated-worktree";
export type DirtyRepositoryChoice = "carry" | "stage-and-carry" | "discard" | "manual-clean";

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

export interface WorktreeChangeSummary {
  staged: number;
  modified: number;
  untracked: number;
}

export interface BranchProvisionResult {
  repo_id: string;
  branch: string;
  base_branch: string;
  base_revision: string;
  outcome: "created" | "reused";
  dirty_resolution: DirtyResolution;
  /** Machine-local only. Never serialize this field into the committed task manifest. */
  worktree_path?: string;
}

export interface BranchProvisionOptions {
  taskId: string;
  /** Absolute or cwd-relative physical root for Poimen-managed linked worktrees. */
  worktreeRoot: string;
  /** Namespace-relative local runtime root persisted in runtime.yaml. */
  runtimeWorktreeRoot: string;
  resolutions?: Readonly<Record<string, DirtyRepositoryChoice>>;
}

export interface BranchProvisioningPrompt {
  repo_id: string;
  repository_path: string;
  current_branch: string | null;
  target_branch: string;
  base_branch: string;
  changes: WorktreeChangeSummary;
  carry_allowed: boolean;
  carry_disabled_reason?: string;
  selected: DirtyRepositoryChoice | null;
}

interface PreparedTarget {
  target: BranchTarget;
  canonicalPath: string;
  baseBranch: string;
  baseRef: string;
  baseRevision: string;
  originalBranch: string | null;
  originalRevision: string;
  statusSnapshot: string;
  changes: WorktreeChangeSummary;
  action: "create" | "reuse-local" | "reuse-remote";
  dirtyResolution: DirtyResolution;
  worktreePath?: string;
  runtimeWorktreePath?: string;
}

export interface BranchProvisioningPlan {
  status: "ready" | "waiting-for-human";
  branch: string;
  waiting_reason?: "dirty-resolution-required" | "manual-clean" | "carry-unavailable";
  prompts: BranchProvisioningPrompt[];
  /** Opaque validated transaction data. Call applyBranchProvisioningPlan rather than editing it. */
  prepared: PreparedTarget[];
}

export class DirtyWorktreeResolutionRequired extends CliError {
  constructor(public readonly plan: BranchProvisioningPlan) {
    super("Uncommitted changes require an explicit per-repository resolution; no Git or task-artifact changes were made.");
    this.name = "DirtyWorktreeResolutionRequired";
  }
}

export class CarryChangesError extends CliError {
  public readonly alternatives = ["stage-and-carry", "discard", "manual-clean"] as const;

  constructor(repoId: string, detail: string) {
    super(`Could not carry uncommitted changes for "${repoId}" safely: ${detail}. The original state was preserved where possible. Choose another explicit resolution.`);
    this.name = "CarryChangesError";
  }
}

export function formatDirtyWorktreePrompt(prompt: BranchProvisioningPrompt): string {
  const carryNote = prompt.carry_allowed
    ? [
        `1. Carry changes to ${prompt.target_branch}`,
        "   Keep using this working directory and carry the current staged,",
        "   unstaged, and untracked changes onto the new task branch.",
      ]
    : [
        `1. Carry changes to ${prompt.target_branch} (Unavailable)`,
        `   ${prompt.carry_disabled_reason ?? "The current Git state cannot be carried safely."}`,
      ];
  return [
    "Uncommitted changes detected",
    "",
    `Repository:      ${prompt.repo_id}`,
    `Path:            ${prompt.repository_path}`,
    `Current branch:  ${prompt.current_branch ?? "detached HEAD"}`,
    `Target branch:   ${prompt.target_branch}`,
    `Configured base: ${prompt.base_branch}`,
    `Changes:         ${prompt.changes.staged} staged · ${prompt.changes.modified} modified · ${prompt.changes.untracked} untracked`,
    "",
    "How should Poimen continue?",
    "",
    ...carryNote,
    "",
    `2. Stage current changes and move to the new branch${prompt.carry_allowed ? "" : " (Unavailable)"}`,
    ...(prompt.carry_allowed
      ? ["   Preserve the current changes, create/switch to the task branch,", "   then stage the current changes. No commit is created."]
      : [`   ${prompt.carry_disabled_reason ?? "The current Git state cannot be moved safely."}`]),
    "",
    "3. Discard current changes and switch to the new branch",
    "   Permanently discard staged, modified, and untracked changes, then switch.",
    "   WARNING: This is irreversible and can permanently remove uncommitted work.",
    "",
    "4. Let me clean up the current branch manually",
    "   Make no Git or task changes. Clean the repository manually and retry.",
    "",
    "No option is selected or recommended automatically.",
  ].join("\n");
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

/**
 * Resolve every repository, base, collision, status, and dirty choice without mutation.
 * A dirty repository with no explicit choice returns WAITING_FOR_HUMAN semantics.
 */
export function planTaskBranchProvisioning(
  branch: string,
  targets: readonly BranchTarget[],
  options: BranchProvisionOptions,
  runner: GitRunner = runGit,
): BranchProvisioningPlan {
  if (targets.length === 0) throw new CliError("At least one changing repository is required.");
  assertValidGitBranchName(branch, runner);
  assertManagedPathSegment(options.taskId, "task ID");
  const ids = new Set<string>();
  const paths = new Set<string>();
  const prompts: BranchProvisioningPrompt[] = [];
  let waitingReason: BranchProvisioningPlan["waiting_reason"];

  const prepared = targets.map((target): PreparedTarget => {
    assertManagedPathSegment(target.repoId, "repository ID");
    if (ids.has(target.repoId)) throw new CliError(`Duplicate branch target repo ID "${target.repoId}".`);
    ids.add(target.repoId);
    const canonicalPath = git(target, ["rev-parse", "--show-toplevel"], runner).trim();
    const pathKey = canonicalPath.toLowerCase();
    if (paths.has(pathKey)) throw new CliError(`Multiple repo IDs resolve to the same Git worktree: ${canonicalPath}.`);
    paths.add(pathKey);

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
    const statusSnapshot = git(target, ["status", "--porcelain=v1", "--untracked-files=normal"], runner);
    const changes = summarizeStatus(statusSnapshot);
    const dirty = statusSnapshot.trim().length > 0;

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

    let dirtyResolution: DirtyResolution = "none";
    let worktreePath: string | undefined;
    let runtimeWorktreePath: string | undefined;
    if (dirty) {
      const selected = options.resolutions?.[target.repoId] ?? null;
      const carryDisabledReason = unsafeCarryReason(target, runner);
      prompts.push({
        repo_id: target.repoId,
        repository_path: canonicalPath,
        current_branch: originalBranch,
        target_branch: branch,
        base_branch: baseBranch,
        changes,
        carry_allowed: !carryDisabledReason,
        ...(carryDisabledReason ? { carry_disabled_reason: carryDisabledReason } : {}),
        selected,
      });
      if (!selected) waitingReason ??= "dirty-resolution-required";
      else if (selected === "manual-clean") waitingReason = "manual-clean";
      else if (selected === "carry" || selected === "stage-and-carry") {
        if (carryDisabledReason) waitingReason ??= "carry-unavailable";
        else dirtyResolution = selected === "carry" ? "carried-to-task-branch" : "staged-and-carried";
      } else if (selected === "discard") dirtyResolution = "discarded-before-switch";
      else throw new CliError(`Unknown dirty resolution for "${target.repoId}".`);
    }

    return {
      target, canonicalPath, baseBranch, baseRef, baseRevision, originalBranch, originalRevision,
      statusSnapshot, changes, dirtyResolution, worktreePath, runtimeWorktreePath,
      action: hasLocal ? "reuse-local" : hasRemote ? "reuse-remote" : "create",
    };
  });

  return {
    status: waitingReason ? "waiting-for-human" : "ready",
    branch,
    ...(waitingReason ? { waiting_reason: waitingReason } : {}),
    prompts,
    prepared,
  };
}

/** Apply only a complete, validated plan. All repositories are rechecked before mutation. */
export function applyBranchProvisioningPlan(
  plan: BranchProvisioningPlan,
  runner: GitRunner = runGit,
): BranchProvisionResult[] {
  if (plan.status !== "ready") throw new DirtyWorktreeResolutionRequired(plan);
  revalidatePlan(plan, runner);

  const changed: Array<{ item: PreparedTarget; kind: "switched" | "worktree"; deleteBranch: boolean }> = [];
  const irreversible: string[] = [];
  try {
    const results: BranchProvisionResult[] = [];
    for (const item of plan.prepared) {
      {
        if (item.dirtyResolution === "discarded-before-switch") {
          irreversible.push(item.target.repoId);
          const reset = runner(item.target.path, ["reset", "--hard", "HEAD"]);
          if (reset.status !== 0) throw new CliError(`Discard failed for "${item.target.repoId}": ${gitFailure(reset)}`);
          const clean = runner(item.target.path, ["clean", "-fd"]);
          if (clean.status !== 0) throw new CliError(`Untracked cleanup failed for "${item.target.repoId}" after tracked changes were discarded: ${gitFailure(clean)}`);
          const remaining = runner(item.target.path, ["status", "--porcelain=v1", "--untracked-files=normal"]);
          if (remaining.status !== 0 || remaining.stdout.trim()) throw new CliError(`Discard left "${item.target.repoId}" dirty; inspect its current state.`);
        }
        const args = switchArgs(plan.branch, item);
        const result = runner(item.target.path, args);
        if (result.status !== 0) {
          if (item.dirtyResolution === "carried-to-task-branch" || item.dirtyResolution === "staged-and-carried") {
            ensureCarryFailureDidNotMutate(item, plan.branch, runner);
            throw new CarryChangesError(item.target.repoId, gitFailure(result));
          }
          throw new CliError(`Git switch failed for "${item.target.repoId}": ${gitFailure(result)}`);
        }
        changed.push({ item, kind: "switched", deleteBranch: item.action !== "reuse-local" });
        if (item.dirtyResolution === "staged-and-carried") {
          irreversible.push(item.target.repoId);
          const stage = runner(item.target.path, ["add", "-A"]);
          if (stage.status !== 0) throw new CliError(`Staging failed for "${item.target.repoId}" after switching: ${gitFailure(stage)}`);
        }
      }
      results.push({
        repo_id: item.target.repoId,
        branch: plan.branch,
        base_branch: item.baseBranch,
        base_revision: item.baseRevision,
        outcome: item.action === "create" ? "created" : "reused",
        dirty_resolution: item.dirtyResolution,
        ...(item.runtimeWorktreePath ? { worktree_path: item.runtimeWorktreePath } : {}),
      });
    }
    return results;
  } catch (error) {
    if (irreversible.length) {
      const states = plan.prepared.map((item) => {
        const branch = runner(item.target.path, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
        const status = runner(item.target.path, ["status", "--porcelain=v1", "--untracked-files=normal"]);
        return `${item.target.repoId}: branch=${branch.status === 0 ? branch.stdout.trim() : "detached/unknown"}, status=${status.status === 0 ? summarizeStatus(status.stdout).staged + " staged, " + summarizeStatus(status.stdout).modified + " modified, " + summarizeStatus(status.stdout).untracked + " untracked" : "unavailable"}`;
      });
      throw new CliError(`Branch provisioning stopped after local changes were staged or discarded in ${irreversible.join(", ")}. Those effects were not restored. Current repository states: ${states.join("; ")}. Original error: ${message(error)}`);
    }
    const rollbackErrors = rollback(changed, plan.branch, runner);
    if (rollbackErrors.length) {
      throw new CliError(`Branch provisioning failed and rollback was incomplete (${rollbackErrors.join("; ")}). Original error: ${message(error)}`);
    }
    throw error;
  }
}

/** Compatibility entry point for clean repositories. Dirty repositories return a resumable waiting error. */
export function provisionTaskBranches(
  branch: string,
  targets: readonly BranchTarget[],
  runner: GitRunner = runGit,
): BranchProvisionResult[] {
  const plan = planTaskBranchProvisioning(branch, targets, {
    taskId: branch,
    worktreeRoot: path.resolve(".poimen-local", "worktrees"),
    runtimeWorktreeRoot: ".poimen-local/worktrees",
  }, runner);
  return applyBranchProvisioningPlan(plan, runner);
}

/** Strip machine-local worktree paths before writing source_control.repositories. */
export function branchResultsForManifest(results: readonly BranchProvisionResult[]): Array<Omit<BranchProvisionResult, "worktree_path">> {
  return results.map(({ worktree_path: _worktreePath, ...entry }) => entry);
}

/** Build the machine-local runtime mapping used by later lifecycle sessions. */
export function branchResultsForRuntime(results: readonly BranchProvisionResult[]): Array<{ repo_id: string; branch: string; path: string }> {
  return results.flatMap((entry) => entry.worktree_path
    ? [{ repo_id: entry.repo_id, branch: entry.branch, path: entry.worktree_path }]
    : []);
}

/** Build the committed/local documents that Requirements writes only after provisioning succeeds. */
export function recordBranchProvisioning(
  manifest: any,
  runtime: any,
  results: readonly BranchProvisionResult[],
): { manifest: any; runtime: any } {
  if (results.length === 0) throw new CliError("Cannot record an empty branch-provisioning result.");
  const branches = new Set(results.map((entry) => entry.branch));
  if (branches.size !== 1) throw new CliError("Branch-provisioning results do not share one task branch.");
  const mappings = branchResultsForRuntime(results);
  const replacedRepoIds = new Set(results.map((entry) => entry.repo_id));
  const priorMappings = Array.isArray(runtime?.worktrees)
    ? runtime.worktrees.filter((entry: any) => !replacedRepoIds.has(entry?.repo_id))
    : [];
  return {
    manifest: {
      ...manifest,
      source_control: {
        branch: results[0]!.branch,
        repositories: branchResultsForManifest(results),
      },
    },
    runtime: {
      schema_version: runtime?.schema_version ?? 1,
      task_id: runtime?.task_id ?? manifest?.task?.id ?? "",
      worktrees: [...priorMappings, ...mappings],
      phase_executions: runtime?.phase_executions ?? [],
    },
  };
}

function switchArgs(branch: string, item: PreparedTarget): string[] {
  if (item.action === "reuse-local") return ["switch", branch];
  const start = item.action === "reuse-remote" ? `refs/remotes/origin/${branch}` : item.baseRef;
  return item.action === "reuse-remote"
    ? ["switch", "--no-track", "-c", branch, start]
    : ["switch", "-c", branch, start];
}

function revalidatePlan(plan: BranchProvisioningPlan, runner: GitRunner): void {
  for (const item of plan.prepared) {
    const status = git(item.target, ["status", "--porcelain=v1", "--untracked-files=normal"], runner);
    const revision = git(item.target, ["rev-parse", "HEAD"], runner).trim();
    const baseRevision = git(item.target, ["rev-parse", item.baseRef], runner).trim();
    const branchProbe = runner(item.target.path, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
    const currentBranch = branchProbe.status === 0 ? branchProbe.stdout.trim() : null;
    if (status !== item.statusSnapshot || revision !== item.originalRevision || currentBranch !== item.originalBranch || baseRevision !== item.baseRevision) {
      throw new CliError(`Repository "${item.target.repoId}" changed after preflight; the complete provisioning plan must be rebuilt.`);
    }
    if (item.worktreePath && fs.existsSync(item.worktreePath)) {
      throw new CliError(`Poimen-managed worktree path appeared after preflight for "${item.target.repoId}"; no changes were made.`);
    }
  }
}

function rollback(
  changed: Array<{ item: PreparedTarget; kind: "switched" | "worktree"; deleteBranch: boolean }>,
  branch: string,
  runner: GitRunner,
): string[] {
  const errors: string[] = [];
  for (const change of changed.reverse()) {
    const { item } = change;
    let restored = true;
    if (change.kind === "worktree") {
      const status = runner(item.worktreePath!, ["status", "--porcelain=v1", "--untracked-files=normal"]);
      if (status.status !== 0 || status.stdout.trim()) {
        errors.push(`${item.target.repoId}: created worktree is not clean and was preserved`);
        restored = false;
      } else {
        const remove = runner(item.target.path, ["worktree", "remove", item.worktreePath!]);
        if (remove.status !== 0) {
          errors.push(`${item.target.repoId}: worktree cleanup failed`);
          restored = false;
        }
      }
    } else {
      const restoreArgs = item.originalBranch
        ? ["switch", item.originalBranch]
        : ["switch", "--detach", item.originalRevision];
      const restore = runner(item.target.path, restoreArgs);
      if (restore.status !== 0) {
        errors.push(`${item.target.repoId}: restore failed`);
        restored = false;
      } else {
        const status = runner(item.target.path, ["status", "--porcelain=v1", "--untracked-files=normal"]);
        if (status.status !== 0 || status.stdout !== item.statusSnapshot) {
          errors.push(`${item.target.repoId}: restored worktree does not match the preflight snapshot`);
          restored = false;
        }
      }
    }
    if (restored && change.deleteBranch) {
      const remove = runner(item.target.path, ["branch", "-d", branch]);
      if (remove.status !== 0) errors.push(`${item.target.repoId}: branch cleanup failed`);
    }
  }
  return errors;
}

function ensureCarryFailureDidNotMutate(item: PreparedTarget, branch: string, runner: GitRunner): void {
  const current = runner(item.target.path, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const currentBranch = current.status === 0 ? current.stdout.trim() : null;
  if (currentBranch !== item.originalBranch) {
    const restoreArgs = item.originalBranch ? ["switch", item.originalBranch] : ["switch", "--detach", item.originalRevision];
    const restore = runner(item.target.path, restoreArgs);
    if (restore.status !== 0) throw new CliError(`Carry failed for "${item.target.repoId}" and the original branch could not be restored.`);
  }
  const status = runner(item.target.path, ["status", "--porcelain=v1", "--untracked-files=normal"]);
  if (status.status !== 0 || status.stdout !== item.statusSnapshot) {
    throw new CliError(`Carry failed for "${item.target.repoId}" and the working state no longer matches the preflight snapshot.`);
  }
  const branchExists = runner(item.target.path, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
  if (branchExists.status === 0 && item.action === "create") {
    const remove = runner(item.target.path, ["branch", "-d", branch]);
    if (remove.status !== 0) throw new CliError(`Carry failed for "${item.target.repoId}" and the attempt-created branch could not be removed safely.`);
  }
}

function unsafeCarryReason(target: BranchTarget, runner: GitRunner): string | undefined {
  const unmerged = runner(target.path, ["diff", "--name-only", "--diff-filter=U"]);
  if (unmerged.status !== 0) return "Git could not inspect unresolved conflicts";
  if (unmerged.stdout.trim()) return "the worktree contains unresolved merge conflicts";
  for (const marker of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "REBASE_HEAD"]) {
    const markerPath = runner(target.path, ["rev-parse", "--git-path", marker]);
    if (markerPath.status === 0) {
      const resolved = path.resolve(target.path, markerPath.stdout.trim());
      if (fs.existsSync(resolved)) return `Git operation state ${marker} is active`;
    }
  }
  return undefined;
}

function summarizeStatus(status: string): WorktreeChangeSummary {
  const summary = { staged: 0, modified: 0, untracked: 0 };
  for (const line of status.split(/\r?\n/).filter(Boolean)) {
    const x = line[0] ?? " ";
    const y = line[1] ?? " ";
    if (x === "?" && y === "?") summary.untracked += 1;
    else {
      if (x !== " ") summary.staged += 1;
      if (y !== " ") summary.modified += 1;
    }
  }
  return summary;
}

function assertManagedPathSegment(value: string, label: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) throw new CliError(`Invalid ${label} for managed worktree path: "${value}".`);
}

function joinRuntimePath(...parts: string[]): string {
  return parts.map((part) => part.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/");
}

function succeeds(target: BranchTarget, args: readonly string[], runner: GitRunner): boolean {
  return runner(target.path, args).status === 0;
}

function git(target: BranchTarget, args: readonly string[], runner: GitRunner): string {
  const result = runner(target.path, args);
  if (result.status !== 0) {
    throw new CliError(`Git ${args[0]} failed for "${target.repoId}": ${gitFailure(result)}`);
  }
  return result.stdout;
}

function gitFailure(result: GitResult): string {
  return (result.stderr || result.stdout || "unknown error").trim();
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
