import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { discoverRepositories, registrationInputsFromPaths } from "../../src/workspace/repo-discovery.js";

const tmp = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-disc-")));
const gitInit = (dir: string) => { fs.mkdirSync(dir, { recursive: true }); execFileSync("git", ["init", "-q"], { cwd: dir }); };
const project = { mode: "workspace", repo: { id: "control" }, workspace: { id: "ws", role: "root", repos: [] } };

test("workspace repository discovery", async (t) => {
  const dirs: string[] = []; t.after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
  const make = () => { const d = tmp(); dirs.push(d); return d; };

  await t.test("a FIFO or oversized marker file never hangs or exhausts discovery", { skip: process.platform === "win32", timeout: 20000 }, () => {
    const control = make(); gitInit(control);
    gitInit(path.join(control, "fifo-repo")); gitInit(path.join(control, "big-repo")); gitInit(path.join(control, "link-repo"));
    execFileSync("mkfifo", [path.join(control, "fifo-repo/package.json")]);
    fs.writeFileSync(path.join(control, "big-repo/package.json"), `{"workspaces":["a"],"pad":"${"x".repeat(400000)}"}`);
    fs.writeFileSync(path.join(control, "outside.json"), JSON.stringify({ workspaces: ["a"] }));
    fs.symlinkSync(path.join(control, "outside.json"), path.join(control, "link-repo/package.json"));
    const started = Date.now();
    const found = Object.fromEntries(discoverRepositories(control).map((repo) => [path.basename(repo.path), repo]));
    assert.ok(Date.now() - started < 10000);
    assert.deepEqual(Object.keys(found).sort(), ["big-repo", "fifo-repo", "link-repo"]);
    assert.equal(found["fifo-repo"]!.monorepo, false);
    assert.equal(found["big-repo"]!.monorepo, false);
    assert.equal(found["link-repo"]!.monorepo, false);
  });

  await t.test("finds nested repos, classifies kinds, skips excluded folders and does not descend into repos", () => {
    const control = make(); gitInit(control);
    gitInit(path.join(control, "services/api")); gitInit(path.join(control, "web"));
    gitInit(path.join(control, "node_modules/dep")); gitInit(path.join(control, "services/api/inner"));
    fs.writeFileSync(path.join(control, "web/package.json"), JSON.stringify({ workspaces: ["packages/*"] }));
    fs.mkdirSync(path.join(control, "sub")); fs.writeFileSync(path.join(control, "sub/.git"), "gitdir: ../.git/modules/sub\n");
    fs.mkdirSync(path.join(control, "wt")); fs.writeFileSync(path.join(control, "wt/.git"), "gitdir: /x/.git/worktrees/wt\n");
    const found = discoverRepositories(control);
    const by = Object.fromEntries(found.map((f) => [path.relative(control, f.path).split(path.sep).join("/"), f]));
    assert.deepEqual(Object.keys(by).sort(), ["services/api", "sub", "web", "wt"]);
    assert.equal(by["web"]!.monorepo, true);
    assert.equal(by["sub"]!.kind, "submodule");
    assert.equal(by["wt"]!.kind, "linked-worktree");
  });

  await t.test("scans explicitly given folders in unrelated locations, bounded and read-only", () => {
    const control = make(); gitInit(control); const elsewhere = make(); gitInit(path.join(elsewhere, "legacy-app"));
    const before = fs.readdirSync(elsewhere);
    const found = discoverRepositories(control, [elsewhere]);
    assert.deepEqual(found.map((f) => path.basename(f.path)), ["legacy-app"]);
    assert.deepEqual(fs.readdirSync(elsewhere), before);
  });

  await t.test("validates selections, rejects duplicates and the control repo, and keeps stable IDs", () => {
    const control = make(); gitInit(control); const a = make(); gitInit(a);
    const inputs = registrationInputsFromPaths(control, project, {}, [], [a]);
    assert.equal(inputs.length, 1); assert.match(inputs[0]!.id, /^[a-z0-9-]+$/);
    assert.throws(() => registrationInputsFromPaths(control, project, {}, [], [a, a]), /more than once|already bound/);
    assert.throws(() => registrationInputsFromPaths(control, project, {}, [], [control]), /control repo/);
    assert.throws(() => registrationInputsFromPaths(control, project, {}, [], [path.join(control, "missing")]));
    const notGit = make();
    assert.throws(() => registrationInputsFromPaths(control, project, {}, [], [notGit]), /not-git|Git/i);
  });

  await t.test("registration never touches the member repository", () => {
    const control = make(); gitInit(control); const member = make(); gitInit(member);
    const before = fs.readdirSync(member).sort();
    registrationInputsFromPaths(control, project, {}, [], [member]);
    assert.deepEqual(fs.readdirSync(member).sort(), before);
  });
});
