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

  await t.test("F-04: after selecting data the menu is not shown again, and declining the combined plan changes nothing", async () => {
    const { root, h } = await configured(); const before = snapshot(root);
    fs.mkdirSync(path.join(root, ".poimen-project/knowledge"), { recursive: true }); fs.writeFileSync(path.join(root, ".poimen-project/knowledge/index.md"), "# k");
    const withData = snapshot(root); assert.equal(withData.length, before.length + 1);
    let menus = 0; const confirms: string[] = [];
    const prompts = { select: async () => { menus += 1; return "data"; }, checkbox: async () => ["knowledge"] };
    assert.equal(await runUninstallCommand(root, { ...opts, json: false }, { ...deps(h, true), prompts, confirm: async (m: string) => { confirms.push(m); return false; } }), 0);
    assert.equal(menus, 1); assert.equal(confirms.length, 1); assert.match(confirms[0]!, /selected project data/);
    assert.deepEqual(snapshot(root), withData);
  });

  await t.test("F-04: choosing Framework only never removes data, even when --include-data was passed", async () => {
    const { root, h } = await configured();
    fs.mkdirSync(path.join(root, ".poimen-project/knowledge"), { recursive: true }); fs.writeFileSync(path.join(root, ".poimen-project/knowledge/index.md"), "# k");
    const prompts = { select: async () => "framework", checkbox: async () => [] as string[] };
    assert.equal(await runUninstallCommand(root, { ...opts, json: false, includeData: ["knowledge"] }, { ...deps(h, true), prompts, confirm: async () => true }), 0);
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/knowledge/index.md")), true);
    assert.equal(fs.existsSync(path.join(root, ".poimen/manifest.yaml")), false);
  });

  await t.test("F-04: choosing data and confirming removes the selected data after a single menu", async () => {
    const { root, h } = await configured();
    fs.mkdirSync(path.join(root, ".poimen-project/knowledge"), { recursive: true }); fs.writeFileSync(path.join(root, ".poimen-project/knowledge/index.md"), "# k");
    let menus = 0;
    const prompts = { select: async () => { menus += 1; return "data"; }, checkbox: async () => ["knowledge"] };
    assert.equal(await runUninstallCommand(root, { ...opts, json: false }, { ...deps(h, true), prompts, confirm: async () => true }), 0);
    assert.equal(menus, 1);
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/knowledge/index.md")), false);
  });

  await t.test("F-15a: data kept by a framework-only uninstall can still be removed afterwards", async () => {
    const { root, h } = await configured();
    fs.mkdirSync(path.join(root, ".poimen-project/knowledge"), { recursive: true }); fs.writeFileSync(path.join(root, ".poimen-project/knowledge/index.md"), "# k");
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true }, deps(h)), 0);
    assert.equal(fs.existsSync(path.join(root, ".poimen/manifest.yaml")), false);
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true, includeData: ["knowledge", "configuration", "local-state"] }, deps(h)), 0);
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/knowledge/index.md")), false);
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/project.yaml")), false);
    assert.equal(fs.existsSync(path.join(root, ".poimen-local/config.yaml")), false);
    assert.doesNotMatch(fs.existsSync(path.join(root, ".gitignore")) ? fs.readFileSync(path.join(root, ".gitignore"), "utf8") : "", /poimen/i);
  });

  await t.test("F-15b: Poimen's own hook is removed from .claude/settings.json and user settings stay", async () => {
    const { root, h } = await configured();
    const file = path.join(root, ".claude/settings.json"); const settings = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.match(JSON.stringify(settings), /summary-hook/);
    settings.env = { MINE: "1" }; settings.hooks.PostToolUse.push({ matcher: "Edit", hooks: [{ type: "command", command: "echo mine" }] });
    fs.writeFileSync(file, JSON.stringify(settings, null, 2));
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true }, deps(h)), 0);
    const after = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.doesNotMatch(JSON.stringify(after), /summary-hook/);
    assert.equal(after.env.MINE, "1"); assert.equal(after.hooks.PostToolUse.length, 1);
  });

  await t.test("F-15b: a settings file that only held Poimen's keys is removed; a modified hook is kept", async () => {
    const a = await configured(); assert.equal(await runUninstallCommand(a.root, { ...opts, yes: true }, deps(a.h)), 0);
    assert.equal(fs.existsSync(path.join(a.root, ".claude/settings.json")), false);
    const b = await configured(); const file = path.join(b.root, ".claude/settings.json");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("poimen context summary-hook || true", "poimen context summary-hook"));
    assert.equal(await runUninstallCommand(b.root, { ...opts, yes: true }, deps(b.h)), 0);
    assert.match(fs.readFileSync(file, "utf8"), /summary-hook/);
  });

  await t.test("F-15c: the machine-local ignore rules stay while unrecognized local files remain", async () => {
    const { root, h } = await configured();
    fs.mkdirSync(path.join(root, ".poimen-local/tasks/T1"), { recursive: true }); fs.writeFileSync(path.join(root, ".poimen-local/tasks/T1/data.bin"), "x");
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true, includeData: ["local-state"] }, deps(h)), 0);
    assert.equal(fs.existsSync(path.join(root, ".poimen-local/tasks/T1/data.bin")), true);
    assert.ok(fs.readFileSync(path.join(root, ".gitignore"), "utf8").includes(".poimen-local/"));
  });

  await t.test("F-22: a workspace member's knowledge is found at knowledge/, not under the project directory", async () => {
    const root = makeRepo(); roots.push(root); spawnSync("git", ["init", "-q", "-b", "main"], { cwd: root });
    const h = makeDeps();
    assert.equal(await runConfigCommand(root, { agent: ["codex"], mode: "workspace", workspaceRole: "member", repoId: "svc", workspaceId: "ws", taskHistory: "tracked", dryRun: false, yes: true } as any, h.deps), 0);
    fs.mkdirSync(path.join(root, "knowledge"), { recursive: true }); fs.writeFileSync(path.join(root, "knowledge/index.md"), "---\nrepo_id: svc\nlayout: single\n---\n# k");
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true, includeData: ["knowledge"] }, deps(h)), 0);
    assert.equal(fs.existsSync(path.join(root, "knowledge/index.md")), false);
  });

  await t.test("N-01: a never-configured repository with foreign .x-local / .x-project directories is left untouched", async () => {
    const root = makeRepo(); roots.push(root); spawnSync("git", ["init", "-q", "-b", "main"], { cwd: root });
    for (const rel of [".cache-local/notes.md", ".cache-local/sub/data.json", ".docs-project/knowledge/a.md"]) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), "precious"); }
    const before = snapshot(root); const h = makeDeps();
    for (const includeData of [["local-state"], ["knowledge"], ["knowledge", "tasks", "configuration", "local-state"]]) {
      assert.equal(await runUninstallCommand(root, { ...opts, yes: true, includeData }, deps(h)), 0);
      assert.match(h.output.join("\n"), /not installed|not-configured/i);
      assert.deepEqual(snapshot(root), before);
    }
  });

  await t.test("N-01: a foreign directory next to proven Poimen data is not mistaken for it, and an unproven lookalike does not block", async () => {
    const { root, h } = await configured();
    fs.mkdirSync(path.join(root, ".poimen-project/knowledge"), { recursive: true }); fs.writeFileSync(path.join(root, ".poimen-project/knowledge/index.md"), "# k");
    fs.mkdirSync(path.join(root, ".cache-local"), { recursive: true }); fs.writeFileSync(path.join(root, ".cache-local/notes.md"), "mine");
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true }, deps(h)), 0);
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true, includeData: ["knowledge", "local-state"] }, deps(h)), 0);
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/knowledge/index.md")), false);
    assert.equal(fs.readFileSync(path.join(root, ".cache-local/notes.md"), "utf8"), "mine");
  });

  await t.test("N-02: in a workspace member, --include-data knowledge keeps the user's own knowledge/ files", async () => {
    const root = makeRepo(); roots.push(root); spawnSync("git", ["init", "-q", "-b", "main"], { cwd: root });
    const h = makeDeps();
    assert.equal(await runConfigCommand(root, { agent: ["codex"], mode: "workspace", workspaceRole: "member", repoId: "svc", workspaceId: "ws", taskHistory: "tracked", dryRun: false, yes: true } as any, h.deps), 0);
    const files: Record<string, string> = {
      "knowledge/team-notes.md": "# my team notes\n",
      "knowledge/index.md": "---\nrepo_id: svc\nlayout: single\nscan_mode: full\n---\n# index\n",
      "knowledge/adopted/docs/a.md": "# copy\n",
      "knowledge/plain-index.md": "---\ntitle: mine\n---\n# mine\n",
    };
    for (const [rel, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); }
    assert.equal(await runUninstallCommand(root, { ...opts, yes: true, includeData: ["knowledge"] }, deps(h)), 0);
    assert.equal(fs.readFileSync(path.join(root, "knowledge/team-notes.md"), "utf8"), files["knowledge/team-notes.md"]);
    assert.equal(fs.existsSync(path.join(root, "knowledge/plain-index.md")), true);
    assert.equal(fs.existsSync(path.join(root, "knowledge/index.md")), false);
    assert.equal(fs.existsSync(path.join(root, "knowledge/adopted/docs/a.md")), false);
  });

  await t.test("the Poimen hook entry matches the adapter template", async () => {
    const { POIMEN_SUMMARY_HOOK_ENTRY } = await import("../../src/rendering/claude-settings-renderer.js");
    const template = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../../framework/adapters/claude-code/templates/settings.json"), "utf8"));
    assert.deepEqual(template.hooks.PostToolUse, [POIMEN_SUMMARY_HOOK_ENTRY]);
  });
});
