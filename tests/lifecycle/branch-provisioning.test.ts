import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import {
  deriveRequirementsBranchName,
  provisionTaskBranches,
  taskManifestAllowsBranchReuse,
  type GitRunner,
} from "../../src/lifecycle/branch-provisioning.js";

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `poimen-branch-${name}-`));
  roots.push(root);
  git(root, "init", "-q", "-b", "master");
  git(root, "config", "user.email", "poimen@example.invalid");
  git(root, "config", "user.name", "Poimen Test");
  fs.writeFileSync(path.join(root, "README.md"), name);
  git(root, "add", "README.md");
  git(root, "commit", "-q", "-m", "initial");
  return root;
}

describe("requirements task branch naming", () => {
  it("preserves Jira IDs and derives short namespace title branches", () => {
    expect(deriveRequirementsBranchName({ namespace: "konovo", title: "ignored", externalId: "IGNITE-739" }))
      .toBe("IGNITE-739");
    expect(deriveRequirementsBranchName({ namespace: "konovo", title: "Fix search box icons everywhere" }))
      .toBe("konovo-fix-search-box-icons");
  });

  it("permits branch reuse only for a matching persisted task, source, and repo", () => {
    const manifest = {
      task: { id: "IGNITE-739" }, source: { external_id: "IGNITE-739" },
      source_control: { branch: "IGNITE-739", repositories: [{ repo_id: "api", branch: "IGNITE-739" }] },
    };
    expect(taskManifestAllowsBranchReuse(manifest, {
      taskId: "IGNITE-739", externalId: "IGNITE-739", branch: "IGNITE-739", repoId: "api",
    })).toBe(true);
    expect(taskManifestAllowsBranchReuse(manifest, {
      taskId: "IGNITE-739", externalId: "IGNITE-739", branch: "IGNITE-739", repoId: "web",
    })).toBe(false);
  });

  it("caps names and allocates a numeric fallback for non-ASCII-only titles", () => {
    expect(deriveRequirementsBranchName({ namespace: "konovo", title: "a".repeat(100) }).length).toBeLessThanOrEqual(48);
    expect(deriveRequirementsBranchName({ namespace: "konovo", title: "بحث", existingNames: ["konovo-01"] }))
      .toBe("konovo-02");
  });
});

describe("multi-repo local branch provisioning", () => {
  it("creates the same untracked local branch in every clean repo", () => {
    const api = repo("api");
    const web = repo("web");
    const commands: string[][] = [];
    const runner: GitRunner = (cwd, args) => {
      commands.push([...args]);
      const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
      return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    };
    const result = provisionTaskBranches("IGNITE-739", [
      { repoId: "api-service", path: api },
      { repoId: "web-app", path: web },
    ], runner);
    expect(result.map((entry) => entry.outcome)).toEqual(["created", "created"]);
    expect(git(api, "branch", "--show-current")).toBe("IGNITE-739");
    expect(git(web, "branch", "--show-current")).toBe("IGNITE-739");
    expect(optionalGit(api, "config", "--get", "branch.IGNITE-739.remote")).toBe("");
    expect(commands.some((args) => ["fetch", "push", "merge"].includes(args[0]!))).toBe(false);
  });

  it("uses an existing origin base without fetching or configuring tracking", () => {
    const root = repo("origin-base");
    const revision = git(root, "rev-parse", "master");
    git(root, "update-ref", "refs/remotes/origin/develop", revision);
    provisionTaskBranches("konovo-fix-icons", [{ repoId: "app", path: root, baseBranch: "develop" }]);
    expect(git(root, "rev-parse", "HEAD")).toBe(revision);
    expect(optionalGit(root, "config", "--get", "branch.konovo-fix-icons.remote")).toBe("");
  });

  it("preflights every repo so dirty or conflicting targets cause zero switches", () => {
    const clean = repo("clean");
    const dirty = repo("dirty");
    fs.writeFileSync(path.join(dirty, "untracked.txt"), "dirty");
    expect(() => provisionTaskBranches("IGNITE-739", [
      { repoId: "clean", path: clean }, { repoId: "dirty", path: dirty },
    ])).toThrow(/uncommitted changes/);
    expect(git(clean, "branch", "--show-current")).toBe("master");
    expect(git(clean, "branch", "--list", "IGNITE-739")).toBe("");
  });

  it("reuses only explicitly matching task branches", () => {
    const root = repo("reuse");
    git(root, "branch", "IGNITE-739");
    expect(() => provisionTaskBranches("IGNITE-739", [{ repoId: "api", path: root }]))
      .toThrow(/not recorded for this task/);
    const result = provisionTaskBranches("IGNITE-739", [{ repoId: "api", path: root, reuseAllowed: true }]);
    expect(result[0]?.outcome).toBe("reused");
  });

  it("restores earlier repos when a later switch fails", () => {
    const first = repo("first");
    const second = repo("second");
    const runner: GitRunner = (cwd, args) => {
      if (cwd === second && args[0] === "switch") return { status: 1, stdout: "", stderr: "injected failure" };
      const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
      return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    };
    expect(() => provisionTaskBranches("konovo-rollback", [
      { repoId: "first", path: first }, { repoId: "second", path: second },
    ], runner)).toThrow(/injected failure/);
    expect(git(first, "branch", "--show-current")).toBe("master");
    expect(git(first, "branch", "--list", "konovo-rollback")).toBe("");
  });
});
