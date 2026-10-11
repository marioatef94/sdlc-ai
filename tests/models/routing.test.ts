import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse, stringify } from "yaml";
import { loadFramework } from "../../src/config/framework-loader.js";
import { capabilityProfiles, assertModelIdentifier } from "../../src/models/configuration.js";
import { canonicalPhase, phaseCapabilities, resolveRouting, finishRouting } from "../../src/models/routing.js";
import { prepareNativeDispatch } from "../../src/models/native-dispatch.js";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { persistWorkerEnvelope, validateEnvelopePersistence } from "../../src/workers/envelope-generator.js";
import { reconcileLocalConfig } from "../../src/config/local-config.js";
import { planTaskBranchProvisioning, applyBranchProvisioningPlan, deriveRequirementsBranchName } from "../../src/lifecycle/branch-provisioning.js";
import { resolveTaskRouting, recordTaskRouting } from "../../src/models/runtime.js";
import { runContextResolveCommand } from "../../src/commands/context-command.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { renderCodexWorker } from "../../src/rendering/codex-worker-renderer.js";
import { renderClaudeWorker } from "../../src/rendering/claude-worker-renderer.js";
import { renderPortableSkill } from "../../src/rendering/portable-skill-renderer.js";
import { renderClaudeSkill } from "../../src/rendering/claude-workflow-renderer.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { makeDeps, makeRepo, cleanup } from "../helpers.js";
import { checkWorkspace } from "../../src/readiness/workspace-check.js";

const ctx = loadFramework();
const project = { ai_agents: { codex: { enabled: true }, "claude-code": { enabled: true } } };
const state = () => ({ installed: true, available: true, verification_status: "passed", model_mapping: Object.fromEntries(capabilityProfiles.map(c => [c, `local-${c}`])), model_mapping_verification: Object.fromEntries(capabilityProfiles.map(c => [c, { status: "passed", verified_at: "2026-10-04T00:00:00Z" }])) });
const local = () => ({ agents: { codex: state(), "claude-code": state() } });
const route = (agent = "codex", phase = "implementation", worker?: string, l = local()) => resolveRouting({ agent, phase, worker }, project, l, ctx.workerCatalog);
const prerequisites = { toolAvailable: true, modelParameterSupported: true, canNest: true, versionSupported: true };
const dirs: string[] = [];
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
    const claude = prepareNativeDispatch(route("claude-code"), "bounded envelope", prerequisites);
    assert.equal(claude.tool, "Agent"); assert.deepEqual(claude.parameters, {subagent_type: "lifecycle-phase-executor", model: "local-balanced-engineering", prompt: "bounded envelope"});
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
      const text = renderer(ctx, ns, ".poimen/workflows/implementation.md");
      for (const needle of ["STOP semantic work", "spawn_agent", "Agent", "Await", "model record", "--active-agent"]) assert.ok(text.includes(needle));
    }
    const text = renderCodexWorker(ctx, ns, ".poimen/workers/readiness-validator.md", { project, local: local() });
    assert.ok(!text.includes("model_reasoning_effort =")); assert.ok(!text.includes("local-deep-reasoning"));
    const claude = renderClaudeWorker(ctx, ns, ".poimen/workers/lifecycle-phase-executor.md", { project, local: local() });
    assert.match(claude, /tools:.*Write.*Bash/); assert.ok(!claude.includes("local-balanced-engineering"));
  });
});

async function fixture(mode: "auto" | "manual" = "auto", createTask = true) {
  const root = makeRepo(); dirs.push(root);
  assert.equal(spawnSync("git", ["init", "-q", "-b", "master"], {cwd:root}).status, 0);
  const t = makeDeps({ probeVersion: () => ({ ok: true, output: "codex 0.145.0" }) });
  assert.equal(await runConfigCommand(root, { agent: ["codex"], taskHistory: "tracked", dryRun: false, yes: true }, t.deps), 0, JSON.stringify({ errors: t.errors, conflicts: t.output.filter(line => /CONFLICT/.test(line)) }));
  const write = (rel: string, value: any) => { const file = path.join(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, stringify(value)); };
  const lp = ".poimen-local/config.yaml";
  const l = parse(fs.readFileSync(path.join(root, lp), "utf8")); l.agents.codex = state(); write(lp, l);
  const manifest = parse(ctx.readText(".poimen/templates/task-manifest.yaml"));
  const configuredProject = parse(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
  manifest.repos.primary = configuredProject.repo.id;
  fs.mkdirSync(path.join(root, ".poimen-project/knowledge"), { recursive: true });
  fs.writeFileSync(path.join(root, ".poimen-project/knowledge/index.md"), `---\nlayout: repo-feature-oriented\nrepo_id: ${configuredProject.repo.id}\nscan_mode: full\ncoverage: isolated routing fixture\nstatus: draft\ntrust: draft\n---\n`);
  manifest.task.id = "ROUTE-1"; manifest.lifecycle.current_phase = "implementation"; manifest.lifecycle.execution_mode = mode;
  manifest.lifecycle.workflow_selection = { kind: "custom", mode, selected: ["requirements", "plan", "implementation", "ai_review", "human_review"], status: { requirements: "completed", analysis: "skipped", clarification: "skipped", plan: "completed", tasks: "skipped", implementation: "in-progress", testing: "skipped", ai_review: "pending", human_review: "pending" }, amendments: [] };
  for (const phase of ["analysis", "clarification", "tasks", "testing"]) manifest.phases[phase] = "skipped";
  if (mode === "auto") Object.assign(manifest.lifecycle.auto_run, { status: "running", authorized_by: "Fixture human", authorized_at: t.deps.now(), source_reference: "test fixture" });
  manifest.repository_knowledge_impact = { required: false, affected_documents: [], reason: "fixture" };
  if (createTask) write(".poimen-project/tasks/ROUTE-1/manifest.yaml", manifest);
  // Configured render path must remove native effort pins before dispatch.
  assert.equal(await runConfigCommand(root, { agent: ["codex"], taskHistory: "tracked", dryRun: false, yes: true }, t.deps), 0, JSON.stringify({ errors: t.errors, conflicts: t.output.filter(line => /CONFLICT/.test(line)) }));
  return { root, t, write, manifest, configuredProject };
}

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

const manifestRel = ".poimen-project/tasks/ROUTE-1/manifest.yaml";
const runtimeRel = ".poimen-local/tasks/ROUTE-1/runtime.yaml";
const localRel = ".poimen-local/config.yaml";
const read = (root: string, rel: string) => parse(fs.readFileSync(path.join(root, rel), "utf8"));
const contextOptions = (phase = "implementation") => ({task:"ROUTE-1",phase,activeAgent:"codex",topic:[],changedPath:[],read:["src/**"],write:["src/**"],objective:"Execute bounded approved phase",artifact:`.poimen-project/tasks/ROUTE-1/${phase}.md`,json:true});

describe("review corrections: production routing safety", () => {
  it("preserves verification and mappings when detection actually changes", async () => {
    const {root,t} = await fixture();
    const before=read(root,localRel);
    const after=reconcileLocalConfig(before,buildNamespaceContext("poimen"),{codex:{installed:true,available:true,verificationStatus:"passed",version:"changed-version"}},t.deps.now()) as any;
    assert.notEqual(after.agents.codex.version,before.agents.codex.version);
    assert.deepEqual(after.agents.codex.model_mapping,before.agents.codex.model_mapping);
    assert.deepEqual(after.agents.codex.model_mapping_verification,before.agents.codex.model_mapping_verification);
  });
  it("preflights selected phases and activated workers without requiring optional frontier", async () => {
    const {root,write,manifest}=await fixture(); const l=read(root,localRel);
    delete l.agents.codex.model_mapping["fast-bounded-worker"];delete l.agents.codex.model_mapping["frontier-long-horizon"];write(localRel,l);
    assert.equal(resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex").status,"configured");
    assert.equal(resolveTaskRouting(root,"ROUTE-1","implementation","evidence-runner","codex").status,"blocked");
    delete l.agents.codex.model_mapping["deep-reasoning"];write(localRel,l);
    assert.equal(resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex").status,"blocked");
    manifest.lifecycle.workflow_selection.selected=["requirements","implementation","human_review"];
    for(const id of ["plan","ai_review"]) {manifest.lifecycle.workflow_selection.status[id]="skipped";manifest.phases[id]="skipped";}manifest.phases.readiness_validation="skipped";write(manifestRel,manifest);
    assert.equal(resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex").status,"configured");
  });
  it("routes physical Review and every alias through isolated reviewer envelopes and knowledge checks", async () => {
    const {root,t,write,manifest}=await fixture();manifest.lifecycle.current_phase="review";write(manifestRel,manifest);
    for(const phase of ["review","reviewer","ai_review","ai-review"]) {
      assert.equal(runContextResolveCommand(root,{...contextOptions(phase),worker:"independent-reviewer"},t.deps),0,t.output.at(-1));
      const output=JSON.parse(t.output.at(-1)!);const envelope=read(root,output.envelope);
      assert.equal(output.phase,"review"); assert.equal(envelope.task.phase,"reviewer");assert.equal(envelope.worker,"independent-reviewer");
      assert.ok(output.knowledge_reconciliation_check);assert.ok(output.mandatory_context.some((x:any)=>x.relative_path.endsWith("/workflows/reviewer.md")));
      assert.equal(output.model_routing.native_dispatch.parameters.agent_type,"independent_reviewer");
    }
  });
  it("records critical frontier recommendation only changes on acceptance", async () => {
    const {root,write,manifest}=await fixture();manifest.lifecycle.current_phase="review";manifest.risk.classification="critical";write(manifestRel,manifest);
    const l=read(root,localRel);delete l.agents.codex.model_mapping["frontier-long-horizon"];write(localRel,l);
    const normal=resolveTaskRouting(root,"ROUTE-1","review",undefined,"codex");
    assert.equal(normal.status,"configured");assert.equal(normal.decision?.capability,"deep-reasoning");assert.equal(normal.decision?.escalation_recommendation,"frontier-long-horizon");
    assert.equal(resolveTaskRouting(root,"ROUTE-1","review",undefined,"codex",true).status,"blocked");
    l.agents.codex.model_mapping["frontier-long-horizon"]="local-frontier-long-horizon";write(localRel,l);
    assert.equal(resolveTaskRouting(root,"ROUTE-1","review",undefined,"codex",true).decision?.capability,"frontier-long-horizon");
  });
  for(const outcome of ["mismatch","failed","blocked"] as const) it(`persists ${outcome}, blocks configured cross-worker dispatch, allows deliberate compatibility rollback`,async()=>{
    const {root,t,write}=await fixture();const decision=resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex").decision!;
    const observation=outcome==="mismatch"?{model:"substitute",provider:"host",evidenceReference:"local-evidence",artifactsValidated:true}:outcome==="failed"?{failure:"native failure",artifactsValidated:true}:{artifactsValidated:false};
    assert.equal(recordTaskRouting(root,"ROUTE-1",decision.invocation_id,observation,t.deps.now()).completion_status,outcome);
    assert.equal(read(root,runtimeRel).phase_executions.length,0);
    assert.equal(resolveTaskRouting(root,"ROUTE-1","implementation","evidence-runner","codex").status,"blocked");
    const l=read(root,localRel);l.agents.codex.model_mapping={};write(localRel,l);
    assert.equal(resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex").status,"compatibility");
    assert.equal(read(root,runtimeRel).routing_decisions[0].completion_status,outcome);
  });
  it("reads legacy runtime, retains failed compatibility records and completes inherited work without fabricated identity",async()=>{
    const {root,t,write}=await fixture();const l=read(root,localRel);l.agents.codex.model_mapping={};write(localRel,l);write(runtimeRel,{schema_version:1,task_id:"ROUTE-1",phase_executions:[]});
    for(const observation of [{failure:"native failure",artifactsValidated:true},{artifactsValidated:false}]) {
      const d=resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex").decision!;
      assert.equal(recordTaskRouting(root,"ROUTE-1",d.invocation_id,observation,t.deps.now()).may_finalize,false);
    }
    const d=resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex").decision!;
    assert.equal(d.escalation_recommendation,null); // single failure + blocked artifacts is not repeated failure
    recordTaskRouting(root,"ROUTE-1",d.invocation_id,{failure:"second native failure",artifactsValidated:true},t.deps.now());
    const next=resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex",true).decision!;
    assert.equal(next.capability,"deep-reasoning");
    const result=recordTaskRouting(root,"ROUTE-1",next.invocation_id,{artifactsValidated:true},t.deps.now());
    assert.equal(result.completion_status,"inherited");assert.equal(result.observed_model,null);assert.equal(result.may_finalize,true);assert.equal(read(root,runtimeRel).phase_executions.length,0);
    const retained=resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex").decision!;assert.equal(retained.capability,"deep-reasoning");assert.equal(retained.escalation_recommendation,"frontier-long-horizon");
    const advanced=resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex",true).decision!;assert.equal(advanced.capability,"frontier-long-horizon");
  });
  it("rejects credential-shaped record metadata and completed envelopes before writes",async()=>{
    const {root,t}=await fixture();assert.equal(runContextResolveCommand(root,contextOptions(),t.deps),0);
    const output=JSON.parse(t.output.at(-1)!);const before=fs.readFileSync(path.join(root,runtimeRel),"utf8");
    for(const field of ["provider","evidenceReference","failure","model"]) assert.throws(()=>recordTaskRouting(root,"ROUTE-1",output.model_routing.decision.invocation_id,{artifactsValidated:true,[field]:"Authorization: Bearer PLACEHOLDER"},t.deps.now()),/non-secret/);
    assert.equal(fs.readFileSync(path.join(root,runtimeRel),"utf8"),before);
    const envelope=read(root,output.envelope);envelope.model_routing.requested_model="password:PLACEHOLDER";
    assert.throws(()=>validateEnvelopePersistence(root,output.envelope,envelope),/secret-like/);
    const l=read(root,localRel);l.agents.codex.model_mapping["balanced-engineering"]="password:PLACEHOLDER";fs.writeFileSync(path.join(root,localRel),stringify(l));
    const blocked=resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex");assert.equal(blocked.status,"blocked");assert.ok(!JSON.stringify(blocked).includes("password:PLACEHOLDER"));assert.ok(!fs.readFileSync(path.join(root,runtimeRel),"utf8").includes("password:PLACEHOLDER"));
  });
  it("enforces ignored local envelope destination and preserves old envelope compatibility",async()=>{
    const {root,t}=await fixture();assert.equal(runContextResolveCommand(root,contextOptions(),t.deps),0);const output=JSON.parse(t.output.at(-1)!);const envelope=read(root,output.envelope);
    const outside=".poimen-project/tasks/ROUTE-1/unsafe.yaml";assert.throws(()=>persistWorkerEnvelope(root,outside,envelope),/local/);assert.ok(!fs.existsSync(path.join(root,outside)));
    const aliasDir=path.join(root,".poimen-local/tasks/ALIAS");fs.mkdirSync(aliasDir,{recursive:true});fs.symlinkSync(root,path.join(aliasDir,"envelopes"),process.platform==="win32"?"junction":"dir");const aliased=structuredClone(envelope);aliased.task.id="ALIAS";assert.throws(()=>persistWorkerEnvelope(root,".poimen-local/tasks/ALIAS/envelopes/unsafe.yaml",aliased),/aliases outside/);assert.ok(!fs.existsSync(path.join(root,"unsafe.yaml")));
    const staged=spawnSync("git",["add","-f","--",output.envelope],{cwd:root});assert.equal(staged.status,0);
    assert.throws(()=>persistWorkerEnvelope(root,output.envelope,envelope),/ignored and untracked/);
    delete envelope.model_routing;assert.doesNotThrow(()=>persistWorkerEnvelope(root,outside,envelope));
  });
  it("rejects runtime resolution through a repository-root directory alias before reading or writing",async()=>{
    const {root}=await fixture();const dir=path.join(root,".poimen-local/tasks");fs.mkdirSync(dir,{recursive:true});fs.symlinkSync(root,path.join(dir,"ROUTE-1"),process.platform==="win32"?"junction":"dir");
    assert.throws(()=>resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex"),/aliases outside/);assert.ok(!fs.existsSync(path.join(root,"runtime.yaml")));
    assert.throws(()=>recordTaskRouting(root,"ROUTE-1","unresolved",{artifactsValidated:true},"2026-10-04T00:00:00Z"),/aliases outside/);
  });
  it("rejects forced-tracked runtime resolution and completion without changing its contents",async()=>{
    const {root,t}=await fixture();const d=resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex").decision!;const before=fs.readFileSync(path.join(root,runtimeRel),"utf8");assert.equal(spawnSync("git",["add","-f","--",runtimeRel],{cwd:root}).status,0);
    assert.throws(()=>resolveTaskRouting(root,"ROUTE-1","implementation",undefined,"codex"),/ignored and untracked/);assert.throws(()=>recordTaskRouting(root,"ROUTE-1",d.invocation_id,{artifactsValidated:true,model:"local-balanced-engineering",provider:"host",evidenceReference:"host"},t.deps.now()),/ignored and untracked/);assert.equal(fs.readFileSync(path.join(root,runtimeRel),"utf8"),before);
  });
  it("exercises real model CLI resolve, record, invalid source and secret model set",async()=>{
    const {root}=await fixture();const cli=fileURLToPath(new URL("../../src/cli.js",import.meta.url));
    const invoke=(args:string[])=>spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:"utf8"});
    const resolved=invoke(["model","resolve","--task","ROUTE-1","--agent","codex","--phase","implementation","--json"]);assert.equal(resolved.status,0,resolved.stderr);const d=JSON.parse(resolved.stdout).decision;
    const recorded=invoke(["model","record","--task","ROUTE-1","--invocation",d.invocation_id,"--observed-model","local-balanced-engineering","--observed-provider","host","--evidence","host-metadata","--artifacts-validated","--json"]);assert.equal(recorded.status,0,recorded.stderr);assert.equal(JSON.parse(recorded.stdout).completion_status,"verified");
    const before=fs.readFileSync(path.join(root,localRel),"utf8");const secret=invoke(["model","set","codex","balanced-engineering","password:PLACEHOLDER","--yes"]);assert.notEqual(secret.status,0);assert.ok(!`${secret.stdout}${secret.stderr}`.includes("password:PLACEHOLDER"));assert.equal(fs.readFileSync(path.join(root,localRel),"utf8"),before);
    const valid=invoke(["model","set","codex","balanced-engineering","vendor/model-v2[1m]","--yes"]);assert.equal(valid.status,0,valid.stderr);const saved=read(root,localRel);assert.equal(saved.agents.codex.model_mapping["balanced-engineering"],"vendor/model-v2[1m]");assert.equal(saved.agents.codex.model_mapping_verification["balanced-engineering"].status,"pending");assert.equal(saved.agents.codex.model_mapping_verification["balanced-engineering"].verified_at,null);
    assert.notEqual(invoke(["model","resolve","--task","ROUTE-1","--agent","codex","--phase","implementation","--source-input","wrong"]).status,0);
  });
});

describe("new Requirements administrative bootstrap before routed normalization",()=>{
  for(const sourceKind of ["file","pasted","external"] as const) it(`starts ${sourceKind} request only after resolved intake, dirty decision and branch preflight`,async()=>{
    const {root,t,write,manifest,configuredProject}=await fixture("auto",false);
    const git=(...args:string[])=>{const r=spawnSync("git",args,{cwd:root,encoding:"utf8"});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
    git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","add",".");git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture baseline");
    const readiness=checkWorkspace(root);assert.notEqual(readiness.overall,"BLOCKED",JSON.stringify(readiness.blockers));assert.equal(readiness.task_state.active.length,0);assert.ok(!fs.existsSync(path.join(root,manifestRel)));
    // Explicit title or bounded source-derived title identifies administration only.
    const source="Title: Route requirements\nRepository: "+configuredProject.repo.id+"\nUnnormalized source.";
    const title=sourceKind==="external"?"Route requirements":source.split("\n")[0].slice(7);
    const branch=deriveRequirementsBranchName({namespace:"poimen",title});
    const opts={taskId:"ROUTE-1",worktreeRoot:path.join(root,".poimen-local/worktrees"),runtimeWorktreeRoot:".poimen-local/worktrees"};
    assert.throws(()=>planTaskBranchProvisioning(branch,[],opts),/changing repository/);assert.ok(!fs.existsSync(path.join(root,manifestRel)));
    assert.throws(()=>planTaskBranchProvisioning(branch,[{repoId:configuredProject.repo.id,path:root,baseBranch:"missing-base"}],opts));assert.ok(!fs.existsSync(path.join(root,manifestRel)));
    fs.writeFileSync(path.join(root,"dirty.txt"),"preserve");const targets=[{repoId:configuredProject.repo.id,path:root,baseBranch:"master"}];
    const waiting=planTaskBranchProvisioning(branch,targets,opts);assert.equal(waiting.status,"waiting-for-human");assert.throws(()=>applyBranchProvisioningPlan(waiting));assert.ok(!fs.existsSync(path.join(root,manifestRel)));
    const result=applyBranchProvisioningPlan(planTaskBranchProvisioning(branch,targets,{...opts,resolutions:{[configuredProject.repo.id]:"carry"}}));assert.equal(result[0].dirty_resolution,"carried-to-task-branch");assert.equal(fs.readFileSync(path.join(root,"dirty.txt"),"utf8"),"preserve");
    manifest.task.title=title;manifest.source.type=sourceKind==="external"?"issue-tracker":"local-request";manifest.lifecycle.current_phase="requirements";manifest.lifecycle.workflow_selection.status.requirements="in-progress";manifest.source_control={branch,repositories:result};write(manifestRel,manifest);
    const l=read(root,localRel);delete l.agents.codex.model_mapping["fast-bounded-worker"];delete l.agents.codex.model_mapping["frontier-long-horizon"];write(localRel,l);
    assert.equal(resolveTaskRouting(root,"ROUTE-1","requirements",undefined,"codex").status,"blocked");
    const code=runContextResolveCommand(root,{...contextOptions("requirements"),sourceInput:sourceKind},t.deps);
    assert.equal(code,sourceKind==="file"?1:0,t.output.at(-1));
    if(sourceKind==="file") {l.agents.codex.model_mapping["fast-bounded-worker"]="local-fast-bounded-worker";write(localRel,l);const reader=resolveTaskRouting(root,"ROUTE-1","requirements","requirements-source-reader","codex");assert.equal(reader.status,"configured");assert.equal(reader.native_dispatch.parameters.model,"local-fast-bounded-worker");assert.equal(reader.native_dispatch.parameters.agent_type,"requirements_source_reader");assert.equal(runContextResolveCommand(root,{...contextOptions("requirements"),sourceInput:sourceKind},t.deps),0,t.output.at(-1));}
    const output=JSON.parse(t.output.at(-1)!);assert.equal(output.model_routing.native_dispatch.tool,"spawn_agent");assert.equal(read(root,runtimeRel).requirements_input,sourceKind);assert.equal(read(root,runtimeRel).phase_executions.length,0);
    assert.ok(!fs.existsSync(path.join(root,".poimen-project/tasks/ROUTE-1/requirements.md")));
    const text=renderPortableSkill(ctx,buildNamespaceContext("poimen"),".poimen/workflows/requirements.md");assert.ok(text.indexOf("administrative intake")<text.indexOf("For configured routing"));const contract=ctx.readText(".poimen/workflows/requirements.md");assert.match(contract,/never create a provisional manifest/);assert.match(contract,/parent separately resolves, dispatches and\s+awaits requirements-source-reader/);assert.match(contract,/Executors never spawn nested/);
  });
});
