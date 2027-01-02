import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "../test-api.js";
import {
  applyBranchProvisioningPlan,
  planTaskBranchProvisioning,
  type GitRunner,
} from "../../src/lifecycle/branch-provisioning.js";
import { git, options, repo, roots, state } from "./branch-provisioning-fixtures.js";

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
