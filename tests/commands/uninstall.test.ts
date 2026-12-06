import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runUninstallCommand } from "../../src/commands/uninstall-command.js";

const roots: string[] = [];
async function configured(namespace?: string) {
  const root = makeRepo(); roots.push(root);
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  const h = makeDeps();
  assert.equal(await runConfigCommand(root, { agent: ["claude-code", "codex"], taskHistory: "tracked", dryRun: false, yes: true, ...(namespace ? { namespace } : {}) } as any, h.deps), 0);
  return { root, h };
}
const deps = (h: any, interactive = false) => ({ ...h.deps, isInteractive: () => interactive });
const snapshot = (root: string) => fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort();
const opts = { dryRun: false, yes: false, includeData: [] as string[], json: true };

test("poimen uninstall", async (t) => {
  t.after(() => roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })));

  await t.test("dry-run is non-mutating", async () => {
    const { root, h } = await configured(); const before = snapshot(root);
    assert.equal(await runUninstallCommand(root, { ...opts, dryRun: true }, deps(h)), 0);
    assert.deepEqual(snapshot(root), before);
  });

  await t.test("non-interactive uninstall without --yes refuses and changes nothing", async () => {
    const { root, h } = await configured(); const before = snapshot(root);
    await assert.rejects(runUninstallCommand(root, opts, deps(h)), /--yes/);
    assert.deepEqual(snapshot(root), before);
  });

  await t.test("rejects unknown data categories before changing anything", async () => {
    const { root, h } = await configured(); const before = snapshot(root);
    await assert.rejects(runUninstallCommand(root, { ...opts, yes: true, includeData: ["everything"] }, deps(h)), /Unknown --include-data/);
    assert.deepEqual(snapshot(root), before);
  });

  await t.test("framework-only removal preserves user content, modified files, data, docs, source and skills", async () => {
    const { root, h } = await configured();
    fs.appendFileSync(path.join(root, "AGENTS.md"), "\n# My notes\nkeep me\n");
    fs.appendFileSync(path.join(root, ".claude/agents/core/code-reviewer.md"), "\n// local edit\n");
    for (const [rel, text] of [["docs/guide.md", "# guide"], ["src/app.ts", "x"], [".poimen-project/knowledge/a.md", "# k"], [".poimen-project/skills/mine/SKILL.md", "# skill"], [".poimen-local/tasks/T-1/evidence.json", "{}"]] as const) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text);
    }
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true }, deps(h)), 0);
    const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
    assert.match(read("AGENTS.md"), /keep me/); assert.doesNotMatch(read("AGENTS.md"), /poimen:managed/);
    assert.match(read(".claude/agents/core/code-reviewer.md"), /local edit/);
    for (const rel of ["docs/guide.md", "src/app.ts", ".poimen-project/knowledge/a.md", ".poimen-project/skills/mine/SKILL.md", ".poimen-local/tasks/T-1/evidence.json", ".poimen-project/project.yaml"]) assert.equal(fs.existsSync(path.join(root, rel)), true, rel);
    assert.equal(fs.existsSync(path.join(root, ".poimen/manifest.yaml")), false);
    assert.equal(fs.existsSync(path.join(root, ".codex/agents")), false);
    assert.ok(fs.readFileSync(path.join(root, ".gitignore"), "utf8").includes(".poimen-local/"), "machine-local ignore stays while local state remains");
  });

  await t.test("repeat runs are safe and report nothing to do", async () => {
    const { root, h } = await configured();
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true }, deps(h)), 0);
    const after = snapshot(root);
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true }, deps(h)), 0);
    assert.deepEqual(snapshot(root), after);
  });

  await t.test("an interrupted run can be repeated to completion", async () => {
    const { root, h } = await configured();
    fs.rmSync(path.join(root, ".codex"), { recursive: true, force: true }); // as if a previous run got this far
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true }, deps(h)), 0);
    assert.equal(fs.existsSync(path.join(root, ".poimen/manifest.yaml")), false);
  });

  await t.test("selected project data is removed file by file; unselected data and skills stay", async () => {
    const { root, h } = await configured();
    for (const rel of [".poimen-project/knowledge/a.md", ".poimen-project/tasks/T-1/manifest.yaml", ".poimen-project/skills/mine/SKILL.md", ".poimen-project/knowledge/notes.bin"]) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), "x");
    }
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true, includeData: ["knowledge"] }, deps(h)), 0);
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/knowledge/a.md")), false);
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/knowledge/notes.bin")), true, "unrecognized file is not deleted");
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/tasks/T-1/manifest.yaml")), true);
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/skills/mine/SKILL.md")), true);
  });

  await t.test("custom namespaces leave other namespaces' data alone", async () => {
    const { root, h } = await configured("acme");
    fs.mkdirSync(path.join(root, ".other-project"), { recursive: true }); fs.writeFileSync(path.join(root, ".other-project/project.yaml"), "keep: true\n");
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true }, deps(h)), 0);
    assert.equal(fs.existsSync(path.join(root, ".acme/manifest.yaml")), false);
    assert.equal(fs.existsSync(path.join(root, ".other-project/project.yaml")), true);
  });

  await t.test("files reached through symlinks are never deleted", { skip: process.platform === "win32" }, async () => {
    const { root, h } = await configured();
    const outside = path.join(path.dirname(root), `outside-${path.basename(root)}.md`); fs.writeFileSync(outside, "precious"); roots.push(outside);
    fs.rmSync(path.join(root, ".claude/agents/core/code-reviewer.md")); fs.symlinkSync(outside, path.join(root, ".claude/agents/core/code-reviewer.md"));
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true }, deps(h)), 0);
    assert.equal(fs.readFileSync(outside, "utf8"), "precious");
  });
});
