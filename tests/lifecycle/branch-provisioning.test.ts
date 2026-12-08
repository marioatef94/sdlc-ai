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
  SwitchObstructedError,
  taskManifestAllowsBranchReuse,
  type DirtyRepositoryChoice,
  assertValidGitBranchName,
  type GitRunner,
  gitFailure,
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
  // Recovery assertions are byte-exact and must not inherit a Windows runner's
  // global checkout conversion policy.
  git(root, "config", "core.autocrlf", "false");
  git(root, "config", "core.eol", "lf");
  fs.writeFileSync(path.join(root, ".gitignore"), ".poimen-local/\n");
  fs.writeFileSync(path.join(root, "README.md"), `${name}\n`);
  fs.writeFileSync(path.join(root, "tracked.txt"), "base\n");
  git(root, "add", ".gitignore", "README.md", "tracked.txt");
  git(root, "commit", "-q", "-m", "initial");
  return root;
}

function options(root: string, resolutions: Record<string, "carry" | "isolated-worktree" | "manual-clean"> = {}) {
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

describe("task branch name validation", () => {
  it("reports a real git check-ref-format exit 128 as an invalid name, not an execution failure", () => {
    expect(() => assertValidGitBranchName("bad name")).toThrow(/Invalid task branch name "bad name"/);
  });

  it("distinguishes an invalid name from a git execution failure", () => {
    expect(() => assertValidGitBranchName("bad name", () => ({ status: 1, stdout: "", stderr: "" })))
      .toThrow(/Invalid task branch name "bad name"/);
    expect(() => assertValidGitBranchName("task/ok", () => ({ status: null, stdout: "", stderr: "" })))
      .toThrow(/Git could not be executed/);
    expect(() => assertValidGitBranchName("task/ok", () => ({ status: null, stdout: "", stderr: "spawn git ENOENT" })))
      .toThrow(/Git could not be executed.*ENOENT/);
    expect(() => assertValidGitBranchName("bad name", () => ({ status: 128, stdout: "", stderr: "fatal: bad" })))
      .toThrow(/Invalid task branch name "bad name"/);
    expect(() => assertValidGitBranchName("task/ok", () => ({ status: 0, stdout: "", stderr: "" }))).not.toThrow();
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
    expect(formatDirtyWorktreePrompt(plan.prompts[0]!)).toContain("No Git changes will be made until you select an option.");
    expect(formatDirtyWorktreePrompt(plan.prompts[0]!)).toContain("4. Use an isolated Git worktree (optional)");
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
    expect((caught as CarryChangesError).alternatives).toEqual(["isolated-worktree", "manual-clean"]);
    expect(state(root)).toEqual(before);
    expect(git(root, "branch", "--list", "TASK-42")).toBe("");
  });
});

describe("isolated-worktree resolution", () => {
  it("leaves the original state unchanged and starts the isolated branch at the configured base revision", () => {
    const root = repo("isolated path with spaces");
    git(root, "branch", "develop");
    const baseRevision = git(root, "rev-parse", "develop");
    fs.writeFileSync(path.join(root, "tracked.txt"), "dirty\n");
    git(root, "add", "tracked.txt");
    fs.writeFileSync(path.join(root, "untracked.txt"), "untracked\n");
    const before = state(root);
    const plan = planTaskBranchProvisioning("TASK-42", [
      { repoId: "web-app", path: root, baseBranch: "develop" },
    ], options(root, { "web-app": "isolated-worktree" }));
    const result = applyBranchProvisioningPlan(plan);
    const linked = path.join(root, ".poimen-local", "worktrees", "TASK-42", "web-app");
    expect(state(root)).toEqual(before);
    expect(git(linked, "branch", "--show-current")).toBe("TASK-42");
    expect(git(linked, "rev-parse", "HEAD")).toBe(baseRevision);
    expect(result[0]).toMatchObject({
      dirty_resolution: "isolated-worktree",
      worktree_path: ".poimen-local/worktrees/TASK-42/web-app",
    });
    expect(branchResultsForRuntime(result)).toEqual([
      { repo_id: "web-app", branch: "TASK-42", path: ".poimen-local/worktrees/TASK-42/web-app" },
    ]);
    expect(branchResultsForManifest(result)[0]).not.toHaveProperty("worktree_path");
    const persisted = recordBranchProvisioning({ task: { id: "TASK-42" } }, { schema_version: 1, task_id: "TASK-42", phase_executions: [] }, result);
    expect(JSON.stringify(persisted.manifest)).not.toContain(".poimen-local/worktrees");
    expect(persisted.manifest.source_control.repositories[0].dirty_resolution).toBe("isolated-worktree");
    expect(persisted.runtime.worktrees).toEqual(branchResultsForRuntime(result));
    const freshSessionRoute = resolveRepositoryRoutes({
      controlRoot: root,
      namespace: "poimen",
      project: { repo: { id: "control" }, workspace: { repos: [{ id: "web-app", knowledge: { placement_policy: "target-repo" } }] } },
      local: { repo_connections: { "web-app": { path: root } } },
      taskRuntime: { worktrees: branchResultsForRuntime(result) },
      repositories: { primary: "web-app" },
    });
    expect(freshSessionRoute.routes[0]?.root).toBe(fs.realpathSync.native(linked));
    const standaloneRoute = resolveRepositoryRoutes({
      controlRoot: root,
      namespace: "poimen",
      project: { repo: { id: "web-app" } },
      local: {},
      taskRuntime: { worktrees: branchResultsForRuntime(result) },
      repositories: { primary: "web-app" },
    });
    expect(standaloneRoute.routes[0]?.root).toBe(fs.realpathSync.native(linked));
  });

  it("collects different per-repository resolutions before a mixed transaction mutates anything", () => {
    const control = repo("mixed control");
    const carry = repo("mixed carry");
    const isolated = repo("mixed isolated");
    fs.writeFileSync(path.join(carry, "tracked.txt"), "carry\n");
    fs.writeFileSync(path.join(isolated, "tracked.txt"), "isolate\n");
    const beforeIsolated = state(isolated);
    const incomplete = planTaskBranchProvisioning("TASK-42", [
      { repoId: "control", path: control }, { repoId: "carry", path: carry }, { repoId: "isolated", path: isolated },
    ], options(control, { carry: "carry" }));
    expect(incomplete.status).toBe("waiting-for-human");
    expect(git(control, "branch", "--list", "TASK-42")).toBe("");
    const complete = planTaskBranchProvisioning("TASK-42", [
      { repoId: "control", path: control }, { repoId: "carry", path: carry }, { repoId: "isolated", path: isolated },
    ], options(control, { carry: "carry", isolated: "isolated-worktree" }));
    const result = applyBranchProvisioningPlan(complete);
    expect(result.map((entry) => entry.dirty_resolution)).toEqual(["none", "carried-to-task-branch", "isolated-worktree"]);
    expect(state(isolated)).toEqual(beforeIsolated);
  });

  it("rolls back only resources created by the failed attempt and uses no prohibited Git operations", () => {
    const first = repo("rollback isolated");
    const second = repo("rollback failure");
    fs.writeFileSync(path.join(first, "tracked.txt"), "dirty\n");
    const plan = planTaskBranchProvisioning("TASK-42", [
      { repoId: "first", path: first }, { repoId: "second", path: second },
    ], options(first, { first: "isolated-worktree" }));
    const commands: string[][] = [];
    const runner: GitRunner = (cwd, args) => {
      commands.push([...args]);
      if (cwd === second && args[0] === "switch") return { status: 1, stdout: "", stderr: "injected failure" };
      const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
      return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    };
    expect(() => applyBranchProvisioningPlan(plan, runner)).toThrow(/injected failure/);
    expect(fs.existsSync(path.join(first, ".poimen-local", "worktrees", "TASK-42", "first"))).toBe(false);
    expect(git(first, "branch", "--list", "TASK-42")).toBe("");
    const prohibited = new Set(["fetch", "pull", "push", "commit", "stash", "reset", "clean", "merge"]);
    expect(commands.some((args) => prohibited.has(args[0]!) || args.includes("--force") || args.includes("-D") || args.includes("--track"))).toBe(false);
  });

  it("never removes a pre-existing authorized branch after a later failure", () => {
    const first = repo("preexisting branch");
    const second = repo("later failure");
    git(first, "branch", "TASK-42");
    git(first, "config", "submodule.recurse", "true");
    const commands: Array<{ cwd: string; args: string[] }> = [];
    const runner: GitRunner = (cwd, args) => {
      commands.push({ cwd, args: [...args] });
      if (cwd === second && args[0] === "switch") return { status: 1, stdout: "", stderr: "injected failure" };
      const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
      return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    };
    const plan = planTaskBranchProvisioning("TASK-42", [
      { repoId: "first", path: first, reuseAllowed: true }, { repoId: "second", path: second },
    ], options(first), runner);
    expect(() => applyBranchProvisioningPlan(plan, runner)).toThrow(/injected failure/);
    expect(git(first, "branch", "--list", "TASK-42")).toContain("TASK-42");
    expect(commands.some(({ cwd, args }) => cwd === first
      && args[0] === "switch"
      && args.includes("--no-recurse-submodules")
      && args.includes("master"))).toBe(true);
  });
});

function discardOptions(root: string, choice: DirtyRepositoryChoice = "discard-and-switch") {
  return {
    taskId: "TASK-42",
    worktreeRoot: path.join(root, ".poimen-local", "worktrees"),
    runtimeWorktreeRoot: ".poimen-local/worktrees",
    resolutions: { app: choice },
    discardConfirmed: ["app"],
    discardBackupDir: path.join(root, ".poimen-local", "discarded", "TASK-42"),
    discardBackupRoot: root,
  } as const;
}

function rawGit(cwd: string, ...args: string[]): Buffer {
  const result = spawnSync("git", ["-C", cwd, ...args], { shell: false });
  if (result.status !== 0) throw new Error(result.stderr.toString() || `git ${args.join(" ")} failed`);
  return result.stdout;
}

describe("discard-and-switch resolution", () => {
  it("preserves dirty submodule worktrees even when submodule.recurse is enabled", () => {
    const root = repo("discard submodule");
    const child = repo("discard submodule child");
    fs.writeFileSync(path.join(child, "child.txt"), "first\n");
    git(child, "add", "child.txt");
    git(child, "commit", "-q", "-m", "child first");
    const first = git(child, "rev-parse", "HEAD");
    fs.writeFileSync(path.join(child, "child.txt"), "second\n");
    git(child, "commit", "-qam", "child second");
    const second = git(child, "rev-parse", "HEAD");

    git(root, "-c", "protocol.file.allow=always", "submodule", "add", "-q", child, "sub");
    git(path.join(root, "sub"), "checkout", "-q", first);
    git(root, "add", ".gitmodules", "sub");
    git(root, "commit", "-q", "-m", "submodule at first");
    git(root, "branch", "base-with-second");
    git(root, "switch", "-q", "base-with-second");
    git(path.join(root, "sub"), "checkout", "-q", second);
    git(root, "add", "sub");
    git(root, "commit", "-q", "-m", "submodule at second");
    git(root, "switch", "-q", "master");
    git(path.join(root, "sub"), "checkout", "-q", first);
    git(root, "config", "submodule.recurse", "true");
    fs.writeFileSync(path.join(root, "sub", "child.txt"), "precious local edit\n");

    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root, baseBranch: "base-with-second" }], discardOptions(root));
    expect(applyBranchProvisioningPlan(plan)[0]?.dirty_resolution).toBe("discarded-before-switch");
    expect(fs.readFileSync(path.join(root, "sub", "child.txt"), "utf8")).toBe("precious local edit\n");
    expect(git(path.join(root, "sub"), "rev-parse", "HEAD")).toBe(first);
  });

  it("saves recovery patches byte-for-byte so non-UTF-8 text and binary edits restore exactly", () => {
    const root = repo("discard bytes");
    const binaryBase = Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x00, 0x80]);
    fs.writeFileSync(path.join(root, "blob.bin"), binaryBase);
    git(root, "add", "blob.bin");
    git(root, "commit", "-q", "-m", "binary");
    // Latin-1 "café\n" (0xE9 is not valid UTF-8), a staged binary edit, and a staged change
    // with a further unstaged edit on top.
    const latin1 = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]);
    const binary = Buffer.from([0x00, 0xc3, 0x28, 0xff, 0x00, 0xe9, 0x0a, 0x80, 0x81]);
    const stagedReadme = Buffer.from([0x73, 0x74, 0x61, 0x67, 0x65, 0x64, 0xe9, 0x0a]);
    const workingReadme = Buffer.concat([stagedReadme, Buffer.from([0x6d, 0xf6, 0x0a])]);
    fs.writeFileSync(path.join(root, "tracked.txt"), latin1);
    fs.writeFileSync(path.join(root, "blob.bin"), binary);
    fs.writeFileSync(path.join(root, "README.md"), stagedReadme);
    git(root, "add", "blob.bin", "README.md");
    fs.writeFileSync(path.join(root, "README.md"), workingReadme);
    const expectedCombined = rawGit(root, "diff", "--binary", "HEAD");
    const expectedStaged = rawGit(root, "diff", "--binary", "--cached");
    const indexBefore = rawGit(root, "ls-files", "--stage", "-z");

    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], discardOptions(root));
    expect(applyBranchProvisioningPlan(plan)[0]?.dirty_resolution).toBe("discarded-before-switch");
    expect(git(root, "status", "--porcelain=v1")).toBe("");

    const dir = path.join(root, ".poimen-local", "discarded", "TASK-42");
    expect(fs.readFileSync(path.join(dir, "app.patch")).equals(expectedCombined)).toBe(true);
    expect(fs.readFileSync(path.join(dir, "app.staged.patch")).equals(expectedStaged)).toBe(true);

    git(root, "apply", "--index", path.join(dir, "app.staged.patch"));
    git(root, "apply", path.join(dir, "app.unstaged.patch"));
    expect(rawGit(root, "ls-files", "--stage", "-z").equals(indexBefore)).toBe(true);
    expect(fs.readFileSync(path.join(root, "tracked.txt")).equals(latin1)).toBe(true);
    expect(fs.readFileSync(path.join(root, "blob.bin")).equals(binary)).toBe(true);
    expect(fs.readFileSync(path.join(root, "README.md")).equals(workingReadme)).toBe(true);

    // The combined patch alone also restores the full working tree byte-for-byte.
    git(root, "reset", "-q", "--hard");
    git(root, "apply", path.join(dir, "app.patch"));
    expect(fs.readFileSync(path.join(root, "tracked.txt")).equals(latin1)).toBe(true);
    expect(fs.readFileSync(path.join(root, "blob.bin")).equals(binary)).toBe(true);
    expect(fs.readFileSync(path.join(root, "README.md")).equals(workingReadme)).toBe(true);
  });

  it("ignores external diff drivers and textconv filters when saving the recovery patch", () => {
    const root = repo("discard textconv");
    fs.writeFileSync(path.join(root, ".gitattributes"), "*.txt diff=lossy\n");
    git(root, "add", ".gitattributes");
    git(root, "commit", "-q", "-m", "attributes");
    git(root, "config", "diff.lossy.textconv", "sh -c 'echo REDACTED'");
    git(root, "config", "diff.external", "sh -c 'echo EXTERNAL' --");
    fs.writeFileSync(path.join(root, "tracked.txt"), "precious\n");
    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], discardOptions(root));
    applyBranchProvisioningPlan(plan);
    const patch = fs.readFileSync(path.join(root, ".poimen-local", "discarded", "TASK-42", "app.patch"), "utf8");
    expect(patch).toContain("+precious");
    expect(patch).not.toContain("REDACTED");
    expect(patch).not.toContain("EXTERNAL");
    git(root, "apply", path.join(root, ".poimen-local", "discarded", "TASK-42", "app.patch"));
    expect(fs.readFileSync(path.join(root, "tracked.txt"), "utf8")).toBe("precious\n");
  });
});

describe("discard backups under customized diff configuration", () => {
  it("writes patches the documented restore applies despite diff.context, prefix, relative, and rename settings", () => {
    const root = repo("discard diff config");
    const lines = Array.from({ length: 12 }, (_, i) => `line ${i + 1}\n`).join("");
    fs.mkdirSync(path.join(root, "sub"));
    fs.writeFileSync(path.join(root, "sub", "long.txt"), lines);
    fs.writeFileSync(path.join(root, "moved.txt"), lines);
    git(root, "add", "sub/long.txt", "moved.txt");
    git(root, "commit", "-q", "-m", "long files");
    for (const [key, value] of [
      ["diff.context", "0"], ["diff.noprefix", "true"], ["diff.mnemonicPrefix", "true"],
      ["diff.renames", "copies"], ["diff.relative", "true"], ["diff.suppressBlankEmpty", "true"],
    ]) git(root, "config", key!, value!);
    // A staged middle-line edit, a further unstaged edit, and a staged rename with an edit.
    const staged = lines.replace("line 6\n", "staged 6\n");
    fs.writeFileSync(path.join(root, "sub", "long.txt"), staged);
    git(root, "add", "sub/long.txt");
    const working = staged.replace("line 9\n", "working 9\n");
    fs.writeFileSync(path.join(root, "sub", "long.txt"), working);
    git(root, "mv", "moved.txt", "renamed.txt");
    const renamed = lines.replace("line 4\n", "renamed 4\n");
    fs.writeFileSync(path.join(root, "renamed.txt"), renamed);
    git(root, "add", "renamed.txt");
    const indexBefore = rawGit(root, "ls-files", "--stage", "-z");

    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: path.join(root, "sub") }], discardOptions(root));
    applyBranchProvisioningPlan(plan);
    expect(git(root, "status", "--porcelain=v1")).toBe("");
    git(root, "switch", "-q", "master");

    const dir = path.join(root, ".poimen-local", "discarded", "TASK-42");
    git(root, "apply", "--index", path.join(dir, "app.staged.patch"));
    git(root, "apply", path.join(dir, "app.unstaged.patch"));
    expect(rawGit(root, "ls-files", "--stage", "-z").equals(indexBefore)).toBe(true);
    expect(fs.readFileSync(path.join(root, "sub", "long.txt"), "utf8")).toBe(working);
    expect(fs.readFileSync(path.join(root, "renamed.txt"), "utf8")).toBe(renamed);
    expect(fs.existsSync(path.join(root, "moved.txt"))).toBe(false);

    git(root, "reset", "-q", "--hard");
    git(root, "clean", "-q", "-f", "renamed.txt");
    git(root, "apply", path.join(dir, "app.patch"));
    expect(fs.readFileSync(path.join(root, "sub", "long.txt"), "utf8")).toBe(working);
    expect(fs.readFileSync(path.join(root, "renamed.txt"), "utf8")).toBe(renamed);
  });
});

describe("switch obstruction preflight", () => {
  /** The base branch tracks `paths`; the current branch (`work`) does not and ignores them. */
  function obstructedRepo(name: string, paths: Record<string, string>, ignore: string[]): string {
    const root = repo(name);
    fs.writeFileSync(path.join(root, ".gitignore"), [".poimen-local/", ...ignore, ""].join("\n"));
    git(root, "commit", "-q", "-am", "ignore drafts");
    git(root, "branch", "work");
    for (const [rel, content] of Object.entries(paths)) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), content);
      git(root, "add", "-f", rel);
    }
    git(root, "commit", "-q", "-m", "base tracks the drafts");
    git(root, "switch", "-q", "work");
    return root;
  }

  const snapshot = (root: string, files: string[]) => ({
    ...state(root),
    files: Object.fromEntries(files.map((file) => [file, fs.readFileSync(path.join(root, file)).toString("hex")])),
    branches: git(root, "branch", "--list"),
    backups: fs.existsSync(path.join(root, ".poimen-local", "discarded")),
  });

  it.each([
    ["discard-and-switch"], ["carry"], ["stage-and-carry"],
  ] as Array<[DirtyRepositoryChoice]>)("%s refuses to overwrite an ignored file the base tracks, with zero writes", (choice) => {
    const root = obstructedRepo(`obstructed ${choice}`, { "draft.txt": "base draft\n" }, ["draft.txt"]);
    fs.writeFileSync(path.join(root, "draft.txt"), "precious ignored draft\n");
    fs.writeFileSync(path.join(root, "tracked.txt"), "dirty\n");
    const before = snapshot(root, ["draft.txt", "tracked.txt"]);
    let caught: unknown;
    try {
      applyBranchProvisioningPlan(planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], discardOptions(root, choice)));
    } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(SwitchObstructedError);
    expect((caught as SwitchObstructedError).paths).toEqual(["draft.txt"]);
    expect((caught as Error).message).toMatch(/^BLOCKED: .*draft\.txt.*No Git or task-artifact changes were made/);
    expect(snapshot(root, ["draft.txt", "tracked.txt"])).toEqual(before);
  });

  it("refuses a clean-repository switch that would replace ignored files, directories, and file ancestors", () => {
    const root = obstructedRepo("obstructed clean", {
      "draft.txt": "base\n", "build/out.txt": "base\n", "notes/a.txt": "base\n",
    }, ["draft.txt", "build/", "notes"]);
    fs.writeFileSync(path.join(root, "draft.txt"), "mine\n");
    fs.mkdirSync(path.join(root, "build"));
    fs.writeFileSync(path.join(root, "build", "other.txt"), "mine\n");
    fs.writeFileSync(path.join(root, "notes"), "a file where the base has a directory\n");
    const before = snapshot(root, ["draft.txt", "build/other.txt", "notes"]);
    expect(before.status).toBe("");
    let caught: unknown;
    try { provisionTaskBranches("TASK-42", [{ repoId: "app", path: root }]); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(SwitchObstructedError);
    expect((caught as SwitchObstructedError).paths).toEqual(["draft.txt", "notes"]);
    expect(snapshot(root, ["draft.txt", "build/other.txt", "notes"])).toEqual(before);
    // An unrelated ignored file under a directory the base tracks into is not an obstruction.
    fs.unlinkSync(path.join(root, "draft.txt"));
    fs.unlinkSync(path.join(root, "notes"));
    expect(provisionTaskBranches("TASK-42", [{ repoId: "app", path: root }])[0]?.outcome).toBe("created");
    expect(fs.readFileSync(path.join(root, "build", "other.txt"), "utf8")).toBe("mine\n");
  });

  it("discard refuses to overwrite an untracked copy of a path whose deletion is staged", () => {
    const root = repo("obstructed staged deletion");
    git(root, "rm", "-q", "--cached", "tracked.txt");
    fs.writeFileSync(path.join(root, "tracked.txt"), "untracked work not in any patch\n");
    const before = snapshot(root, ["tracked.txt"]);
    expect(() => applyBranchProvisioningPlan(planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], discardOptions(root))))
      .toThrow(SwitchObstructedError);
    expect(snapshot(root, ["tracked.txt"])).toEqual(before);
    // A plain carry leaves the untracked copy alone (HEAD and base agree), so it is allowed.
    applyBranchProvisioningPlan(planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], discardOptions(root, "carry")));
    expect(fs.readFileSync(path.join(root, "tracked.txt"), "utf8")).toBe("untracked work not in any patch\n");
  });

  it("rechecks before mutation for an ignored file that appears after planning", () => {
    const root = obstructedRepo("obstructed late", { "draft.txt": "base\n" }, ["draft.txt"]);
    fs.writeFileSync(path.join(root, "tracked.txt"), "dirty\n");
    const plan = planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], discardOptions(root));
    expect(plan.status).toBe("ready");
    fs.writeFileSync(path.join(root, "draft.txt"), "late draft\n");
    const before = snapshot(root, ["draft.txt", "tracked.txt"]);
    expect(() => applyBranchProvisioningPlan(plan)).toThrow(SwitchObstructedError);
    expect(snapshot(root, ["draft.txt", "tracked.txt"])).toEqual(before);
  });
});

describe("file and directory replacements of tracked paths", () => {
  it.each([
    ["a directory of ignored files replacing a tracked file", (root: string) => {
      fs.writeFileSync(path.join(root, "target"), "tracked file\n");
      return { ignore: "target/", tracked: ["target"], replace: () => {
        fs.unlinkSync(path.join(root, "target"));
        fs.mkdirSync(path.join(root, "target"));
        fs.writeFileSync(path.join(root, "target", "keep"), "precious ignored build output\n");
      }, keep: "target/keep", blocked: ["target"] };
    }],
    ["an ignored file replacing a tracked directory", (root: string) => {
      fs.mkdirSync(path.join(root, "cache"));
      fs.writeFileSync(path.join(root, "cache", "a.txt"), "tracked\n");
      return { ignore: "/cache", tracked: ["cache/a.txt"], replace: () => {
        fs.rmSync(path.join(root, "cache"), { recursive: true });
        fs.writeFileSync(path.join(root, "cache"), "precious ignored file\n");
      }, keep: "cache", blocked: ["cache"] };
    }],
  ] as const)("discard-and-switch refuses %s, with zero writes", (_label, setup) => {
    const root = repo("replaced tracked path");
    const spec = setup(root);
    fs.appendFileSync(path.join(root, ".gitignore"), `${spec.ignore}\n`);
    git(root, "add", "-f", ".gitignore", ...spec.tracked);
    git(root, "commit", "-q", "-m", "track the path");
    spec.replace();
    const before = { ...state(root), keep: fs.readFileSync(path.join(root, spec.keep), "utf8"), branches: git(root, "branch", "--list") };
    expect(before.status).not.toBe("");
    let caught: unknown;
    try {
      applyBranchProvisioningPlan(planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], discardOptions(root)));
    } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(SwitchObstructedError);
    expect((caught as SwitchObstructedError).paths).toEqual(spec.blocked);
    expect({ ...state(root), keep: fs.readFileSync(path.join(root, spec.keep), "utf8"), branches: git(root, "branch", "--list") }).toEqual(before);
    expect(fs.existsSync(path.join(root, ".poimen-local", "discarded"))).toBe(false);
  });

  it("passes --no-overwrite-ignore to every ordinary switch as a second safeguard", () => {
    const root = repo("no overwrite ignore");
    const switches: string[][] = [];
    const recording: GitRunner = (cwd, args, opts) => {
      if (args[0] === "switch") switches.push([...args]);
      const result = spawnSync("git", ["-C", cwd, ...args], opts?.raw ? { shell: false } : { encoding: "utf8", shell: false });
      const stdout = result.stdout ?? "";
      return opts?.raw
        ? { status: result.status, stdout: stdout.toString(), stdoutBytes: stdout as Buffer, stderr: String(result.stderr ?? "") }
        : { status: result.status, stdout: stdout as string, stderr: String(result.stderr ?? "") };
    };
    fs.writeFileSync(path.join(root, "tracked.txt"), "dirty\n");
    applyBranchProvisioningPlan(planTaskBranchProvisioning("TASK-42", [{ repoId: "app", path: root }], discardOptions(root, "carry")), recording);
    expect(switches).toEqual([["switch", "--no-recurse-submodules", "--no-overwrite-ignore", "-c", "TASK-42", "refs/heads/master"]]);
  });

  it("adds a sandbox hint only when git reports a blocked write to .git", () => {
    const hint = /sandbox may be blocking writes to \.git/;
    expect(gitFailure({ status: 1, stdout: "", stderr: "fatal: cannot lock ref: Operation not permitted" })).toMatch(hint);
    expect(gitFailure({ status: 1, stdout: "", stderr: "Unable to create '/r/.git/index.lock': Permission denied" })).toMatch(hint);
    expect(gitFailure({ status: 1, stdout: "", stderr: "fatal: invalid reference" })).not.toMatch(hint);
  });
});

describe("rollback restores each repository's staging state (P-02)", () => {
  function dirtyFirst(): string {
    const first = repo("staging first");
    fs.writeFileSync(path.join(first, "staged-new.txt"), "staged\n");
    git(first, "add", "staged-new.txt");
    fs.writeFileSync(path.join(first, "tracked.txt"), "unstaged edit\n");
    fs.writeFileSync(path.join(first, "untracked.txt"), "untracked\n");
    return first;
  }
  const real = (cwd: string, args: readonly string[]) => {
    const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
  const planFor = (first: string, second: string) => planTaskBranchProvisioning("TASK-42", [
    { repoId: "first", path: first }, { repoId: "second", path: second },
  ], { ...options(first), resolutions: { first: "stage-and-carry" } });

  it("keeps staged, unstaged and untracked changes in their original state after a later switch failure, and a retry succeeds", () => {
    const first = dirtyFirst();
    const second = repo("staging second");
    const before = state(first);
    expect(before.status).toBe("A  staged-new.txt\n M tracked.txt\n?? untracked.txt");
    const plan = planFor(first, second);
    const failing: GitRunner = (cwd, args) => cwd === second && args[0] === "switch" ? { status: 1, stdout: "", stderr: "injected failure" } : real(cwd, args);
    expect(() => applyBranchProvisioningPlan(plan, failing)).toThrow(/injected failure/);
    expect(state(first)).toEqual(before);
    expect(git(first, "branch", "--list", "TASK-42")).toBe("");
    expect(fs.readFileSync(path.join(first, "tracked.txt"), "utf8")).toBe("unstaged edit\n");
    const retry = applyBranchProvisioningPlan(planFor(first, second));
    expect(retry.map((entry) => entry.outcome)).toEqual(["created", "created"]);
    expect(git(first, "status", "--porcelain=v1", "--untracked-files=normal")).toBe("A  staged-new.txt\nM  tracked.txt\nA  untracked.txt");
  });

  it("restores the original staging state when the staging step itself fails", () => {
    const first = dirtyFirst();
    const second = repo("staging add failure");
    const before = state(first);
    let adds = 0;
    const runner: GitRunner = (cwd, args) => {
      if (args[0] === "add") {
        // Stage for real, then report failure: the worst case for partial staging.
        adds += 1;
        real(cwd, args);
        return { status: 1, stdout: "", stderr: "injected add failure" };
      }
      return real(cwd, args);
    };
    expect(() => applyBranchProvisioningPlan(planFor(first, second), runner)).toThrow(/injected add failure/);
    expect(adds).toBe(1);
    expect(state(first)).toEqual(before);
    expect(git(first, "branch", "--list", "TASK-42")).toBe("");
  });
});

describe("rollback restores the exact original index (R-01, R-02)", () => {
  const real: GitRunner = (cwd, args) => {
    const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
  const write = (root: string, file: string, text: string) => fs.writeFileSync(path.join(root, file), text);
  const exact = (root: string) => ({
    ...state(root),
    index: git(root, "ls-files", "--stage", "-v", "--debug").replace(/^\s+(ctime|mtime|dev|uid|size).*$/gm, ""),
    files: Object.fromEntries(fs.readdirSync(root).filter((name) => name !== ".git" && name !== ".poimen-local").sort()
      .map((name) => [name, fs.readFileSync(path.join(root, name), "utf8")])),
  });
  const leftovers = (root: string) => fs.readdirSync(path.dirname(path.resolve(root, git(root, "rev-parse", "--git-path", "index"))))
    .filter((name) => name.includes("poimen-backup") || name === "index.lock");

  /** A branch one commit ahead of base with every kind of local change. */
  function dirty(name: string, ahead = true): string {
    const root = repo(name);
    for (const file of ["renamed-from.txt", "deleted-staged.txt", "deleted-unstaged.txt", "partial.txt"]) write(root, file, `${file}\n`);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "base files");
    if (ahead) {
      git(root, "switch", "-q", "-c", "work");
      write(root, "README.md", "feature change\n");
      git(root, "commit", "-q", "-am", "feature");
    }
    write(root, "staged-new.txt", "staged\n");
    git(root, "add", "staged-new.txt");
    git(root, "mv", "renamed-from.txt", "renamed-to.txt");
    git(root, "rm", "-q", "deleted-staged.txt");
    fs.rmSync(path.join(root, "deleted-unstaged.txt"));
    write(root, "partial.txt", "staged part\n");
    git(root, "add", "partial.txt");
    write(root, "partial.txt", "staged part\nunstaged part\n");
    write(root, "tracked.txt", "unstaged edit\n");
    write(root, "ita.txt", "intent to add\n");
    git(root, "add", "-N", "ita.txt");
    write(root, "untracked.txt", "untracked\n");
    return root;
  }
  const plan = (first: string, second: string, choice: "carry" | "stage-and-carry") => planTaskBranchProvisioning("TASK-42", [
    { repoId: "first", path: first }, { repoId: "second", path: second },
  ], { ...options(first), resolutions: { first: choice } });
  const injected = (match: (cwd: string, args: readonly string[]) => boolean, runFirst = false): GitRunner => (cwd, args) => {
    if (!match(cwd, args)) return real(cwd, args);
    if (runFirst) real(cwd, args);
    return { status: 1, stdout: "", stderr: "injected failure" };
  };

  for (const ahead of [true, false]) {
    for (const choice of ["stage-and-carry", "carry"] as const) {
      it(`${choice} from ${ahead ? "a branch ahead of base" : "the base branch"} restores everything after a later failure`, () => {
        const first = dirty(`exact ${choice} ${ahead}`, ahead);
        const second = repo("exact second");
        const before = exact(first);
        expect(() => applyBranchProvisioningPlan(plan(first, second, choice), injected((cwd, args) => cwd === second && args[0] === "switch"))).toThrow(/^injected failure|Git switch failed/);
        expect(exact(first)).toEqual(before);
        expect(git(first, "branch", "--list", "TASK-42")).toBe("");
        expect(leftovers(first)).toEqual([]);
      });
    }
  }

  // Review-4 N-3: from a starting branch that diverged from base, `git branch -d` refuses the unmerged task branch.
  for (const [label, choice] of [["clean", undefined], ["dirty, stage-and-carry", "stage-and-carry"], ["dirty, carry", "carry"]] as const) {
    it(`removes the task branch it created when the starting branch diverged from base (${label})`, () => {
      const first = choice ? dirty(`diverged ${choice}`) : repo("diverged clean");
      if (!choice) {
        git(first, "switch", "-q", "-c", "work");
        write(first, "README.md", "feature change\n");
        git(first, "commit", "-q", "-am", "feature");
      }
      // Base moves on independently, so base and the starting branch each have a commit of their own.
      git(first, "update-ref", "refs/heads/master", git(first, "commit-tree", "-p", "master", "-m", "base moves", "master^{tree}"));
      const second = repo("diverged second");
      const before = exact(first);
      const built = choice ? plan(first, second, choice) : planTaskBranchProvisioning("TASK-42", [
        { repoId: "first", path: first }, { repoId: "second", path: second },
      ], options(first));
      expect(() => applyBranchProvisioningPlan(built, injected((cwd, args) => cwd === second && args[0] === "switch"))).toThrow(/^(injected failure|Git switch failed for "second": injected failure)$/);
      expect(exact(first)).toEqual(before);
      expect(git(first, "branch", "--list", "TASK-42")).toBe("");
      expect(leftovers(first)).toEqual([]);
    });
  }

  it("keeps a task branch that gained a commit during the attempt and says so", () => {
    const first = repo("diverged new commit");
    git(first, "switch", "-q", "-c", "work");
    write(first, "README.md", "feature change\n");
    git(first, "commit", "-q", "-am", "feature");
    git(first, "update-ref", "refs/heads/master", git(first, "commit-tree", "-p", "master", "-m", "base moves", "master^{tree}"));
    const second = repo("diverged new commit second");
    const runner: GitRunner = (cwd, args) => {
      if (cwd === second && args[0] === "switch") {
        // Someone commits on the task branch in the first repository before rollback runs.
        git(first, "commit", "-q", "--allow-empty", "-m", "work on the task branch");
        return { status: 1, stdout: "", stderr: "injected failure" };
      }
      return real(cwd, args);
    };
    const built = planTaskBranchProvisioning("TASK-42", [{ repoId: "first", path: first }, { repoId: "second", path: second }], options(first));
    expect(() => applyBranchProvisioningPlan(built, runner)).toThrow(/rollback was incomplete \(first: task branch "TASK-42" was kept because it has commits made after it was created/);
    expect(git(first, "log", "-1", "--format=%s", "TASK-42")).toBe("work on the task branch");
    expect(git(first, "branch", "--show-current")).toBe("work");
  });

  const steps: Array<[string, (first: string) => GitRunner]> = [
    ["the index lookup", (first) => injected((cwd, args) => cwd.endsWith(path.basename(first)) && args[1] === "--git-path" && args[2] === "index")],
    ["the first switch", (first) => injected((cwd, args) => cwd === first && args[0] === "switch")],
    ["a switch that fails after moving HEAD", (first) => injected((cwd, args) => cwd === first && args[0] === "switch" && args.includes("-c"), true)],
    ["staging", (first) => injected((cwd, args) => cwd === first && args[0] === "add", true)],
  ];
  for (const [label, runner] of steps) {
    it(`leaves the original state when ${label} fails`, () => {
      const first = dirty("step failure");
      const second = repo("step second");
      const before = exact(first);
      expect(() => applyBranchProvisioningPlan(plan(first, second, "stage-and-carry"), runner(first))).toThrow(/injected failure/);
      expect(exact(first)).toEqual(before);
      expect(git(first, "branch", "--list", "TASK-42")).toBe("");
      expect(leftovers(first)).toEqual([]);
    });
  }

  it("keeps a recoverable index copy when switching back fails", () => {
    const first = dirty("switch back failure");
    const second = repo("switch back second");
    const original = fs.readFileSync(path.join(first, ".git", "index"));
    const runner = injected((cwd, args) => args[0] === "switch" && (cwd === second || args.at(-1) === "work"));
    expect(() => applyBranchProvisioningPlan(plan(first, second, "stage-and-carry"), runner)).toThrow(/rollback was incomplete.*original staging state is saved in/);
    const [copy] = leftovers(first);
    expect(fs.readFileSync(path.join(first, ".git", copy!)).equals(original)).toBe(true);
    expect(fs.readFileSync(path.join(first, "partial.txt"), "utf8")).toBe("staged part\nunstaged part\n");
  });

  it("reports a locked index, keeps the copy and does not overwrite the lock", () => {
    const first = dirty("locked index");
    const second = repo("locked second");
    const lock = path.join(first, ".git", "index.lock");
    const runner: GitRunner = (cwd, args) => {
      if (cwd === second && args[0] === "switch") return { status: 1, stdout: "", stderr: "injected failure" };
      const result = real(cwd, args);
      if (cwd === first && args[0] === "switch" && args.at(-1) === "work") fs.writeFileSync(lock, "held");
      return result;
    };
    expect(() => applyBranchProvisioningPlan(plan(first, second, "stage-and-carry"), runner)).toThrow(/staging state could not be restored.*saved in/);
    expect(fs.readFileSync(lock, "utf8")).toBe("held");
  });

  it("names the repository and the recovery step when a failed carry cannot restore the index (N-4)", () => {
    const first = dirty("carry locked index");
    const second = repo("carry locked second");
    const lock = path.join(first, ".git", "index.lock");
    const original = fs.readFileSync(path.join(first, ".git", "index"));
    const runner: GitRunner = (cwd, args) => {
      if (cwd === first && args[0] === "switch" && args.includes("-c")) {
        real(cwd, args);
        return { status: 1, stdout: "", stderr: "injected failure after moving HEAD" };
      }
      const result = real(cwd, args);
      if (cwd === first && args[0] === "switch" && args.at(-1) === "work") fs.writeFileSync(lock, "held");
      return result;
    };
    expect(() => applyBranchProvisioningPlan(plan(first, second, "carry"), runner)).toThrow(/^Carry failed for "first" and the original staging state could not be restored .*saved in/);
    expect(fs.readFileSync(lock, "utf8")).toBe("held");
    const [copy] = leftovers(first).filter((name) => name !== "index.lock");
    expect(fs.readFileSync(path.join(first, ".git", copy!)).equals(original)).toBe(true);
  });

  it("removes the index copy after success and restores a linked worktree's own index", () => {
    const main = repo("linked main");
    const linked = `${main} linked`;
    roots.push(linked);
    git(main, "worktree", "add", "-q", "-b", "work", linked);
    write(linked, "ita.txt", "intent\n");
    git(linked, "add", "-N", "ita.txt");
    const second = repo("linked second");
    const before = exact2(linked);
    expect(() => applyBranchProvisioningPlan(plan(linked, second, "stage-and-carry"), injected((cwd, args) => cwd === second && args[0] === "switch"))).toThrow(/Git switch failed/);
    expect(exact2(linked)).toEqual(before);
    applyBranchProvisioningPlan(plan(linked, second, "stage-and-carry"));
    expect(leftovers(linked)).toEqual([]);
  });
  const exact2 = (root: string) => ({ ...state(root), index: git(root, "ls-files", "--stage", "-v") });

  // Review-4 N-5: with a split index whose shared part expires immediately, the switch deletes the shared index file the
  // saved index refers to; restoring only the index left a repository where every Git command fails.
  for (const choice of ["stage-and-carry", "carry"] as const) {
    it(`restores a split index whose shared index expired during the attempt (${choice})`, () => {
      const first = dirty(`split index ${choice}`);
      git(first, "config", "core.splitIndex", "true");
      git(first, "config", "splitIndex.sharedIndexExpire", "now");
      git(first, "update-index", "--split-index");
      const shared = git(first, "rev-parse", "--shared-index-path");
      expect(shared).not.toBe("");
      const second = repo("split index second");
      const before = exact(first);
      expect(() => applyBranchProvisioningPlan(plan(first, second, choice), injected((cwd, args) => cwd === second && args[0] === "switch"))).toThrow(/^injected failure|Git switch failed/);
      expect(exact(first)).toEqual(before);
      expect(git(first, "branch", "--list", "TASK-42")).toBe("");
      expect(leftovers(first)).toEqual([]);
    });
  }

  // Review-4 N-5: another process stages a file in the first repository while later repositories are provisioned.
  it("refuses to overwrite staging another process added during the attempt and keeps everything recoverable", () => {
    const first = dirty("concurrent add");
    const second = repo("concurrent add second");
    const runner: GitRunner = (cwd, args) => {
      if (cwd === second && args[0] === "switch") {
        write(first, "concurrent.txt", "staged elsewhere\n");
        git(first, "add", "concurrent.txt");
        return { status: 1, stdout: "", stderr: "injected failure" };
      }
      return real(cwd, args);
    };
    expect(() => applyBranchProvisioningPlan(plan(first, second, "stage-and-carry"), runner))
      .toThrow(/rollback was incomplete \(first: the Git index changed after the switch to "TASK-42".*nothing was rolled back here.*original staging state is saved in/);
    // Nothing was lost: the concurrent staging is intact, the work stays on the task branch and the saved index remains.
    expect(git(first, "diff", "--cached", "--name-only").split("\n")).toContain("concurrent.txt");
    expect(git(first, "branch", "--show-current")).toBe("TASK-42");
    expect(fs.readFileSync(path.join(first, "partial.txt"), "utf8")).toBe("staged part\nunstaged part\n");
    expect(leftovers(first).length).toBe(1);
  });
});
