import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { cleanup, makeDeps, makePlainDir } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runUninstallCommand } from "../../src/commands/uninstall-command.js";
import { checkIterate, setupIterate } from "../../src/iterate/setup.js";

const agents = ["codex", "claude-code", "gemini-cli"];
for (const agent of agents) {
  test(`Iterate project settings for ${agent} preserve unrelated hooks and reject drift`, t => {
    const root = makePlainDir();
    t.after(() => cleanup(root));
    const gemini = agent === "gemini-cli";
    const event = gemini ? "BeforeTool" : "PreToolUse";
    assert.equal(checkIterate(root, agent).ok, false);
    assert.deepEqual(fs.readdirSync(root), []);
    const file = path.join(root, setupIterate(root, agent).path);
    const doc = JSON.parse(fs.readFileSync(file, "utf8"));
    const group = doc.hooks[event][0];
    const hook = group.hooks[0];
    assert.equal(Object.keys(doc.hooks).length, 4);
    assert.equal(hook.timeout, gemini ? 10000 : 10);
    assert.equal(hook.command, `poimen iterate hook --agent ${agent} || exit 2`);
    if (agent === "claude-code") assert.equal(hook.onFailure, "block");
    const other = { matcher: "Edit", hooks: [{ type: "command", command: "echo user" }] };
    doc.hooks[event] = [other];
    doc.env = { PRESERVE: "yes" };
    fs.writeFileSync(file, JSON.stringify(doc));
    assert.match(checkIterate(root, agent).problems.join(), new RegExp(event));
    assert.ok(setupIterate(root, agent).changed);
    const baseline = fs.readFileSync(file, "utf8");
    assert.deepEqual(JSON.parse(baseline).hooks[event], [other, group]);
    assert.deepEqual(JSON.parse(baseline).env, doc.env);
    assert.ok(checkIterate(root, agent).ok);
    assert.equal(setupIterate(root, agent).changed, false);
    assert.equal(fs.readFileSync(file, "utf8"), baseline);
    const changes = [
      { ...group, matcher: "Bash" },
      { ...group, hooks: [{ ...hook, command: hook.command + " || true" }] },
      { ...group, hooks: [{ ...hook, async: true }] },
    ];
    for (const change of changes) {
      doc.hooks[event] = [other, change];
      const modified = JSON.stringify(doc);
      fs.writeFileSync(file, modified);
      assert.equal(checkIterate(root, agent).ok, false);
      assert.throws(() => setupIterate(root, agent), /Changed/);
      assert.equal(fs.readFileSync(file, "utf8"), modified);
    }
    if (agent !== "codex") {
      for (const disable of gemini ? [{ hooksConfig: { enabled: false } }, { hooksConfig: { disabled: [hook.name] } }] : [{ disableAllHooks: true }]) {
        fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(baseline), ...disable }));
        assert.match(checkIterate(root, agent).problems.join(), /disabled/);
        assert.throws(() => setupIterate(root, agent), /disabled/);
      }
    }
    fs.writeFileSync(file, "{");
    assert.throws(() => setupIterate(root, agent), /Invalid JSON/);
    assert.equal(fs.readFileSync(file, "utf8"), "{");
  });
}

test("Iterate refuses linked settings and directories", { skip: process.platform === "win32" }, t => {
  const root = makePlainDir();
  t.after(() => cleanup(root));
  const dir = path.join(root, ".codex");
  const other = path.join(root, "other");
  fs.mkdirSync(other);
  fs.symlinkSync(other, dir);
  assert.throws(() => setupIterate(root, "codex"), /symbolic link/);
  fs.unlinkSync(dir);
  fs.mkdirSync(dir);
  fs.symlinkSync(path.join(other, "hooks.json"), path.join(dir, "hooks.json"));
  assert.throws(() => setupIterate(root, "codex"), /symbolic link/);
  assert.deepEqual(fs.readdirSync(other), []);
});

test("Iterate CLI setup, inspection, bounded hooks and uninstall work together", async t => {
  const cwd = makePlainDir();
  t.after(() => cleanup(cwd));
  const cli = path.resolve(import.meta.dirname, "../../dist/cli.js");
  const run = (args: string[], input?: string) =>
    spawnSync(process.execPath, [cli, "iterate", ...args], { cwd, input, encoding: "utf8", timeout: 15000 });
  assert.notEqual(run(["setup", "--agent", "codex"]).status, 0);
  assert.equal(spawnSync("git", ["init", "-q", "-b", "main"], { cwd }).status, 0);
  const { deps } = makeDeps();
  assert.equal(await runConfigCommand(cwd, { agent: agents, dryRun: false, yes: true }, deps), 0);
  const files: string[] = [];
  for (const agent of agents) {
    const options = ["--agent", agent, "--json"];
    const missing = run(["check", ...options]);
    assert.equal(missing.status, 1);
    assert.equal(JSON.parse(missing.stdout).ok, false);
    const setup = run(["setup", ...options]);
    assert.equal(setup.status, 0, setup.stderr);
    assert.match(setup.stdout, /poimen setup --local/);
    assert.doesNotMatch(setup.stdout, /live probe/);
    const file = path.join(cwd, JSON.parse(setup.stdout).path);
    files.push(file);
    assert.equal(JSON.parse(run(["check", ...options]).stdout).ok, true);
    const inactive = run(["hook", "--agent", agent], JSON.stringify({
      session_id: "idle", hook_event_name: agent === "gemini-cli" ? "BeforeAgent" : "UserPromptSubmit", prompt: "hello",
    }));
    assert.equal(inactive.status, 0, inactive.stderr);
    assert.deepEqual(JSON.parse(inactive.stdout), {});
    const doc = JSON.parse(fs.readFileSync(file, "utf8"));
    doc.env = { USER_SETTING: "preserved" };
    if (agent === "codex") doc.hooks.PreToolUse[0].matcher = "Bash";
    fs.writeFileSync(file, JSON.stringify(doc));
  }
  assert.equal(run(["hook", "--agent", "codex"], "{").status, 2);
  assert.equal(run(["hook", "--agent", "codex"], "{}".padEnd(2 * 1024 * 1024 + 1)).status, 2);
  assert.notEqual(run(["probe", "--token", "invalid"]).status, 0);
  assert.match(run(["record", "--token", "invalid"]).stderr, /summary/);
  const opts = { dryRun: true, yes: true, includeData: [], json: true };
  const before = files.map(file => fs.readFileSync(file, "utf8"));
  assert.equal(await runUninstallCommand(cwd, opts, deps), 0);
  assert.deepEqual(files.map(file => fs.readFileSync(file, "utf8")), before);
  assert.equal(await runUninstallCommand(cwd, { ...opts, dryRun: false }, deps), 0);
  for (const file of files) {
    const remaining = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(remaining.env.USER_SETTING, "preserved");
    if (file.endsWith("hooks.json")) {
      assert.deepEqual(Object.keys(remaining.hooks), ["PreToolUse"]);
      assert.equal(remaining.hooks.PreToolUse[0].matcher, "Bash");
    } else assert.equal(remaining.hooks, undefined);
  }
});

test("Iterate CLI requires enabled agents and intact namespaced workflows before installing hooks", async t => {
  const cwd = makePlainDir();
  t.after(() => cleanup(cwd));
  assert.equal(spawnSync("git", ["init", "-q", "-b", "main"], { cwd }).status, 0);
  const { deps } = makeDeps();
  assert.equal(await runConfigCommand(cwd, { agent: ["codex", "gemini-cli"], namespace: "acme", dryRun: false, yes: true }, deps), 0);
  const cli = path.resolve(import.meta.dirname, "../../dist/cli.js");
  const run = (command: string, agent: string) =>
    spawnSync(process.execPath, [cli, "iterate", command, "--agent", agent, "--json"], { cwd, encoding: "utf8", timeout: 15000 });
  function blocked(agent: string, hint: RegExp) {
    const setup = run("setup", agent);
    assert.notEqual(setup.status, 0);
    assert.match(setup.stderr, hint);
    const check = run("check", agent);
    assert.equal(check.status, 1);
    assert.match(JSON.parse(check.stdout).problems.join(), hint);
  }
  blocked("claude-code", /poimen agent add claude-code/);
  const project = path.join(cwd, ".acme-project/project.yaml");
  const original = fs.readFileSync(project, "utf8");
  fs.writeFileSync(project, original.replace(/(codex:\s+enabled:) true/, "$1 false"));
  blocked("codex", /poimen agent add codex/);
  fs.writeFileSync(project, original);
  const contract = path.join(cwd, ".acme/workflows/iterate.md");
  fs.renameSync(contract, contract + ".old");
  blocked("codex", /poimen upgrade/);
  assert.equal(fs.existsSync(path.join(cwd, ".codex/hooks.json")), false);
  fs.renameSync(contract + ".old", contract);
  const setup = run("setup", "gemini-cli");
  assert.equal(setup.status, 0, setup.stderr);
  assert.equal(run("check", "gemini-cli").status, 0);
  const command = path.join(cwd, ".gemini/commands/acme-iterate.toml");
  fs.writeFileSync(command, "prompt = 'changed'");
  blocked("gemini-cli", /poimen upgrade/);
  const skill = path.join(cwd, ".agents/skills/acme-iterate/SKILL.md");
  fs.renameSync(skill, skill + ".old");
  if (process.platform !== "win32") fs.symlinkSync(skill + ".old", skill);
  blocked("codex", /poimen upgrade/);
});
