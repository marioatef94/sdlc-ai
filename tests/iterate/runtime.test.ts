import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, it } from "../test-api.js";
import { cleanup, makeRepo } from "../helpers.js";
import { runIterateAction, runIterateHook } from "../../src/iterate/runtime.js";
import { sha256 } from "../../src/utils/hashing.js";
import { checkedPath } from "../../src/iterate/tools.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) cleanup(roots.pop()!); });

function fixture(agent = "codex") {
  const root = fs.realpathSync(makeRepo());
  roots.push(root);
  function write(file: string, text: string) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  write(".acme/manifest.yaml", `schema_version: 1
engine: { id: poimen }
namespace: { id: acme }
paths: { runtime: .acme, project: .acme-project, local: .acme-local }
identity: { mode: standalone, repo: { id: api } }
`);
  write(".acme-project/project.yaml", "ai_agents: {}");
  write(".gitignore", ".acme-local/\n");
  const gemini = agent === "gemini-cli";
  const id = "native/session";
  const key = sha256(JSON.stringify([root, agent, id]));
  const token = key + "a".repeat(32);
  function legacy(finished = false) {
    write(".acme-local/iterate/" + key + ".json", JSON.stringify({
      agent, token, turn: 2, ready: true, observedAt: Date.now(), finished, inFlight: finished ? [] : ["old-tool"],
      targets: {}, reviewed: ["src/app.ts"], revision: "old", snapshot: {}, pending: finished ? [] : ["src/app.ts"],
      changed: true, notes: [{ turn: 1, paths: ["src/login.ts"], summary: "Added login", verification: "Inspection", knowledge: "Draft login" }],
    }));
  }
  function event(name: string, extra: object = {}) {
    return runIterateHook(root, agent, JSON.stringify({ session_id: id, hook_event_name: name, ...extra }));
  }
  const prompt = (text: string) => event(gemini ? "BeforeAgent" : "UserPromptSubmit", { prompt: text });
  const before = (tool_name: string, tool_input: unknown, session_id = id) =>
    event(gemini ? "BeforeTool" : "PreToolUse", { tool_name, tool_input, session_id });
  const shell = (command: string) => before(gemini ? "run_shell_command" : "Bash", { command });
  const finish = () => event(gemini ? "AfterAgent" : "Stop");
  function context(text: string) {
    const response = prompt(text);
    assert.equal(response.code, 0, response.stderr);
    return JSON.parse(response.stdout!).hookSpecificOutput.additionalContext as string;
  }
  return { root, write, legacy, token, prompt, before, shell, finish, context };
}

describe("Legacy Iterate migration", () => {
  const agents = ["codex", "claude-code", "gemini-cli"];
  it.each(agents)("redirects only an explicit invocation and blocks every tool during handoff on %s", agent => {
    const { root, prompt, before, shell, finish, context } = fixture(agent);
    for (const text of ["Discuss $acme-iterate", "$poimen-iterate", "/acme-iterate-example", "normal"]) {
      assert.equal(prompt(text).stdout, "{}");
    }
    assert.equal(shell("echo hello").code, 0);
    assert.equal(fs.existsSync(path.join(root, ".acme-local")), false);
    const start = agent === "codex" ? "$acme-iterate" : agent === "gemini-cli" ? "POIMEN_ITERATE_START" : "/acme-iterate";
    const redirect = context(start + " login");
    assert.match(redirect, /poimen setup --local/);
    assert.match(redirect, /poimen launch --workflow iterate/);
    assert.doesNotMatch(redirect, /probe|--token/);
    assert.equal(before("Bash", { command: "echo unrelated" }, "unrelated").code, 0);
    for (const command of ["echo hi", "npm test", "poimen iterate probe --token x", "touch src/app.ts"]) {
      assert.equal(shell(command).code, 2);
    }
    for (const name of ["Write", "Edit", "apply_patch", "replace", "write_file", "unknown"]) {
      assert.equal(before(name, { path: "src/app.ts" }).code, 2);
    }
    assert.equal(finish().stdout, "{}");
    assert.equal(shell("echo hi").code, 2);
    assert.equal(prompt("ordinary request").stdout, "{}");
    assert.equal(shell("echo hi").code, 0);
  });

  it.each(agents)("revokes a saved probe and preserves unresolved work through reviewed exit on %s", agent => {
    const { root, write, token, legacy, before, shell, context, prompt } = fixture(agent);
    legacy();
    write(".acme-project/knowledge/index.md", "invalid");
    write("src/app.ts", "human work");
    assert.equal(before("apply_patch", { input: "*** Update File: src/app.ts" }).code, 2);
    assert.equal(shell("echo hi").code, 2);
    assert.throws(() => runIterateAction(root, "probe", token), /cannot authorize/);
    assert.throws(() => runIterateAction(root, "record", token), /cannot authorize/);
    const paused = context("continue");
    assert.match(paused, /paused/);
    const current = paused.match(/--token ([0-9a-f]{96})/)![1]!;
    assert.throws(() => runIterateAction(root, "status", token), /expired/);
    assert.equal(shell("poimen iterate status --token " + current).code, 2);
    const status = runIterateAction(root, "status", current);
    assert.match(JSON.stringify(status), /Draft login/);
    assert.match(JSON.stringify(status), /src\/app.ts/);
    assert.throws(() => runIterateAction(root, "end", current, { review: "No request" }), /End Iterate/);
    const exit = context("End Iterate").match(/iterate end --token ([0-9a-f]{96})/)![1]!;
    assert.equal(shell("poimen iterate end --token " + exit + ' --review "ok"').code, 2);
    assert.throws(() => runIterateAction(root, "end", exit), /review/);
    assert.throws(() => runIterateAction(root, "end", exit, { review: "token=secret" }), /credentials/);
    const result = runIterateAction(root, "end", exit, { review: "Still unverified" }) as { journal: string };
    const archive = JSON.parse(fs.readFileSync(path.join(root, result.journal), "utf8"));
    assert.deepEqual(archive.pending, ["src/app.ts"]);
    assert.equal(archive.notes[0].knowledge, "Draft login");
    assert.equal(archive.token, "");
    assert.equal(archive.review, "Still unverified");
    assert.equal(fs.readFileSync(path.join(root, "src/app.ts"), "utf8"), "human work");
    assert.equal(shell("echo hi").code, 2);
    assert.equal(prompt("ordinary request").stdout, "{}");
    assert.equal(shell("echo hi").code, 0);
  });

  it("allows a clean pre-upgrade turn to exit even with stale knowledge", () => {
    const { root, context, legacy, write } = fixture();
    legacy(true);
    write(".acme-project/knowledge/index.md", "status: stale");
    const exit = context("End Iterate").match(/iterate end --token ([0-9a-f]{96})/)![1]!;
    const result = runIterateAction(root, "end", exit, { review: "No unresolved paths" });
    assert.match(JSON.stringify(result), /"status":"ended"/);
  });

  it("refuses unignored or linked state and unsafe checkout paths", () => {
    const { root, write, prompt } = fixture();
    write(".gitignore", "");
    assert.match(prompt("$acme-iterate changes").stderr!, /Git-ignored/);
    fs.symlinkSync(root, path.join(root, ".acme-local"));
    assert.equal(prompt("$acme-iterate changes").code, 2);
    const ns = buildNamespaceContext("acme");
    fs.symlinkSync(root, path.join(root, "alias"));
    for (const file of ["../outside", ".acme-project/guardrails.md", ".env", ".codex/hooks.json", "alias/file"]) {
      assert.throws(() => checkedPath(root, ns, file));
    }
  });
});
