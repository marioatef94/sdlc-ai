import test from "node:test";
import assert from "node:assert/strict";
import { resolveRouting } from "../../src/models/routing.js";
import { prepareNativeDispatch } from "../../src/models/native-dispatch.js";
import { nativeWorkerDefinitionPath } from "../../src/adapters/registry.js";
import { capabilityProfiles } from "../../src/models/configuration.js";

const mapped = () => ({ installed: true, available: true, verification_status: "passed",
  model_mapping: Object.fromEntries(capabilityProfiles.map(c => [c, `m-${c}`])),
  model_mapping_verification: Object.fromEntries(capabilityProfiles.map(c => [c, { status: "passed", verified_at: "2026-10-04T00:00:00Z" }])) });
const project = { ai_agents: { "gemini-cli": { enabled: true }, codex: { enabled: true } } };
const workers = { "lifecycle-phase-executor": { allowed_phases: ["implementation", "plan"], default_capability: "balanced-engineering" } };
const ready = { toolAvailable: true, modelParameterSupported: true, canNest: true, versionSupported: true };

test("routing policy is agent-neutral and never assumes native dispatch", async (t) => {
  await t.test("different phases select different configured models for any adapter", () => {
    const local = { agents: { "gemini-cli": mapped() } };
    const plan = resolveRouting({ agent: "gemini-cli", phase: "plan" }, project, local, workers);
    const impl = resolveRouting({ agent: "gemini-cli", phase: "implementation" }, project, local, workers);
    assert.equal(plan.status, "configured"); assert.equal(impl.status, "configured");
    assert.equal(plan.requested_model, `m-${plan.capability}`);
    assert.equal(impl.requested_model, `m-${impl.capability}`);
  });
  await t.test("Gemini CLI resolves its own worker path, not Claude's", () => {
    assert.equal(nativeWorkerDefinitionPath("gemini-cli", "lifecycle-phase-executor"), ".gemini/agents/lifecycle-phase-executor.md");
  });
  await t.test("configured Gemini routing is blocked at native dispatch rather than falsely reported", () => {
    const d = resolveRouting({ agent: "gemini-cli", phase: "implementation" }, project, { agents: { "gemini-cli": mapped() } }, workers);
    const dispatch = prepareNativeDispatch(d, "p", ready);
    assert.equal(dispatch.status, "blocked");
    assert.match(dispatch.recovery, /unsupported/);
  });
  await t.test("high-risk signals recommend escalation; unverified or missing mappings block; empty uses compatibility", () => {
    const local = { agents: { codex: mapped() } };
    const esc = resolveRouting({ agent: "codex", phase: "implementation", signals: { highRisk: true } }, project, local, workers);
    assert.equal(esc.escalation_recommendation !== null, true);
    assert.equal(esc.capability === "balanced-engineering", true); // recommendation never self-applies
    const unverified = mapped(); (unverified.model_mapping_verification as any)["balanced-engineering"] = { status: "pending" };
    assert.equal(resolveRouting({ agent: "codex", phase: "implementation" }, project, { agents: { codex: unverified } }, workers).status, "blocked");
    const missing = mapped(); delete (missing.model_mapping as any)["balanced-engineering"];
    assert.equal(resolveRouting({ agent: "codex", phase: "implementation" }, project, { agents: { codex: missing } }, workers).status, "blocked");
    const none = { ...mapped(), model_mapping: {} };
    assert.equal(resolveRouting({ agent: "codex", phase: "implementation" }, project, { agents: { codex: none } }, workers).status, "compatibility");
  });
});
