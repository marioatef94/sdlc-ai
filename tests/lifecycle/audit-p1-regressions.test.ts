import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { cleanup, makeDeps, makePlainDir } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runTaskBranchCommand } from "../../src/commands/task-branch-command.js";
import { runKnowledgeStatusCommand } from "../../src/commands/knowledge-status-command.js";
import { currentSourceHead, sourceChangesSince } from "../../src/knowledge/source-drift.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8", shell: false });
  expect(result.status).toBe(0);
  return result.stdout.trim();
}

async function configuredRepo(): Promise<string> {
  const root = makePlainDir();
  dirs.push(root);
  git(root, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(root, "package.json"), '{"name":"audit-app"}\n');
  fs.writeFileSync(path.join(root, "app.js"), "one\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  expect(await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "configure");
  return root;
}

function dirty(root: string): void {
  fs.appendFileSync(path.join(root, "app.js"), "wip\n");
  fs.writeFileSync(path.join(root, "staged.txt"), "s\n");
  git(root, "add", "staged.txt");
  fs.writeFileSync(path.join(root, "scratch.txt"), "u\n");
}

const options = (extra: Partial<Parameters<typeof runTaskBranchCommand>[1]> = {}) => ({
  task: "T-1", branch: "poimen-audit", repo: [], base: [], resolve: [], confirmDiscard: [], dryRun: false, json: true, ...extra,
});

describe("task branch dirty-tree choices (BUG-06)", () => {
  it("waits with exit code 2 and changes nothing until a human chooses", async () => {
    const root = await configuredRepo();
    dirty(root);
    const t = makeDeps();
    expect(runTaskBranchCommand(root, options(), t.deps)).toBe(2);
    expect(t.output.join("\n")).toContain("WAITING_FOR_HUMAN");
    expect(git(root, "branch", "--show-current")).toBe("main");
  });

  it("carry preserves staged, unstaged and untracked state", async () => {
    const root = await configuredRepo();
    dirty(root);
    expect(runTaskBranchCommand(root, options({ resolve: ["audit-app=carry"] }), makeDeps().deps)).toBe(0);
    expect(git(root, "branch", "--show-current")).toBe("poimen-audit");
    const status = git(root, "status", "--porcelain");
    expect(status).toContain("A  staged.txt");
    expect(status).toContain("M app.js");
    expect(status).toContain("?? scratch.txt");
  });

  it("stage-and-carry stages everything and commits nothing", async () => {
    const root = await configuredRepo();
    dirty(root);
    const before = git(root, "rev-parse", "HEAD");
    expect(runTaskBranchCommand(root, options({ resolve: ["audit-app=stage-and-carry"] }), makeDeps().deps)).toBe(0);
    expect(git(root, "rev-parse", "HEAD")).toBe(before);
    const status = git(root, "status", "--porcelain");
    expect(status).toContain("M  app.js");
    expect(status).toContain("A  scratch.txt");
  });

  it("discard-and-switch needs explicit confirmation, saves a patch, and keeps untracked files", async () => {
    const root = await configuredRepo();
    dirty(root);
    expect(() => runTaskBranchCommand(root, options({ resolve: ["audit-app=discard-and-switch"] }), makeDeps().deps)).toThrow(/explicit confirmation/);
    expect(git(root, "status", "--porcelain")).toContain("M app.js");
    expect(runTaskBranchCommand(root, options({ resolve: ["audit-app=discard-and-switch"], confirmDiscard: ["audit-app"] }), makeDeps().deps)).toBe(0);
    expect(fs.readFileSync(path.join(root, "app.js"), "utf8").replace(/\r\n/g, "\n")).toBe("one\n");
    expect(fs.existsSync(path.join(root, "scratch.txt"))).toBe(true);
    expect(fs.readFileSync(path.join(root, ".poimen-local/discarded/T-1/audit-app.patch"), "utf8")).toContain("+wip");
  });

  it("discard backup preserves a staged change whose working copy was reverted (SEC-09)", async () => {
    const root = await configuredRepo();
    fs.writeFileSync(path.join(root, "app.js"), "staged-version\n");
    git(root, "add", "app.js");
    fs.writeFileSync(path.join(root, "app.js"), "one\n"); // working tree back to HEAD; index differs
    expect(git(root, "diff", "HEAD")).toBe("");
    expect(runTaskBranchCommand(root, options({ resolve: ["audit-app=discard-and-switch"], confirmDiscard: ["audit-app"] }), makeDeps().deps)).toBe(0);
    const dir = path.join(root, ".poimen-local/discarded/T-1");
    expect(fs.readFileSync(path.join(dir, "audit-app.staged.patch"), "utf8")).toContain("+staged-version");
    expect(fs.readFileSync(path.join(dir, "audit-app.unstaged.patch"), "utf8")).toContain("-staged-version");
    // The saved patches restore the exact index state.
    git(root, "apply", "--index", path.join(dir, "audit-app.staged.patch"));
    git(root, "apply", path.join(dir, "audit-app.unstaged.patch"));
    expect(git(root, "diff", "--cached")).toContain("+staged-version");
    expect(fs.readFileSync(path.join(root, "app.js"), "utf8").replace(/\r\n/g, "\n")).toBe("one\n");
  });

  it("a second discard in the same task never overwrites the first backup (final review H3)", async () => {
    const root = await configuredRepo();
    dirty(root);
    expect(runTaskBranchCommand(root, options({ resolve: ["audit-app=discard-and-switch"], confirmDiscard: ["audit-app"] }), makeDeps().deps)).toBe(0);
    git(root, "switch", "-q", "main");
    git(root, "branch", "-D", "poimen-audit");
    fs.appendFileSync(path.join(root, "app.js"), "second\n");
    expect(runTaskBranchCommand(root, options({ resolve: ["audit-app=discard-and-switch"], confirmDiscard: ["audit-app"] }), makeDeps().deps)).toBe(0);
    const dir = path.join(root, ".poimen-local/discarded/T-1");
    expect(fs.readFileSync(path.join(dir, "audit-app.patch"), "utf8")).toContain("+wip");
    expect(fs.readFileSync(path.join(dir, "audit-app-2.patch"), "utf8")).toContain("+second");
  });

  it("manual-clean leaves the repository untouched", async () => {
    const root = await configuredRepo();
    dirty(root);
    expect(runTaskBranchCommand(root, options({ resolve: ["audit-app=manual-clean"] }), makeDeps().deps)).toBe(2);
    expect(git(root, "branch", "--show-current")).toBe("main");
  });
});

describe("source drift for knowledge status (BUG-07)", () => {
  it("reports source files changed since the baseline commit and ignores Poimen-managed paths", async () => {
    const root = await configuredRepo();
    const head = currentSourceHead(root)!;
    expect(sourceChangesSince(root, head)).toEqual([]);
    fs.appendFileSync(path.join(root, "app.js"), "two\n");
    fs.appendFileSync(path.join(root, "AGENTS.md"), "\nnote\n");
    expect(sourceChangesSince(root, head)).toEqual(["app.js"]);
    expect(sourceChangesSince(root, "not-a-commit")).toBeNull();
    // status stays callable and read-only when no baseline exists
    const t = makeDeps();
    expect(runKnowledgeStatusCommand(root, { all: false, json: true }, t.deps)).toBe(0);
  });
});
