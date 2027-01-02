import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse } from "yaml";
import { assertModelIdentifier } from "../../src/models/configuration.js";
import { canonicalPhase, phaseCapabilities, resolveRouting, finishRouting } from "../../src/models/routing.js";
import { prepareNativeDispatch } from "../../src/models/native-dispatch.js";
import { resolveTaskRouting, recordTaskRouting } from "../../src/models/runtime.js";
import { runContextResolveCommand } from "../../src/commands/context-command.js";
import { renderCodexWorker } from "../../src/rendering/codex-worker-renderer.js";
import { renderClaudeWorker } from "../../src/rendering/claude-worker-renderer.js";
import { renderPortableSkill } from "../../src/rendering/portable-skill-renderer.js";
import { renderClaudeSkill } from "../../src/rendering/claude-workflow-renderer.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { cleanup } from "../helpers.js";
import { ctx, project, state, local, dirs, fixture } from "./routing-fixture.js";

const route = (agent = "codex", phase = "implementation", worker?: string, l = local()) => resolveRouting({ agent, phase, worker }, project, l, ctx.workerCatalog);
const prerequisites = { toolAvailable: true, modelParameterSupported: true, canNest: true, versionSupported: true };
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

describe("capability routing policy and native boundaries", () => {
  it("covers phases and canonical review/readiness aliases", () => {
    for (const phase of ["requirements", "analysis", "clarification", "implementation", "testing", "tasks"]) assert.equal(route("codex", phase).capability, "balanced-engineering");
    for (const phase of ["plan", "reviewer", "review", "ai_review", "readiness-validation"]) assert.equal(route("codex", phase).capability, "deep-reasoning");
    assert.equal(canonicalPhase("ai_review"), "reviewer");
    assert.equal(Object.keys(phaseCapabilities).length, 8);
  });
  it("uses catalog workers and phase executor policy without reducing independence", () => {
    assert.equal(route("codex", "plan", "readiness-validator").capability, "deep-reasoning");
    assert.equal(route("codex", "reviewer", "independent-reviewer").capability, "deep-reasoning");
    assert.equal(route("codex", "implementation", "evidence-runner").capability, "fast-bounded-worker");
    assert.equal(route("codex", "plan", "lifecycle-phase-executor").capability, "deep-reasoning");
    assert.equal(route("codex", "implementation", "independent-reviewer").status, "blocked");
  });
  it("uses only active-agent mappings and blocks unavailable or disabled agents", () => {
    const l = local(); l.agents["claude-code"].model_mapping["balanced-engineering"] = "other-agent-model";
    assert.equal(route("claude-code", "implementation", undefined, l).requested_model, "other-agent-model");
    l.agents.codex.available = false;
    assert.equal(route("codex", "implementation", undefined, l).status, "blocked");
    assert.equal(resolveRouting({ agent: "codex", phase: "plan" }, { ai_agents: {} }, l, ctx.workerCatalog).status, "blocked");
  });
  it("warns for empty mappings and strictly blocks partial/blank/pending/failed values", () => {
    const l: any = local(); l.agents.codex.model_mapping = {};
    assert.equal(route("codex", "implementation", undefined, l).status, "compatibility");
    assert.match(route("codex", "implementation", undefined, l).diagnostics.join(), /inheritance/);
    for (const value of [undefined, " "]) {
      l.agents.codex.model_mapping = { "deep-reasoning": "deep", "balanced-engineering": value };
      assert.equal(route("codex", "implementation", undefined, l).status, "blocked");
    }
    l.agents.codex = state();
    for (const status of ["pending", "failed"]) {
      l.agents.codex.model_mapping_verification["balanced-engineering"].status = status;
      assert.equal(route("codex", "implementation", undefined, l).status, "blocked");
    }
  });
  it("rejects invalid identifiers and credentials without including values in recovery", () => {
    for (const value of ["token=PLACEHOLDER", "password:PLACEHOLDER", "Authorization:BearerPLACEHOLDER", "sk-privatecredential", "model\nsecret", ""]) assert.throws(() => assertModelIdentifier(value));
    assert.doesNotThrow(() => assertModelIdentifier("vendor/model-v1[1m]"));
    const l = local(); l.agents.codex.model_mapping["deep-reasoning"] = "sk-privatecredential";
    const result = route("codex", "plan", undefined, l);
    assert.equal(result.status, "blocked"); assert.equal(result.requested_model, null);
  });
  it("recommends bounded escalation, requires acceptance and cannot lower capability", () => {
    const resolve = (signals: any) => resolveRouting({ agent: "codex", phase: "implementation", signals }, project, local(), ctx.workerCatalog);
    assert.equal(resolve({ repeatedFailure: true }).capability, "balanced-engineering");
    assert.equal(resolve({ repeatedFailure: true }).escalation_recommendation, "deep-reasoning");
    assert.equal(resolve({ repeatedFailure: true, escalationAccepted: true }).capability, "deep-reasoning");
    assert.equal(resolve({ architectural: true, escalationAccepted: true }).capability, "deep-reasoning");
    for(const [capability,expected] of [["fast-bounded-worker","balanced-engineering"],["balanced-engineering","deep-reasoning"],["deep-reasoning","frontier-long-horizon"],["frontier-long-horizon","frontier-long-horizon"]] as const) {const d=resolveRouting({agent:"codex",phase:"implementation",capability,signals:{repeatedFailure:true,escalationAccepted:true}},project,local(),ctx.workerCatalog);assert.equal(d.capability,expected);}
    const l=local();delete (l.agents.codex.model_mapping as any)["deep-reasoning"];const missing=resolveRouting({agent:"codex",phase:"implementation",signals:{repeatedFailure:true,escalationAccepted:true}},project,l,ctx.workerCatalog);assert.equal(missing.status,"blocked");assert.equal(missing.requested_model,null);
    for (const capability of ["deep-reasoning", "frontier-long-horizon"] as const) assert.equal(resolveRouting({agent:"codex",phase:"review",capability,signals:{highRisk:true,escalationAccepted:true}},project,local(),ctx.workerCatalog).capability,capability);
  });
  it("prepares exact native calls and blocks unsupported/conflicting prerequisites", () => {
    const codex = prepareNativeDispatch(route(), "bounded envelope", prerequisites);
    assert.equal(codex.tool, "spawn_agent"); assert.equal(codex.parameters.model, "local-balanced-engineering"); assert.equal(codex.parameters.fork_turns, "none");
    assert.equal(codex.parameters.agent_type, "lifecycle_phase_executor");
    assert.equal(prepareNativeDispatch(route(), "prompt", { ...prerequisites, effortParameterSupported: true }).parameters.reasoning_effort, "medium");
    const claude = prepareNativeDispatch({ ...route("claude-code"), requested_model: "sonnet" }, "bounded envelope", prerequisites);
    assert.equal(claude.tool, "Agent"); assert.deepEqual(claude.parameters, {subagent_type: "lifecycle-phase-executor", model: "sonnet", prompt: "bounded envelope"});
    for (const override of [{ toolAvailable: false }, { modelParameterSupported: false }, { canNest: false }, { versionSupported: false }, { forcedModelPresent: true }, { definitionModel: "pinned" }, { definitionEffort: "high" }]) assert.equal(prepareNativeDispatch(route(), "prompt", { ...prerequisites, ...override }).status, "blocked");
  });
  it("distinguishes requested/observed execution and preserves unknown or mismatched work", () => {
    const d = route();
    assert.equal(finishRouting(d, { artifactsValidated: true }).completion_status, "unverified");
    assert.equal(finishRouting(d, { artifactsValidated: true }).observed_model, null);
    assert.equal(finishRouting(d, { artifactsValidated: true, model: "substitution", provider: "native", evidenceReference: "local-metadata" }).completion_status, "mismatch");
    assert.equal(finishRouting(d, { artifactsValidated: true, failure: "failed" }).may_finalize, false);
    assert.equal(finishRouting(d, { artifactsValidated: true, model: d.requested_model!, provider: "native", evidenceReference: "local-metadata" }).may_finalize, true);
  });
  it("renders reachable startup and neutral native definitions without concrete identifiers", () => {
    const ns = buildNamespaceContext("poimen");
    for (const renderer of [renderPortableSkill, renderClaudeSkill]) {
      const handoff = renderer(ctx, ns, ".poimen/workflows/implementation.md");
      assert.ok(handoff.includes("poimen launch --workflow implementation"));
      assert.ok(!handoff.includes("Invoke spawn_agent"));
      const text = renderer(ctx, ns, ".poimen/workflows/analysis.md");
      for (const needle of ["STOP semantic work", "spawn_agent", "Agent", "Await", "model record", "--active-agent"]) assert.ok(text.includes(needle));
    }
    const text = renderCodexWorker(ctx, ns, ".poimen/workers/readiness-validator.md", { project, local: local() });
    assert.ok(!text.includes("model_reasoning_effort =")); assert.ok(!text.includes("local-deep-reasoning"));
    const claude = renderClaudeWorker(ctx, ns, ".poimen/workers/lifecycle-phase-executor.md", { project, local: local() });
    assert.match(claude, /tools:.*Write.*Bash/); assert.ok(!claude.includes("local-balanced-engineering"));
  });
});

describe("task runtime and production context command", () => {
  for (const mode of ["manual", "auto"] as const) it(`routes selected ${mode} phase through context and keeps concrete evidence local`, async () => {
    const { root, t } = await fixture(mode);
    const manifestPath = path.join(root, ".poimen-project/tasks/ROUTE-1/manifest.yaml");
    const code = runContextResolveCommand(root, { task: "ROUTE-1", phase: "implementation", activeAgent: "codex", topic: [], changedPath: [], read: ["src/**"], write: ["src/**"], objective: "Implement approved fixture", artifact: ".poimen-project/tasks/ROUTE-1/implementation.md", json: true }, t.deps);
    assert.equal(code, 0, t.output.at(-1));
    const output = JSON.parse(t.output.at(-1)!);
    assert.equal(output.model_routing.native_dispatch.tool, "spawn_agent");
    assert.match(output.envelope, /^\.poimen-local\/tasks\/ROUTE-1\/envelopes\//);
    assert.ok(output.model_routing.native_dispatch.parameters.message.includes(output.envelope));
    assert.ok(!fs.readFileSync(manifestPath, "utf8").includes("local-balanced-engineering"));
    const id = output.model_routing.decision.invocation_id;
    const unknown = recordTaskRouting(root, "ROUTE-1", id, { artifactsValidated: true }, t.deps.now());
    assert.equal(unknown.may_finalize, false);
    assert.equal(resolveTaskRouting(root, "ROUTE-1", "implementation", undefined, "codex").status, "blocked");
    const result = recordTaskRouting(root, "ROUTE-1", id, { artifactsValidated: true, model: "local-balanced-engineering", provider: "native", evidenceReference: "host-metadata" }, t.deps.now());
    assert.equal(result.completion_status, "verified");
    const runtime = parse(fs.readFileSync(path.join(root, ".poimen-local/tasks/ROUTE-1/runtime.yaml"), "utf8"));
    assert.equal(runtime.phase_executions.length, 1); assert.equal(runtime.phase_executions[0].model, "local-balanced-engineering");
    assert.throws(() => recordTaskRouting(root, "ROUTE-1", id, { artifactsValidated: true }, t.deps.now()));
  });
  it("rejects omitted/inactive phases and preserves local verification on detection change", async () => {
    const { root } = await fixture();
    assert.throws(() => resolveTaskRouting(root, "ROUTE-1", "testing", undefined, "codex"), /omitted/);
    assert.throws(() => resolveTaskRouting(root, "ROUTE-1", "plan", undefined, "codex"), /active/);
    const l = parse(fs.readFileSync(path.join(root, ".poimen-local/config.yaml"), "utf8"));
    assert.equal(l.agents.codex.model_mapping_verification["balanced-engineering"].status, "passed");
  });
});
