import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, it } from "../test-api.js";
import { cleanup, makeRepo } from "../helpers.js";
import { loadAdapterDescriptor, loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { planAdapterFiles } from "../../src/materialization/adapter-materializer.js";
import { renderTextTemplate } from "../../src/rendering/adapter-settings-renderer.js";
import { setupIterate } from "../../src/iterate/setup.js";
import { runIterateAction, runIterateHook } from "../../src/iterate/runtime.js";
import { KNOWLEDGE_CATEGORIES } from "../../src/knowledge/validator.js";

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
  write(".gitignore", ".acme-local/\n");
  write(".acme-project/guardrails.md", "Preserve accessibility.");
  write(".acme-project/project.yaml", JSON.stringify({ ai_agents: { [agent]: { enabled: true } }, profiles: { enabled: [] } }));
  const ctx = loadFramework();
  const ns = buildNamespaceContext("acme");
  write(".acme/workflows/iterate.md", renderTextTemplate(ctx, ns, ctx.workflowCatalog.iterate!.contract));
  for (const entry of planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, agent))) {
    if (entry.path.includes("acme-iterate") && entry.desiredContent) write(entry.path, entry.desiredContent);
  }
  const knowledge = ".acme-project/knowledge/";
  const meta = (extra = "") => "---\n" + extra + "status: draft\ntrust: draft\nowner: team\ntopic_triggers: [refunds]\npath_triggers: ['src/**']\nlast_validated: 2026-07-31\nevidence: [source]\n---\n";
  const coverage = KNOWLEDGE_CATEGORIES.map(category => "  - category: " + category + "\n    status: covered").join("\n");
  const links = KNOWLEDGE_CATEGORIES.map(category => "- [doc](" + category + "/main.md)").join("\n");
  write(knowledge + "index.md", meta("layout: repo-feature-oriented\nrepo_id: api\nscan_mode: full\ncoverage: complete\ncategory_coverage:\n" + coverage + "\n") + "# Index\n" + links);
  for (const file of ["overview", "architecture"]) write(knowledge + "system/" + file + ".md", meta() + "# System");
  for (const category of KNOWLEDGE_CATEGORIES) {
    write(knowledge + category + "/main.md", meta("feature: main-" + category + "\ncategory: " + category + "\n") + "# Refunds\nUse ledger entries.");
  }
  setupIterate(root, agent);
  const gemini = agent === "gemini-cli";
  const hook = (hook_event_name: string, data: object = {}) =>
    runIterateHook(root, agent, JSON.stringify({ session_id: "native/session", hook_event_name, ...data }));
  const prompt = (text: string) => hook(gemini ? "BeforeAgent" : "UserPromptSubmit", { prompt: text });
  const shell = (command: string, session_id = "native/session") => ({ session_id, tool_name: gemini ? "run_shell_command" : "Bash", tool_input: { command } });
  const before = (command: string, session?: string) => hook(gemini ? "BeforeTool" : "PreToolUse", shell(command, session));
  const after = (command: string) => hook(gemini ? "AfterTool" : "PostToolUse", shell(command));
  const start = (text = "$acme-iterate refunds") => {
    const result = prompt(text);
    assert.equal(result.code, 0, result.stderr);
    const context = JSON.parse(result.stdout!).hookSpecificOutput.additionalContext;
    assert.match(context, /Preserve accessibility/);
    assert.match(context, /PG-001/);
    assert.match(context, /Draft knowledge/);
    assert.match(context, /Use ledger entries|No knowledge triggers matched/);
    const command = context.match(/poimen iterate probe --token [0-9a-f]+/)[0];
    return { context, command, token: command.split(" ").pop() };
  };
  return { root, hook, write, prompt, before, after, start };
}

describe("Iterate runtime", () => {
  it.each(["codex", "claude-code", "gemini-cli"])("requires explicit activation and a live probe every turn on %s", agent => {
    const { root, hook, write, prompt, before, after, start } = fixture(agent);
    const gemini = agent === "gemini-cli";
    for (const text of ["Discuss $acme-iterate", "$poimen-iterate", "/acme-iterate-example", "normal"]) assert.equal(prompt(text).stdout, "{}");
    assert.equal(before("git push").code, 0);
    assert.equal(fs.existsSync(path.join(root, ".acme-local")), false);
    write("src/existing.ts", "human edit");
    const { token, command } = start(agent === "codex" ? "$acme-iterate refunds" : "/acme-iterate refunds");
    assert.throws(() => runIterateAction(root, "probe", token), /pre-tool/);
    assert.equal(before(command + " && touch x").code, 2);
    assert.equal(before(command, "different").code, 0);
    assert.throws(() => runIterateAction(root, "probe", token), /pre-tool/);
    assert.equal(before(command).code, 0);
    assert.equal(before("touch src/file.ts").code, 2);
    runIterateAction(root, "probe", token);
    after(command);
    assert.throws(() => runIterateAction(root, "probe", token), /pre-tool/);
    assert.equal(before("git push").code, 2);
    for (const command of ["npm test 2>&1 | tail -20", "echo warning >&2"]) {
      assert.equal(before(command).code, 0);
      assert.equal(after(command).code, 0);
    }
    assert.equal(before("npm test >results.log 2>&1").code, 2);
    assert.equal(before("echo x > src/file.ts").code, 2);
    runIterateAction(root, "status", token, { paths: ["src/file.ts"] });
    assert.equal(before("touch src/file.ts").code, 0);
    write("src/file.ts", "new");
    assert.equal(after("touch src/file.ts").code, 0);
    const finish = hook(gemini ? "AfterAgent" : "Stop");
    assert.equal(JSON.parse(finish.stdout!).decision, gemini ? "deny" : "block");
    const next = start("another change");
    assert.match(next.context, /src\/file\.ts/);
    assert.doesNotMatch(next.context, /src\/existing\.ts/);
    assert.throws(() => runIterateAction(root, "probe", token), /expired/);
    assert.equal(before(command).code, 2);
    assert.equal(before(next.command).code, 0);
    runIterateAction(root, "probe", next.token);
    assert.throws(() => runIterateAction(root, "end", next.token), /pending/);
    assert.throws(() => runIterateAction(root, "record", next.token, { summary: "change" }), /verification/);
    runIterateAction(root, "record", next.token, { summary: "change", verification: "passed", knowledge: "Use ledger" });
    assert.throws(() => runIterateAction(root, "end", next.token), /review/);
    assert.equal(hook(gemini ? "AfterAgent" : "Stop").stdout, "{}");
    const final = start("end session");
    assert.match(final.context, /Use ledger/);
    before(final.command);
    runIterateAction(root, "probe", final.token);
    const ended = runIterateAction(root, "end", final.token, { review: "No findings" });
    assert.match(JSON.stringify(ended), /Use ledger/);
    assert.equal(before("echo hi").code, 2);
    assert.equal(prompt("normal").stdout, "{}");
    start();
    const journal = path.join(root, (ended as { journal: string }).journal);
    assert.match(fs.readFileSync(journal, "utf8"), /No findings/);
    assert.equal(fs.readFileSync(path.join(root, "src/existing.ts"), "utf8"), "human edit");
  });

  it("detects registration drift before work and rejects protected paths", () => {
    const { root, hook, write, prompt, start, before } = fixture();
    const { token, command } = start("POIMEN_ITERATE_START confidential-prompt");
    before(command);
    runIterateAction(root, "probe", token);
    const patch = (file: string) => hook("PreToolUse", { tool_name: "apply_patch", tool_input: { input: "*** Update File: " + file } });
    for (const file of ["../outside", ".acme-project/guardrails.md", ".env", ".codex/hooks.json"]) assert.equal(patch(file).code, 2);
    assert.equal(patch("src/code.ts").code, 2);
    runIterateAction(root, "status", token, { paths: ["src/code.ts"] });
    assert.equal(patch("src/code.ts").code, 0);
    const state = fs.readFileSync(path.join(root, ".acme-local/iterate", token.slice(0, 64) + ".json"), "utf8");
    assert.doesNotMatch(state, /confidential-prompt|native\/session/);
    write(".codex/hooks.json", "{}");
    assert.equal(before("touch example").code, 2);
    assert.equal(prompt("continue").code, 2);
  });

  it("stops for missing knowledge, unignored state or linked state directories", () => {
    const { root, prompt, write } = fixture();
    write(".gitignore", "");
    assert.match(prompt("$acme-iterate changes").stderr!, /Git-ignored/);
    fs.symlinkSync(root, path.join(root, ".acme-local"));
    assert.equal(prompt("$acme-iterate changes").code, 2);
    fs.unlinkSync(path.join(root, ".acme-local"));
    fs.unlinkSync(path.join(root, ".acme-project/knowledge/index.md"));
    assert.match(prompt("$acme-iterate changes").stderr!, /acme-knowledge --here/);
  });
});

describe("Iterate change evidence", () => {
  it("pauses unmatched changes and carries them into recovery without trusting prior probe evidence", () => {
    const { root, start, before, after, write } = fixture();
    const { token, command } = start();
    before(command);
    runIterateAction(root, "probe", token);
    after(command);
    write("lost.ts", "change");
    assert.match(after("touch lost.ts").stderr!, /Unverified/);
    assert.equal(before("touch more.ts").code, 2);
    assert.throws(() => runIterateAction(root, "record", token, { summary: "change", verification: "checked" }), /Unverified/);
    const retry = start("resume");
    assert.match(retry.context, /lost\.ts/);
    assert.match(retry.context, /coverage was interrupted/);
    assert.equal(before("touch more.ts").code, 2);
  });

  it("tracks a direct edit to an ignored file without retaining its content", () => {
    const { root, start, before, hook, write } = fixture("claude-code");
    write(".gitignore", ".acme-local/\nscratch/\n");
    const { token, command } = start();
    before(command);
    runIterateAction(root, "probe", token);
    const event = { tool_name: "Write", tool_input: { file_path: path.join(root, "scratch/example.ts"), content: "private snippet" } };
    assert.equal(hook("PreToolUse", event).code, 2);
    runIterateAction(root, "status", token, { paths: ["scratch/example.ts"] });
    assert.equal(hook("PreToolUse", event).code, 0);
    write("scratch/example.ts", "private snippet");
    assert.equal(hook("PostToolUse", event).code, 0);
    const status = JSON.stringify(runIterateAction(root, "status", token, { paths: ["scratch/example.ts"], topics: ["refunds"] }));
    assert.match(status, /scratch\/example\.ts/);
    assert.doesNotMatch(status, /private snippet/);
    assert.throws(() => runIterateAction(root, "end", token), /pending/);
  });

  it("rechecks knowledge and project guardrails at probe time", () => {
    const { root, start, before, write } = fixture();
    const { token, command } = start();
    before(command);
    write(".acme-project/guardrails.md", "Policy changed.");
    assert.throws(() => runIterateAction(root, "probe", token), /Context changed/);
    assert.equal(before("touch src/file.ts").code, 2);
  });

  it("requires a request on the first line, even after native expansion", () => {
    const { root, prompt } = fixture("gemini-cli");
    for (const text of ["/acme-iterate", "$acme-iterate ", "POIMEN_ITERATE_START \nInstructions"]) assert.equal(prompt(text).code, 2);
    assert.equal(fs.existsSync(path.join(root, ".acme-local")), false);
  });

  it("blocks lifecycle commands, obvious external writes and aliases to protected paths", () => {
    const { root, start, before, hook } = fixture();
    fs.symlinkSync(path.join(root, ".acme-project"), path.join(root, "alias"));
    const { token, command } = start();
    before(command);
    runIterateAction(root, "probe", token);
    assert.equal(before("cat .acme-project/project.yaml .agents/skills/acme-iterate/SKILL.md").code, 0);
    assert.equal(before("cat .acme-project/project.yaml && echo hi").code, 2);
    assert.equal(hook("PreToolUse", { tool_name: "Bash", tool_input: { command: "echo hi", workdir: "/tmp" } }).code, 2);
    for (const command of ["git -C . push", "git switch main", "poimen knowledge approve-adopted", "poimen knowledge revoke-adopted",
      "poimen context phase-start", "poimen task branch", "touch /tmp/outside", "echo unsafe > alias/file", "touch ../outside"]) {
      assert.equal(before(command).code, 2, command);
    }
    for (const tool_name of ["Read", "read_file", "read_many_files"]) {
      assert.equal(hook("PreToolUse", { tool_name, tool_input: { paths: [".env"] } }).code, 2);
    }
    assert.throws(() => runIterateAction(root, "status", token, { paths: ["alias/guardrails.md"] }), /symbolic link/);
    assert.equal(before("poimen iterate record --token " + token + ' --summary "No deploy" --verification "checked"').code, 0);
  });
});

it("rejects stale index metadata even when indexed files are still draft", () => {
  const { root, write, prompt } = fixture();
  for (const name of ["index.md", "system/overview.md"]) {
    const file = ".acme-project/knowledge/" + name;
    write(file, fs.readFileSync(path.join(root, file), "utf8").replaceAll(": draft", ": stale"));
  }
  assert.match(prompt("$acme-iterate changes").stderr!, /acme-knowledge --here/);
});

it("requires context for both sides of a move and clears reviewed targets on follow-ups", () => {
  const { root, hook, start, before } = fixture();
  const move = () => hook("PreToolUse", { tool_name: "apply_patch", tool_input: {
    patch: "*** Begin Patch\n*** Update File: src/from.ts\n*** Move to: src/to.ts\n*** End Patch",
  } });
  const { command, token } = start();
  before(command);
  runIterateAction(root, "probe", token);
  runIterateAction(root, "status", token, { paths: ["src/from.ts"] });
  assert.equal(move().code, 2);
  runIterateAction(root, "status", token, { paths: ["src/to.ts"] });
  assert.equal(move().code, 0);
  const next = start("try again");
  before(next.command);
  runIterateAction(root, "probe", next.token);
  assert.equal(move().code, 2);
});

it("refuses fallback activation for disabled or damaged installations", () => {
  const { prompt, write } = fixture();
  write(".acme/workflows/iterate.md", "changed");
  assert.equal(prompt("POIMEN_ITERATE_START refunds").code, 2);
  write(".acme-project/project.yaml", "ai_agents: { codex: { enabled: false } }");
  assert.match(prompt("POIMEN_ITERATE_START refunds").stderr!, /Enable codex/);
});

it("warns when no facts match or the refresh record cannot establish freshness", () => {
  const { write, start } = fixture();
  write(".acme-local/knowledge-refresh/api.json", "{");
  const { context } = start("$acme-iterate typography");
  assert.match(context, /Source freshness unverified/);
  assert.match(context, /No knowledge triggers matched/);
  assert.doesNotMatch(context, /Use ledger entries/);
});
