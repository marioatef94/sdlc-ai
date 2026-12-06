import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import {
  applyBranchProvisioningPlan,
  branchResultsForManifest,
  branchResultsForRuntime,
  formatDirtyWorktreePrompt,
  planTaskBranchProvisioning,
  type BranchTarget,
  type DirtyRepositoryChoice,
} from "../lifecycle/branch-provisioning.js";
import { detectDefaultBaseBranch } from "../config/default-branch.js";
import { CliError, type Deps } from "../types/index.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export interface TaskBranchOptions {
  task: string;
  branch: string;
  repo: string[];
  base: string[];
  resolve: string[];
  confirmDiscard: string[];
  dryRun: boolean;
  json: boolean;
}

const CHOICES: readonly DirtyRepositoryChoice[] = ["carry", "stage-and-carry", "discard-and-switch", "isolated-worktree", "manual-clean"];

function parsePairs(values: readonly string[], label: string): Array<[string, string]> {
  return values.map((value) => {
    const at = value.indexOf("=");
    if (at < 1 || at === value.length - 1) throw new CliError(`Invalid ${label} value (expected <repo-id>=<value>): ${value}`);
    return [value.slice(0, at), value.slice(at + 1)];
  });
}

/**
 * `poimen task branch` — the deterministic local task-branch transaction used by Requirements.
 * It plans every repository first, reports each dirty repository as WAITING_FOR_HUMAN until a
 * choice is supplied, and only then switches or creates branches. It never commits, stashes,
 * pushes, fetches or touches untracked files; "discard-and-switch" additionally requires
 * `--confirm-discard <repo-id>` and saves a patch of the discarded tracked changes first.
 * Exit codes: 0 applied (or dry-run ready), 2 waiting for a human choice, 1 error.
 */
export function runTaskBranchCommand(cwd: string, opts: TaskBranchOptions, deps: Pick<Deps, "out">): number {
  const root = path.resolve(cwd);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(opts.task)) throw new CliError("Invalid task ID.");
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("poimen task branch requires a configured Poimen repository.");
  const { ns } = discovery;
  const project = readBoundedYaml(path.join(root, projectPath(ns, "project.yaml"))) as any;
  const local = fs.existsSync(path.join(root, localPath(ns, "config.yaml")))
    ? readBoundedYaml(path.join(root, localPath(ns, "config.yaml"))) as any
    : {};

  const bases = new Map(parsePairs(opts.base, "--base"));
  const explicit = parsePairs(opts.repo, "--repo-path");
  const registry: any[] = project.workspace?.repos ?? [];
  const projectBase: string = project.source_control?.default_base_branch ?? detectDefaultBaseBranch(root);
  const targets: BranchTarget[] = explicit.length
    ? explicit.map(([repoId, repoPath]) => ({
        repoId, path: path.resolve(root, repoPath),
        baseBranch: bases.get(repoId) ?? registry.find((entry) => entry.id === repoId)?.base_branch ?? projectBase,
      }))
    : [{ repoId: project.repo?.id ?? path.basename(root), path: root, baseBranch: bases.get(project.repo?.id ?? "") ?? projectBase }];
  for (const [repoId] of bases) if (!targets.some((target) => target.repoId === repoId)) throw new CliError(`--base names unknown repo "${repoId}". Known repo IDs: ${targets.map((target) => target.repoId).join(", ")}.`);

  const resolutions: Record<string, DirtyRepositoryChoice> = {};
  for (const [repoId, choice] of parsePairs(opts.resolve, "--resolve")) {
    if (!(CHOICES as readonly string[]).includes(choice)) throw new CliError(`Unknown --resolve choice "${choice}". Use ${CHOICES.join(", ")}.`);
    if (!targets.some((target) => target.repoId === repoId)) throw new CliError(`--resolve names unknown repo "${repoId}". Known repo IDs: ${targets.map((target) => target.repoId).join(", ")}.`);
    resolutions[repoId] = choice as DirtyRepositoryChoice;
  }

  const plan = planTaskBranchProvisioning(opts.branch, targets, {
    taskId: opts.task,
    worktreeRoot: path.resolve(root, localPath(ns, "worktrees")),
    runtimeWorktreeRoot: localPath(ns, "worktrees"),
    resolutions,
    discardConfirmed: opts.confirmDiscard,
    discardBackupDir: path.resolve(root, localPath(ns, `discarded/${opts.task}`)),
    discardBackupRoot: root,
  });

  if (plan.status === "waiting-for-human") {
    if (opts.json) deps.out(JSON.stringify({ status: "WAITING_FOR_HUMAN", reason: plan.waiting_reason, branch: plan.branch, prompts: plan.prompts }, null, 2));
    else {
      deps.out(`WAITING_FOR_HUMAN (${plan.waiting_reason}). No Git or task-artifact changes were made.`);
      for (const prompt of plan.prompts) { deps.out(""); deps.out(formatDirtyWorktreePrompt(prompt)); }
      deps.out("");
      deps.out(`Rerun with --resolve <repo-id>=<${CHOICES.join("|")}> for each dirty repo.`);
    }
    return 2;
  }
  if (opts.dryRun) {
    deps.out(opts.json ? JSON.stringify({ status: "READY", branch: plan.branch, dry_run: true }) : `Dry run: ${targets.length} repo(s) ready for branch ${plan.branch}; no changes were made.`);
    return 0;
  }
  const results = applyBranchProvisioningPlan(plan);
  const report = { status: "APPLIED", branch: plan.branch, repositories: branchResultsForManifest(results), runtime_worktrees: branchResultsForRuntime(results) };
  deps.out(opts.json ? JSON.stringify(report, null, 2) : `Task branch ${plan.branch} ready in ${results.length} repo(s): ${results.map((r) => `${r.repo_id} (${r.outcome}, ${r.dirty_resolution})`).join(", ")}.`);
  return 0;
}
