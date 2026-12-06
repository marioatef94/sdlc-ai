import test from "node:test";
import assert from "node:assert/strict";
import { forcedModelPresent, getAdapter, isPortableSkillAdapter, nativeWorkerDefinitionCandidates, nativeWorkerDefinitionPath, registeredAdapterIds } from "../../src/adapters/registry.js";
import { prepareNativeDispatch } from "../../src/models/native-dispatch.js";

const ready = { toolAvailable: true, modelParameterSupported: true, canNest: true, versionSupported: true };
const decision = (agent: string, capability = "balanced-engineering") => ({ status: "configured", agent, worker: "lifecycle-phase-executor", requested_model: "m-1", capability }) as any;

test("adapter registry", async (t) => {
  await t.test("registers all supported adapters", () => {
    assert.deepEqual(registeredAdapterIds().sort(), ["antigravity-cli", "claude-code", "codex", "gemini-cli", "github-copilot"]);
    assert.equal(isPortableSkillAdapter("claude-code"), false);
    assert.equal(isPortableSkillAdapter("codex"), true);
    assert.equal(getAdapter("unknown"), undefined);
  });
  await t.test("resolves native worker definition paths", () => {
    assert.equal(nativeWorkerDefinitionPath("codex", "w"), ".codex/agents/w.toml");
    assert.equal(nativeWorkerDefinitionPath("claude-code", "w"), ".claude/agents/core/w.md");
    assert.equal(nativeWorkerDefinitionPath("antigravity-cli", "w"), undefined);
    assert.deepEqual(nativeWorkerDefinitionCandidates("claude-code", "w"), [".claude/agents/core/w.md", ".claude/agents/integrations/w.md"]);
  });
  await t.test("forced model env is claude-only", () => {
    // The per-invocation model parameter wins over CLAUDE_CODE_SUBAGENT_MODEL unless the FORCE variable is also set.
    assert.equal(forcedModelPresent("claude-code", { CLAUDE_CODE_SUBAGENT_MODEL: "x" }), false);
    assert.equal(forcedModelPresent("claude-code", { CLAUDE_CODE_SUBAGENT_MODEL: "x", CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1" }), true);
    assert.equal(forcedModelPresent("claude-code", { CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1" }), false, "N-08: FORCE without a model forces nothing");
    assert.equal(forcedModelPresent("claude-code", { CLAUDE_CODE_SUBAGENT_MODEL: "x", CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "0" }), false);
    assert.equal(forcedModelPresent("codex", { CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1" }), false);
  });
  await t.test("native dispatch is adapter-specific and unsupported adapters block", () => {
    const codex = prepareNativeDispatch(decision("codex", "fast-bounded-worker"), "p", { ...ready, effortParameterSupported: true });
    assert.equal(codex.tool, "spawn_agent");
    assert.equal(codex.parameters.reasoning_effort, "low");
    const claude = prepareNativeDispatch(decision("claude-code"), "p", ready);
    assert.equal(claude.tool, "Agent");
    assert.equal(claude.parameters.subagent_type, "lifecycle-phase-executor");
    const without = prepareNativeDispatch(decision("codex", "fast-bounded-worker"), "p", { ...ready, agentTypeParameterSupported: false });
    assert.equal("agent_type" in without.parameters, false);
    assert.equal(without.parameters.model, "m-1");
    assert.ok(codex.parameters.agent_type);
    assert.ok(codex.notes.some((note: string) => /agent_type/.test(note)));
    assert.equal("notes" in prepareNativeDispatch({ ...decision("claude-code"), requested_model: "sonnet" }, "p", ready), false);
    const fullId = prepareNativeDispatch({ ...decision("claude-code"), requested_model: "claude-sonnet-4-5-20250929" }, "p", ready);
    assert.equal(fullId.status, "ready");
    assert.ok(fullId.notes.some((note: string) => /aliases only/.test(note)));
    assert.equal(prepareNativeDispatch(decision("gemini-cli"), "p", ready).status, "blocked");
    assert.equal(prepareNativeDispatch(decision("codex"), "p", { ...ready, definitionEffort: "high" }).status, "blocked");
    assert.equal(prepareNativeDispatch(decision("claude-code"), "p", { ...ready, definitionEffort: "high" }).status, "ready");
  });
});

test("registry consistency", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { FILE_PLANNERS } = await import("../../src/materialization/adapter-materializer.js");
  const dir = path.join(process.cwd(), "framework", "adapters");
  const catalogIds = fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  assert.deepEqual(registeredAdapterIds().sort(), catalogIds);
  assert.deepEqual(Object.keys(FILE_PLANNERS).sort(), catalogIds);
  assert.equal(getAdapter("claude-code")?.commandSurface?.prefix, "/");
  assert.ok(getAdapter("claude-code")?.documentedModelAliases?.includes("sonnet"));
});
