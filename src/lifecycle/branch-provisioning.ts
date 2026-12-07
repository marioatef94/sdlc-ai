import * as fs from "node:fs";
import * as path from "node:path";
import { writeContainedFile } from "../utils/filesystem.js";
import { spawnSync } from "node:child_process";
import { gitProbeEnv } from "../utils/git-prerequisite.js";
import { CliError } from "../types/index.js";

export const DEFAULT_BASE_BRANCH = "master";
export const MAX_TASK_BRANCH_LENGTH = 48;

export type DirtyResolution = "none" | "carried-to-task-branch" | "staged-and-carried" | "discarded-before-switch" | "isolated-worktree";
export type DirtyRepositoryChoice = "carry" | "stage-and-carry" | "discard-and-switch" | "isolated-worktree" | "manual-clean";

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
  /**
   * Repo IDs for which the human typed the exact discard confirmation. "discard-and-switch" is
   * refused without it. Tracked staged/unstaged changes are saved as a patch under `discardBackupDir`
   * before being discarded; untracked and ignored files are never touched (a switch that would
   * overwrite one is refused with SwitchObstructedError).
   */
  discardConfirmed?: readonly string[];
  discardBackupDir?: string;
  /** Containment root for discard backups (the control repository); defaults to the backup dir. */
  discardBackupRoot?: string;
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
  /** Where discarded tracked changes are saved as a patch (discard-and-switch only). */
  discardBackupDir?: string;
  discardBackupRoot?: string;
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
  public readonly alternatives = ["isolated-worktree", "manual-clean"] as const;

  constructor(repoId: string, detail: string) {
    super(`Could not carry uncommitted changes for "${repoId}" safely: ${detail}. Choose isolated-worktree or manual-clean.`);
    this.name = "CarryChangesError";
  }
}

/**
 * Git refuses to overwrite untracked files on a plain switch but silently replaces ignored
 * ones, and `--discard-changes` replaces both. Poimen therefore refuses any switch whose
 * target tree tracks a path occupied by an untracked or ignored file, before any write.
 */
export class SwitchObstructedError extends CliError {
  constructor(public readonly repoId: string, public readonly paths: readonly string[], branch: string, source: string) {
    super(`BLOCKED: switching "${repoId}" to ${branch} would overwrite untracked or ignored files at paths tracked by ${source}: ${paths.join(", ")}. No Git or task-artifact changes were made. Move or remove these files, or choose isolated-worktree or manual-clean.`);
    this.name = "SwitchObstructedError";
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
    "2. Stage all changes and move to the task branch",
    `   Run git add -A, then carry everything onto ${prompt.target_branch}. Nothing is committed.`,
    "",
    "3. Discard tracked changes and switch (destructive)",
    `   Tracked staged and unstaged changes are discarded before switching to ${prompt.target_branch};`,
    "   they are first saved as a patch. Untracked and ignored files are never touched;",
    "   the switch is refused if one occupies a path the target branch tracks.",
    "   Requires explicit confirmation: --confirm-discard <repository-id>.",
    "",
    "4. Use an isolated Git worktree (optional)",
    `   Leave ${prompt.current_branch ?? "detached HEAD"} and its changes exactly where they are and`,
    `   create ${prompt.target_branch} in a separate Poimen-managed worktree.`,
    "",
    "5. Clean manually and retry",
    "   Make no branch or artifact changes. Wait until the repository",
    "   has been cleaned.",
    "",
    "No option is preselected; pressing Enter selects nothing.",
    "No Git changes will be made until you select an option.",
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

interface GitResult {
  status: number | null;
  stdout: string;
  stderr: string;
  /** Undecoded stdout; present when the runner was called with `{ raw: true }`. */
  stdoutBytes?: Uint8Array;
}
export interface GitRunOptions {
  /** Return stdout as undecoded bytes in `stdoutBytes` (recovery patches must be byte-exact). */
  raw?: boolean;
}
export type GitRunner = (cwd: string, args: readonly string[], options?: GitRunOptions) => GitResult;

/** Large enough for realistic recovery patches; overflow fails closed (non-zero result). */
const RAW_MAX_BUFFER = 256 * 1024 * 1024;

const runGit: GitRunner = (cwd, args, options = {}) => {
  if (options.raw) {
    const result = spawnSync("git", ["-C", cwd, ...args], {
      shell: false, timeout: 15_000, maxBuffer: RAW_MAX_BUFFER, env: gitProbeEnv(),
    });
    const bytes = result.stdout ?? Buffer.alloc(0);
    return {
      status: result.error ? null : result.status,
      stdout: bytes.toString("utf8"),
      stdoutBytes: bytes,
      stderr: result.stderr?.toString("utf8") || result.error?.message || "",
    };
  }
  const result = spawnSync("git", ["-C", cwd, ...args], {
    encoding: "utf8", shell: false, timeout: 15_000, env: gitProbeEnv(),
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
  if (typeof result.status === "number" && result.status !== 0) throw new CliError(`Invalid task branch name "${name}".`);
  if (result.status !== 0) {
    throw new CliError(`Git could not be executed to validate task branch name "${name}": ${result.stderr.trim() || "git is unavailable. Install Git or add it to PATH"}.`);
  }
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
      } else if (selected === "discard-and-switch") {
        if (!options.discardConfirmed?.includes(target.repoId)) {
          throw new CliError(`Discarding changes in "${target.repoId}" requires explicit confirmation (--confirm-discard ${target.repoId}). No changes were made.`);
        }
        if (carryDisabledReason) waitingReason ??= "carry-unavailable";
        else dirtyResolution = "discarded-before-switch";
      } else {
        dirtyResolution = "isolated-worktree";
        worktreePath = path.resolve(options.worktreeRoot, options.taskId, target.repoId);
        runtimeWorktreePath = joinRuntimePath(options.runtimeWorktreeRoot, options.taskId, target.repoId);
        if (fs.existsSync(worktreePath)) {
          throw new CliError(`Poimen-managed worktree path already exists for "${target.repoId}": ${worktreePath}`);
        }
      }
    }

    const item: PreparedTarget = {
      target, canonicalPath, baseBranch, baseRef, baseRevision, originalBranch, originalRevision,
      statusSnapshot, changes, dirtyResolution, worktreePath, runtimeWorktreePath,
      action: hasLocal ? "reuse-local" : hasRemote ? "reuse-remote" : "create",
    };
    const switchesInPlace = dirty
      ? dirtyResolution === "carried-to-task-branch" || dirtyResolution === "staged-and-carried" || dirtyResolution === "discarded-before-switch"
      : true;
    if (switchesInPlace) assertSwitchUnobstructed(branch, item, runner);
    return item;
  });

  return {
    ...(options.discardBackupDir ? { discardBackupDir: options.discardBackupDir } : {}),
    ...(options.discardBackupRoot ? { discardBackupRoot: options.discardBackupRoot } : {}),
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

  const changed: ChangedTarget[] = [];
  try {
    const results: BranchProvisionResult[] = [];
    for (const item of plan.prepared) {
      if (item.dirtyResolution === "isolated-worktree") {
        fs.mkdirSync(path.dirname(item.worktreePath!), { recursive: true });
        const args = worktreeAddArgs(plan.branch, item);
        const result = runner(item.target.path, args);
        if (result.status !== 0) throw new CliError(`Git worktree add failed for "${item.target.repoId}": ${gitFailure(result)}`);
        changed.push({ item, kind: "worktree", createdAt: createdRevision(item, plan.branch, runner) });
      } else {
        let discardPatch: string | undefined;
        if (item.dirtyResolution === "discarded-before-switch") {
          discardPatch = saveDiscardPatch(plan, item, runner);
        }
        // Copy the index before the switch touches it, so rollback can put back this exact file: staged,
        // intent-to-add, assume-unchanged and skip-worktree entries included. A discard is meant to lose them.
        const index = item.dirtyResolution === "discarded-before-switch" ? undefined : backupIndex(item, runner);
        const args = switchArgs(plan.branch, item, item.dirtyResolution === "discarded-before-switch");
        const result = runner(item.target.path, args);
        if (result.status !== 0) {
          if (item.dirtyResolution === "carried-to-task-branch") {
            ensureCarryFailureDidNotMutate(item, plan.branch, index, runner);
            removeIndexBackup(index);
            throw new CarryChangesError(item.target.repoId, gitFailure(result));
          }
          // A switch can fail after moving HEAD (for example a failing post-checkout hook): roll that back too.
          const head = runner(item.target.path, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
          if (head.status === 0 && head.stdout.trim() === plan.branch && item.originalBranch !== plan.branch) {
            changed.push({ item, kind: "switched", createdAt: createdRevision(item, plan.branch, runner), index, staging: stagingSnapshot(item, runner) });
          } else removeIndexBackup(index);
          throw new CliError(`Git switch failed for "${item.target.repoId}": ${gitFailure(result)}`);
        }
        const entry: ChangedTarget = { item, kind: "switched", createdAt: createdRevision(item, plan.branch, runner), index, staging: stagingSnapshot(item, runner) };
        changed.push(entry);
        if (item.dirtyResolution === "staged-and-carried") {
          const staged = runner(item.target.path, ["add", "-A"]);
          // Even a failed add may have written the index; the snapshot follows this attempt's last write.
          entry.staging = stagingSnapshot(item, runner);
          if (staged.status !== 0) throw new CliError(`Staging changes failed for "${item.target.repoId}": ${gitFailure(staged)}`);
        }
        void discardPatch;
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
    for (const change of changed) removeIndexBackup(change.index);
    return results;
  } catch (error) {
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

/**
 * Ordinary switches also pass `--no-overwrite-ignore` so Git itself refuses to replace ignored
 * files, as a second safeguard behind the obstruction preflight. Every Git with `git switch`
 * (2.23+) supports it. `--discard-changes` keeps Git's default, so the preflight is the guard.
 */
const PROTECT_IGNORED = "--no-overwrite-ignore";

function switchArgs(branch: string, item: PreparedTarget, discard = false): string[] {
  const force = discard ? ["--discard-changes"] : [PROTECT_IGNORED];
  // Never let a user's submodule.recurse=true setting extend an in-place switch into
  // initialized submodules. The superproject patch backup cannot represent uncommitted
  // submodule worktree edits, so recursive checkout could destroy data it cannot restore.
  const command = ["switch", "--no-recurse-submodules"];
  if (item.action === "reuse-local") return [...command, ...force, branch];
  const start = item.action === "reuse-remote" ? `refs/remotes/origin/${branch}` : item.baseRef;
  return item.action === "reuse-remote"
    ? [...command, ...force, "--no-track", "-c", branch, start]
    : [...command, ...force, "-c", branch, start];
}

/**
 * Save tracked changes before they are discarded; refuses to discard without a backup.
 * `diff HEAD` alone is not enough: a staged change whose working-tree copy was reverted
 * produces an empty HEAD diff. The index and working tree are therefore saved separately
 * (restore with `git apply --index <id>.staged.patch` then `git apply <id>.unstaged.patch`).
 */
function saveDiscardPatch(plan: BranchProvisioningPlan, item: PreparedTarget, runner: GitRunner): string {
  const dir = plan.discardBackupDir;
  if (!dir) throw new CliError(`Refusing to discard changes in "${item.target.repoId}" without a backup location.`);
  // Patches are captured and persisted as raw bytes: decoding stdout would corrupt any
  // non-UTF-8 content. External diff drivers and textconv filters would produce output
  // `git apply` cannot restore, and the run is pinned to the worktree root so a
  // `diff.relative` setting cannot narrow the backup to a subdirectory.
  const capture = (args: string[], label: string): Uint8Array => {
    const result = runner(item.canonicalPath, [...RECOVERY_DIFF, ...args], { raw: true });
    if (result.status !== 0) throw new CliError(`Could not back up ${label} in "${item.target.repoId}" before discarding: ${gitFailure(result)}`);
    if (!(result.stdoutBytes instanceof Uint8Array)) {
      throw new CliError(`Could not back up ${label} in "${item.target.repoId}" before discarding: Git output was not captured byte-for-byte.`);
    }
    return result.stdoutBytes;
  };
  const combined = capture(["HEAD"], "changes");
  const staged = capture(["--cached"], "staged changes");
  const unstaged = capture([], "unstaged changes");
  const containment = plan.discardBackupRoot ?? dir;
  fs.mkdirSync(containment, { recursive: true, mode: 0o700 });
  // Never replace an earlier backup: a retried task-branch run (after another repository
  // failed) gets the next free name, so the first discard stays recoverable.
  let stem = item.target.repoId;
  for (let n = 2; fs.existsSync(path.join(dir, `${stem}.patch`)); n++) {
    if (n > 1000) throw new CliError(`Cannot allocate a new discard backup name for "${item.target.repoId}".`);
    stem = `${item.target.repoId}-${n}`;
  }
  const file = path.join(dir, `${stem}.patch`);
  const save = (target: string, content: Uint8Array) => writeContainedFile(containment, target, content, { mode: 0o600, exclusive: true });
  save(file, combined);
  save(path.join(dir, `${stem}.staged.patch`), staged);
  save(path.join(dir, `${stem}.unstaged.patch`), unstaged);
  return file;
}

/**
 * Byte-exact, `git apply`-compatible diff regardless of user diff configuration: context
 * (`diff.context`), prefixes (`diff.noprefix`, `diff.mnemonicPrefix`), path scope
 * (`diff.relative`), blank context lines (`diff.suppressBlankEmpty`), and rename/copy
 * detection (`diff.renames`) are all pinned so the documented restore commands apply.
 */
const RECOVERY_DIFF = [
  "-c", "core.quotepath=off", "-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false",
  "-c", "diff.relative=false", "-c", "diff.suppressBlankEmpty=false", "-c", "diff.renames=false",
  "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--binary", "--unified=3", "--no-renames",
  "--src-prefix=a/", "--dst-prefix=b/",
] as const;

function worktreeAddArgs(branch: string, item: PreparedTarget): string[] {
  if (item.action === "reuse-local") return ["worktree", "add", item.worktreePath!, branch];
  const start = item.action === "reuse-remote" ? `refs/remotes/origin/${branch}` : item.baseRef;
  return ["worktree", "add", "--no-track", "-b", branch, item.worktreePath!, start];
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
    // Ignored files are invisible to the status snapshot, so obstructions are rechecked.
    if (item.dirtyResolution !== "isolated-worktree") assertSwitchUnobstructed(plan.branch, item, runner);
  }
}

function switchStartRef(branch: string, item: PreparedTarget): string {
  if (item.action === "reuse-local") return `refs/heads/${branch}`;
  return item.action === "reuse-remote" ? `refs/remotes/origin/${branch}` : item.baseRef;
}

function assertSwitchUnobstructed(branch: string, item: PreparedTarget, runner: GitRunner): void {
  const start = switchStartRef(branch, item);
  const paths = switchObstructions(item, start, item.dirtyResolution === "discarded-before-switch", runner);
  if (paths.length) {
    const source = start.replace(/^refs\/heads\//, "").replace(/^refs\/remotes\//, "");
    throw new SwitchObstructedError(item.target.repoId, paths, branch, source);
  }
}

/**
 * Paths a switch to `start` would write over without Git protecting them: an untracked or
 * ignored file, symlink, or non-empty directory at (or a non-directory at an ancestor of) a
 * path the target tree tracks and the index does not. A tracked path is checked too, for a
 * file/directory replacement: a working-tree directory holding untracked or ignored content
 * where the index tracks a file, or an untracked file at an ancestor of a tracked path. Such
 * content is in no recovery patch and Git replaces it. A plain switch only rewrites paths that
 * differ between HEAD and the target; `--discard-changes` rewrites every target path.
 * Paths are handled as raw bytes (latin1 keys) so non-UTF-8 names are checked exactly.
 */
function switchObstructions(item: PreparedTarget, start: string, discard: boolean, runner: GitRunner): string[] {
  const list = (args: string[]): string[] => {
    const result = runner(item.canonicalPath, args, { raw: true });
    if (result.status !== 0) {
      throw new CliError(`Could not inspect paths tracked by ${start} in "${item.target.repoId}": ${gitFailure(result)}`);
    }
    // An injected runner without raw support still yields exact UTF-8 path names.
    const bytes = result.stdoutBytes ?? Buffer.from(result.stdout, "utf8");
    return Buffer.from(bytes).toString("latin1").split("\0").filter(Boolean);
  };
  const tree = (ref: string): Map<string, string> => {
    const entries = new Map<string, string>();
    for (const line of list(["ls-tree", "-r", "-z", "--full-tree", ref])) {
      const tab = line.indexOf("\t");
      const [mode, type, oid] = line.slice(0, tab).split(" ");
      if (type !== "commit") entries.set(line.slice(tab + 1), `${mode} ${oid}`);
    }
    return entries;
  };
  const targetTree = tree(start);
  const headTree = discard ? undefined : tree("HEAD");
  const index = new Set(list(["ls-files", "-z", "--full-name"]));
  const root = Buffer.from(`${item.canonicalPath}/`);
  const onDisk = (rel: string): fs.Stats | undefined => {
    try { return fs.lstatSync(Buffer.concat([root, Buffer.from(rel, "latin1")])); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" || (error as NodeJS.ErrnoException).code === "ENOTDIR") return undefined;
      throw error;
    }
  };
  const holdsUntracked = (rel: string): boolean => {
    const entries = fs.readdirSync(Buffer.concat([root, Buffer.from(rel, "latin1")]), { encoding: "buffer", withFileTypes: true });
    return entries.some((entry) => {
      const child = `${rel}/${entry.name.toString("latin1")}`;
      return entry.isDirectory() ? holdsUntracked(child) : !index.has(child);
    });
  };
  const found = new Set<string>();
  for (const [rel, entry] of targetTree) {
    if (headTree?.get(rel) === entry) continue;
    const tracked = index.has(rel);
    const segments = rel.split("/");
    for (let depth = 1; depth < segments.length; depth += 1) {
      const ancestor = segments.slice(0, depth).join("/");
      if (index.has(ancestor)) break;
      const stat = onDisk(ancestor);
      if (!stat) break;
      if (!stat.isDirectory()) { found.add(ancestor); break; }
    }
    const stat = onDisk(rel);
    if (!stat) continue;
    if (tracked ? stat.isDirectory() && holdsUntracked(rel) : !stat.isDirectory() || holdsUntracked(rel)) found.add(rel);
  }
  return [...found].sort().map((rel) => Buffer.from(rel, "latin1").toString("utf8"));
}

interface IndexBackup {
  /** The repository's own index file (inside the per-worktree Git directory for linked worktrees). */
  file: string;
  copy: string;
  atime: Date;
  mtime: Date;
  /**
   * With a split index, the saved index refers to a shared index file that Git may delete once nothing references it
   * (immediately with `splitIndex.sharedIndexExpire=now`). Its copy is put back, if missing, before the index.
   */
  shared?: { file: string; copy: string };
}

interface ChangedTarget {
  item: PreparedTarget;
  kind: "switched" | "worktree";
  /** The revision of the task branch this attempt created; rollback deletes it only while it still points there. */
  createdAt?: string;
  index?: IndexBackup;
  /** Staging entries right after this attempt's last index write; rollback refuses if another process changed them. */
  staging?: string;
}

/** Index entries with their content, stage and assume-unchanged/skip-worktree tags; not timestamps, so a refresh does not count. */
function stagingSnapshot(item: PreparedTarget, runner: GitRunner): string | undefined {
  const listed = runner(item.target.path, ["ls-files", "--stage", "-v", "-z"]);
  return listed.status === 0 ? listed.stdout : undefined;
}

/** Where the task branch points right after this attempt created it; undefined when the branch was reused. */
function createdRevision(item: PreparedTarget, branch: string, runner: GitRunner): string | undefined {
  if (item.action === "reuse-local") return undefined;
  const probe = runner(item.target.path, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`]);
  return probe.status === 0 && probe.stdout.trim() ? probe.stdout.trim() : undefined;
}

function backupIndex(item: PreparedTarget, runner: GitRunner): IndexBackup | undefined {
  const probe = runner(item.canonicalPath, ["rev-parse", "--git-path", "index"]);
  const relative = probe.stdout.replace(/\r?\n$/, "");
  if (probe.status !== 0 || !relative) throw new CliError(`Could not locate the Git index for "${item.target.repoId}": ${gitFailure(probe)}`);
  const file = path.resolve(item.canonicalPath, relative);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat) return undefined;
  const copy = `${file}.poimen-backup-${process.pid}-${Date.now()}`;
  const sharedProbe = runner(item.canonicalPath, ["rev-parse", "--shared-index-path"]);
  const sharedRelative = sharedProbe.status === 0 ? sharedProbe.stdout.replace(/\r?\n$/, "") : "";
  const sharedFile = sharedRelative ? path.resolve(item.canonicalPath, sharedRelative) : undefined;
  const shared = sharedFile ? { file: sharedFile, copy: `${copy}.shared` } : undefined;
  try {
    fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL);
    if (shared) fs.copyFileSync(shared.file, shared.copy, fs.constants.COPYFILE_EXCL);
  } catch (error) {
    fs.rmSync(copy, { force: true });
    throw new CliError(`Could not back up the Git index for "${item.target.repoId}" before switching: ${gitFailure({ status: 1, stdout: "", stderr: message(error) })}`);
  }
  return { file, copy, atime: stat.atime, mtime: stat.mtime, ...(shared ? { shared } : {}) };
}

/** Replaces the index under Git's own lock file, so a concurrent Git command is never overwritten. */
function restoreIndex(backup: IndexBackup): void {
  // A shared index is named by its content hash, so an existing file with that name is the same file: never overwrite it.
  if (backup.shared && !fs.existsSync(backup.shared.file)) {
    try { fs.copyFileSync(backup.shared.copy, backup.shared.file, fs.constants.COPYFILE_EXCL); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  }
  const lock = `${backup.file}.lock`;
  fs.copyFileSync(backup.copy, lock, fs.constants.COPYFILE_EXCL);
  try {
    // Keep the original timestamp: Git compares it with file times to detect same-second edits.
    fs.utimesSync(lock, backup.atime, backup.mtime);
    fs.renameSync(lock, backup.file);
  } catch (error) {
    fs.rmSync(lock, { force: true });
    throw error;
  }
}

function removeIndexBackup(backup: IndexBackup | undefined): void {
  // A leftover copy inside the Git directory is harmless; never fail a finished operation over it.
  if (backup) try { fs.rmSync(backup.copy, { force: true }); if (backup.shared) fs.rmSync(backup.shared.copy, { force: true }); } catch { /* keep it */ }
}

function indexRecovery(backup: IndexBackup | undefined): string {
  if (!backup) return "";
  const shared = backup.shared ? `; it uses a split index, so if "${backup.shared.file}" is missing, copy "${backup.shared.copy}" there first` : "";
  return `; your original staging state is saved in "${backup.copy}" (after returning to your branch, copy it over "${backup.file}"${shared}, then check git status)`;
}

function rollback(
  changed: ChangedTarget[],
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
    } else if (change.staging !== undefined && stagingSnapshot(item, runner) !== change.staging) {
      // Another Git command changed the index after this attempt's last write (for example a concurrent `git add`).
      // Switching back and restoring the saved index would discard that staging, so this repository is left as it is.
      errors.push(`${item.target.repoId}: the Git index changed after the switch to "${branch}" (another Git command staged or changed entries), so nothing was rolled back here to keep that staging; you are on "${branch}", review git status and switch back to ${item.originalBranch ? `"${item.originalBranch}"` : `revision ${item.originalRevision}`} yourself${indexRecovery(change.index)}`);
      restored = false;
    } else {
      const restoreArgs = restoreSwitchArgs(item);
      const restore = runner(item.target.path, restoreArgs);
      if (restore.status !== 0) {
        errors.push(`${item.target.repoId}: restore failed: ${gitFailure(restore)}${indexRecovery(change.index)}`);
        restored = false;
      } else {
        try {
          if (change.index) restoreIndex(change.index);
        } catch (error) {
          errors.push(`${item.target.repoId}: original staging state could not be restored (${message(error)}); changes are preserved but may be staged${indexRecovery(change.index)}`);
          restored = false;
        }
        if (restored) {
          const status = runner(item.target.path, ["status", "--porcelain=v1", "--untracked-files=normal"]);
          if (status.status !== 0 || status.stdout !== item.statusSnapshot) {
            errors.push(`${item.target.repoId}: restored worktree or staging state does not match the preflight snapshot (compare with git status)${indexRecovery(change.index)}`);
            restored = false;
          } else removeIndexBackup(change.index);
        }
      }
    }
    if (restored && item.action !== "reuse-local") {
      const error = removeCreatedBranch(item, branch, change.createdAt, runner);
      if (error) errors.push(`${item.target.repoId}: ${error}`);
    }
  }
  return errors;
}

/**
 * Deletes the task branch this attempt created, but only while it still points at the commit it was created at: then it
 * holds no new commits and nothing is lost. `git branch -d` is not used because it refuses a branch that is not merged
 * into the starting branch, which is normal when the starting branch diverged from base. Returns a message if kept.
 */
function removeCreatedBranch(item: PreparedTarget, branch: string, createdAt: string | undefined, runner: GitRunner): string | undefined {
  const ref = `refs/heads/${branch}`;
  const current = runner(item.target.path, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  if (current.status !== 0) return undefined;
  if (!createdAt || current.stdout.trim() !== createdAt) {
    return `task branch "${branch}" was kept because it has commits made after it was created (or its start could not be confirmed); check it, then delete it with git branch -D ${branch} if it is not needed`;
  }
  const remove = runner(item.target.path, ["update-ref", "-d", ref, createdAt]);
  return remove.status === 0 ? undefined : `task branch "${branch}" could not be deleted (${gitFailure(remove)}); it holds no new commits, so git branch -D ${branch} is safe`;
}

function restoreSwitchArgs(item: PreparedTarget): string[] {
  return item.originalBranch
    ? ["switch", "--no-recurse-submodules", PROTECT_IGNORED, item.originalBranch]
    : ["switch", "--no-recurse-submodules", PROTECT_IGNORED, "--detach", item.originalRevision];
}

function ensureCarryFailureDidNotMutate(item: PreparedTarget, branch: string, index: IndexBackup | undefined, runner: GitRunner): void {
  const current = runner(item.target.path, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const currentBranch = current.status === 0 ? current.stdout.trim() : null;
  if (currentBranch !== item.originalBranch) {
    const restoreArgs = restoreSwitchArgs(item);
    const restore = runner(item.target.path, restoreArgs);
    if (restore.status !== 0) throw new CliError(`Carry failed for "${item.target.repoId}" and the original branch could not be restored${indexRecovery(index)}.`);
    try {
      if (index) restoreIndex(index);
    } catch (error) {
      throw new CliError(`Carry failed for "${item.target.repoId}" and the original staging state could not be restored (${message(error)}); your changes are preserved but may be staged, and task branch "${branch}" may remain${indexRecovery(index)}.`);
    }
  }
  const status = runner(item.target.path, ["status", "--porcelain=v1", "--untracked-files=normal"]);
  if (status.status !== 0 || status.stdout !== item.statusSnapshot) {
    throw new CliError(`Carry failed for "${item.target.repoId}" and the working state no longer matches the preflight snapshot${indexRecovery(index)}.`);
  }
  if (item.action === "create") {
    // A branch this attempt created starts at the base revision; anything else is left alone and reported.
    const kept = removeCreatedBranch(item, branch, item.baseRevision, runner);
    if (kept) throw new CliError(`Carry failed for "${item.target.repoId}" and the attempt-created branch could not be removed safely: ${kept}.`);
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

const SANDBOX_HINT = " Your AI agent's sandbox may be blocking writes to .git: approve the git command when your agent asks, or allow writes to .git, then run this phase again.";

/** The git error text, plus a sandbox hint when the failure looks like a blocked write to .git. */
export function gitFailure(result: GitResult): string {
  const text = (result.stderr || result.stdout || "unknown error").trim();
  const blocked = /Operation not permitted/i.test(text) || (/index\.lock/.test(text) && /EPERM|Permission denied/i.test(text));
  return blocked ? `${text}${SANDBOX_HINT}` : text;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
