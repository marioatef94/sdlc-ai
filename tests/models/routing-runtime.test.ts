import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { stringify } from "yaml";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { persistWorkerEnvelope, validateEnvelopePersistence } from "../../src/workers/envelope-generator.js";
import { reconcileLocalConfig } from "../../src/config/local-config.js";
import { resolveTaskRouting, recordTaskRouting } from "../../src/models/runtime.js";
import { runContextResolveCommand } from "../../src/commands/context-command.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { cleanup } from "../helpers.js";
import { dirs, fixture, manifestRel, runtimeRel, localRel, read, contextOptions } from "./routing-fixture.js";

afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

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
      assert.equal(output.model_routing.native_dispatch.parameters.task_name,"independent_reviewer");assert.equal("agent_type" in output.model_routing.native_dispatch.parameters,false);assert.ok(output.model_routing.native_dispatch.parameters.reasoning_effort);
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
