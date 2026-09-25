import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "../test-api.js";
import {
  applyBranchProvisioningPlan,
  branchResultsForManifest,
  branchResultsForRuntime,
  CarryChangesError,
  deriveRequirementsBranchName,
  DirtyWorktreeResolutionRequired,
  formatDirtyWorktreePrompt,
  planTaskBranchProvisioning,
  provisionTaskBranches,
  recordBranchProvisioning,
  taskManifestAllowsBranchReuse,
  type GitRunner,
} from "../../src/lifecycle/branch-provisioning.js";
import { resolveRepositoryRoutes } from "../../src/context/repository-router.js";

const roots: string[] = [];
afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(" ")} failed`);
  return result.stdout.trim();
}

function optionalGit(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
  return result.status === 0 ? result.stdout.trim() : "";
}

function repo(name: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `poimen branch ${name} `));
  roots.push(root);
  git(root, "init", "-q", "-b", "master");
  git(root, "config", "user.email", "poimen@example.invalid");
  git(root, "config", "user.name", "Poimen Test");
  fs.writeFileSync(path.join(root, ".gitignore"), ".poimen-local/\n");
  fs.writeFileSync(path.join(root, "README.md"), `${name}\n`);
  fs.writeFileSync(path.join(root, "tracked.txt"), "base\n");
  git(root, "add", ".gitignore", "README.md", "tracked.txt");
  git(root, "commit", "-q", "-m", "initial");
  return root;
}

function options(root: string, resolutions: Record<string, "carry" | "stage-and-carry" | "discard" | "manual-clean"> = {}) {
  return {
    taskId: "TASK-42",
    worktreeRoot: path.join(root, ".poimen-local", "worktrees"),
    runtimeWorktreeRoot: ".poimen-local/worktrees",
    resolutions,
  } as const;
}

function state(root: string) {
  const status = git(root, "status", "--porcelain=v1", "--untracked-files=normal");
  const untracked = status.split(/\r?\n/).filter((line) => line.startsWith("?? ")).map((line) => line.slice(3));
  return {
    branch: git(root, "branch", "--show-current"),
    head: git(root, "rev-parse", "HEAD"),
    status,
    staged: git(root, "diff", "--cached", "--binary"),
    unstaged: git(root, "diff", "--binary"),
    untracked: Object.fromEntries(untracked.map((file) => [file, fs.readFileSync(path.join(root, file), "utf8")])),
  };
}

describe("requirements task branch naming", () => {
  it("preserves Jira IDs and derives short namespace title branches", () => {
    expect(deriveRequirementsBranchName({ namespace: "poimen", title: "ignored", externalId: "TASK-739" }))
      .toBe("TASK-739");
    expect(deriveRequirementsBranchName({ namespace: "poimen", title: "Fix search box icons everywhere" }))
      .toBe("poimen-fix-search-box-icons");
  });

  it("permits branch reuse only for a matching persisted task, source, and repo", () => {
    const manifest = {
      task: { id: "TASK-739" }, source: { external_id: "TASK-739" },
      source_control: { branch: "TASK-739", repositories: [{ repo_id: "api", branch: "TASK-739" }] },
    };
    expect(taskManifestAllowsBranchReuse(manifest, {
      taskId: "TASK-739", externalId: "TASK-739", branch: "TASK-739", repoId: "api",
    })).toBe(true);
    expect(taskManifestAllowsBranchReuse(manifest, {
      taskId: "TASK-739", externalId: "TASK-739", branch: "TASK-739", repoId: "web",
    })).toBe(false);
  });

  it("caps names and allocates a numeric fallback for non-ASCII-only titles", () => {
    expect(deriveRequirementsBranchName({ namespace: "poimen", title: "a".repeat(100) }).length).toBeLessThanOrEqual(48);
    expect(deriveRequirementsBranchName({ namespace: "poimen", title: "بحث", existingNames: ["poimen-01"] }))
      .toBe("poimen-02");
  });
});

describe("dirty-worktree planning", () => {
  it("keeps clean-repository provisioning behavior", () => {
    const api = repo("clean api");
    const web = repo("clean web");
    const result = provisionTaskBranches("TASK-739", [
      { repoId: "api-service", path: api },
      { repoId: "web-app", path: web },
    ]);
    expect(result.map((entry) => [entry.outcome, entry.dirty_resolution])).toEqual([
      ["created", "none"], ["created", "none"],
    ]);
    expect(git(api, "branch", "--show-current")).toBe("TASK-739");
    expect(git(web, "branch", "--show-current")).toBe("TASK-739");
  });

  it("returns human-waiting prompts for every dirty repository with no default selection", () => {
    const first = repo("dirty first");
    const second = repo("dirty second");
    fs.writeFileSync(path.join(first, "tracked.txt"), "modified\n");
    fs.writeFileSync(path.join(second, "new.txt"), "untracked\n");
    const before = [state(first), state(second)];
    const plan = planTaskBranchProvisioning("TASK-42", [
      { repoId: "first", path: first }, { repoId: "second", path: second },
    ], options(first));
    expect(plan.status).toBe("waiting-for-human");
    expect(plan.waiting_reason).toBe("dirty-resolution-required");
    expect(plan.prompts.map((prompt) => prompt.selected)).toEqual([null, null]);
    expect(plan.prompts.map((prompt) => prompt.changes)).toEqual([
      { staged: 0, modified: 1, untracked: 0 },
      { staged: 0, modified: 0, untracked: 1 },
    ]);
    expect(formatDirtyWorktreePrompt(plan.prompts[0]!)).toContain("No option is selected or recommended automatically.");
    expect(formatDirtyWorktreePrompt(plan.prompts[0]!)).toContain("2. Stage current changes and move to the new branch");
    expect(() => applyBranchProvisioningPlan(plan)).toThrow(DirtyWorktreeResolutionRequired);
    expect([state(first), state(second)]).toEqual(before);
    expect(git(first, "branch", "--list", "TASK-42")).toBe("");
  });

  it("manual-clean waits with zero writes and a retry reruns the complete preflight", () => {
    const root = repo("manual clean");
    fs.writeFileSync(path.join(root, "new.txt"), "wait\n");
    const before = state(root);
    const waiting = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], options(root, { app: "manual-clean" }));
    expect(waiting).toMatchObject({ status: "waiting-for-human", waiting_reason: "manual-clean" });
    expect(() => applyBranchProvisioningPlan(waiting)).toThrow(DirtyWorktreeResolutionRequired);
    expect(state(root)).toEqual(before);
    fs.unlinkSync(path.join(root, "new.txt"));
    const retried = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], options(root));
    expect(retried.status).toBe("ready");
    expect(retried.prompts).toEqual([]);
  });

  it("rejects carry during an unresolved Git state while retaining the safe alternatives", () => {
    const root = repo("unsafe carry");
    fs.writeFileSync(path.join(root, "tracked.txt"), "ours\n");
    git(root, "add", "tracked.txt");
    git(root, "commit", "-q", "-m", "ours");
    git(root, "switch", "-q", "-c", "other", "HEAD~1");
    fs.writeFileSync(path.join(root, "tracked.txt"), "theirs\n");
    git(root, "commit", "-q", "-am", "theirs");
    spawnSync("git", ["-C", root, "merge", "master"], { encoding: "utf8", shell: false });
    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], options(root, { app: "carry" }));
    expect(plan).toMatchObject({ status: "waiting-for-human", waiting_reason: "carry-unavailable" });
    expect(plan.prompts[0]).toMatchObject({ carry_allowed: false, selected: "carry" });
    expect(plan.prompts[0]?.carry_disabled_reason).toMatch(/unresolved merge conflicts/);
  });
});

describe("carry resolution", () => {
  it("preserves combined staged, unstaged, and untracked state", () => {
    const root = repo("carry combined");
    fs.writeFileSync(path.join(root, "README.md"), "staged\n");
    git(root, "add", "README.md");
    fs.writeFileSync(path.join(root, "tracked.txt"), "unstaged\n");
    fs.writeFileSync(path.join(root, "untracked.txt"), "untracked\n");
    const before = state(root);
    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], options(root, { app: "carry" }));
    expect(plan.status).toBe("ready");
    const result = applyBranchProvisioningPlan(plan);
    const after = state(root);
    expect(after.branch).toBe("TASK-42");
    expect(after.head).toBe(before.head);
    expect({ ...after, branch: before.branch }).toEqual(before);
    expect(result[0]?.dirty_resolution).toBe("carried-to-task-branch");
  });

  it.each([
    ["staged", (root: string) => { fs.writeFileSync(path.join(root, "tracked.txt"), "staged\n"); git(root, "add", "tracked.txt"); }],
    ["unstaged", (root: string) => fs.writeFileSync(path.join(root, "tracked.txt"), "unstaged\n")],
    ["untracked", (root: string) => fs.writeFileSync(path.join(root, "untracked.txt"), "untracked\n")],
  ])("preserves %s changes independently", (_kind, arrange) => {
    const root = repo(`carry ${_kind}`);
    arrange(root);
    const before = state(root);
    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], options(root, { app: "carry" }));
    applyBranchProvisioningPlan(plan);
    const after = state(root);
    expect({ ...after, branch: before.branch }).toEqual(before);
  });

  it("reports a conflicting carry without changing the original branch or working state", () => {
    const root = repo("carry conflict");
    git(root, "switch", "-q", "-c", "current");
    fs.writeFileSync(path.join(root, "tracked.txt"), "committed on current\n");
    git(root, "commit", "-q", "-am", "current change");
    fs.writeFileSync(path.join(root, "tracked.txt"), "uncommitted current\n");
    const before = state(root);
    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], options(root, { app: "carry" }));
    let caught: unknown;
    try { applyBranchProvisioningPlan(plan); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(CarryChangesError);
    expect((caught as CarryChangesError).alternatives).toEqual(["stage-and-carry", "discard", "manual-clean"]);
    expect(state(root)).toEqual(before);
    expect(git(root, "branch", "--list", "TASK-42")).toBe("");
  });
});

describe("stage, discard, and multi-repository decisions", () => {
  it("stages tracked and untracked changes only after switching, without committing", () => {
    const root = repo("stage changes");
    fs.writeFileSync(path.join(root, "README.md"), "staged\n");
    git(root, "add", "README.md");
    fs.writeFileSync(path.join(root, "tracked.txt"), "modified\n");
    fs.writeFileSync(path.join(root, "new.txt"), "untracked\n");
    const head = git(root, "rev-parse", "HEAD");
    const result = applyBranchProvisioningPlan(planTaskBranchProvisioning("TASK-42", [
      { repoId: "app", path: root },
    ], options(root, { app: "stage-and-carry" })));
    expect(result[0]?.dirty_resolution).toBe("staged-and-carried");
    expect(git(root, "branch", "--show-current")).toBe("TASK-42");
    expect(git(root, "rev-parse", "HEAD")).toBe(head);
    expect(git(root, "diff")).toBe("");
    expect(git(root, "diff", "--cached", "--name-only").split(/\r?\n/).sort()).toEqual(["README.md", "new.txt", "tracked.txt"]);
  });

  it("discards staged, unstaged, and untracked changes after explicit selection", () => {
    const root = repo("discard changes");
    fs.writeFileSync(path.join(root, "README.md"), "staged\n");
    git(root, "add", "README.md");
    fs.writeFileSync(path.join(root, "tracked.txt"), "modified\n");
    fs.writeFileSync(path.join(root, "new.txt"), "untracked\n");
    const head = git(root, "rev-parse", "HEAD");
    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], options(root, { app: "discard" }));
    expect(formatDirtyWorktreePrompt(plan.prompts[0]!)).toContain("WARNING: This is irreversible");
    const result = applyBranchProvisioningPlan(plan);
    expect(result[0]?.dirty_resolution).toBe("discarded-before-switch");
    expect(git(root, "branch", "--show-current")).toBe("TASK-42");
    expect(git(root, "rev-parse", "HEAD")).toBe(head);
    expect(git(root, "status", "--porcelain=v1")).toBe("");
    expect(fs.existsSync(path.join(root, "new.txt"))).toBe(false);
  });

  it("gathers every decision before mutation, including manual cleanup", () => {
    const first = repo("multi first");
    const second = repo("multi second");
    fs.writeFileSync(path.join(first, "tracked.txt"), "carry\n");
    fs.writeFileSync(path.join(second, "new.txt"), "stage\n");
    const before = [state(first), state(second)];
    const targets = [{ repoId: "first", path: first }, { repoId: "second", path: second }];
    const waiting = planTaskBranchProvisioning("TASK-42", targets, options(first, { first: "carry", second: "manual-clean" }));
    expect(waiting.waiting_reason).toBe("manual-clean");
    expect(() => applyBranchProvisioningPlan(waiting)).toThrow(DirtyWorktreeResolutionRequired);
    expect([state(first), state(second)]).toEqual(before);
    const ready = planTaskBranchProvisioning("TASK-42", targets, options(first, { first: "carry", second: "stage-and-carry" }));
    expect(applyBranchProvisioningPlan(ready).map((item) => item.dirty_resolution)).toEqual(["carried-to-task-branch", "staged-and-carried"]);
    expect(git(second, "diff", "--cached", "--name-only")).toBe("new.txt");
  });

  it("reports discarded data honestly when a later switch fails", () => {
    const root = repo("discard failure");
    fs.writeFileSync(path.join(root, "new.txt"), "lost by explicit discard\n");
    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], options(root, { app: "discard" }));
    const runner: GitRunner = (cwd, args) => {
      if (args[0] === "switch") return { status: 1, stdout: "", stderr: "injected switch failure" };
      const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
      return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    };
    expect(() => applyBranchProvisioningPlan(plan, runner)).toThrow(/Those effects were not restored.*app: branch=master, status=0 staged, 0 modified, 0 untracked/);
    expect(fs.existsSync(path.join(root, "new.txt"))).toBe(false);
    expect(git(root, "branch", "--show-current")).toBe("master");
  });

  it("retains legacy runtime routing without allowing new isolated worktrees", () => {
    const root = repo("legacy routing");
    fs.writeFileSync(path.join(root, "new.txt"), "dirty\n");
    expect(() => planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }],
      options(root, { app: "isolated-worktree" as any }))).toThrow(/Unknown dirty resolution/);
    expect(branchResultsForRuntime([{ repo_id: "app", branch: "TASK-42", base_branch: "master", base_revision: "abc", outcome: "created", dirty_resolution: "isolated-worktree", worktree_path: ".poimen-local/worktrees/TASK-42/app" }])).toHaveLength(1);
  });
});
