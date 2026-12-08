import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { planTaskBranchProvisioning, applyBranchProvisioningPlan, deriveRequirementsBranchName } from "../../src/lifecycle/branch-provisioning.js";
import { resolveTaskRouting } from "../../src/models/runtime.js";
import { runContextResolveCommand } from "../../src/commands/context-command.js";
import { renderPortableSkill } from "../../src/rendering/portable-skill-renderer.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { cleanup } from "../helpers.js";
import { checkWorkspace } from "../../src/readiness/workspace-check.js";
import { ctx, dirs, fixture, manifestRel, runtimeRel, localRel, read, contextOptions } from "./routing-fixture.js";

afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

describe("new Requirements administrative bootstrap before routed normalization",()=>{
  for(const sourceKind of ["file","pasted","external"] as const) it(`starts ${sourceKind} request only after resolved intake, dirty decision and branch preflight`,async()=>{
    const {root,t,write,manifest,configuredProject}=await fixture("auto",false);
    const git=(...args:string[])=>{const r=spawnSync("git",args,{cwd:root,encoding:"utf8"});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
    git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","add",".");git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture baseline");
    const readiness=checkWorkspace(root);assert.notEqual(readiness.overall,"BLOCKED",JSON.stringify(readiness.blockers));assert.equal(readiness.task_state.active.length,0);assert.ok(!fs.existsSync(path.join(root,manifestRel)));
    // Explicit title or bounded source-derived title identifies administration only.
    const source="Title: Route requirements\nRepository: "+configuredProject.repo.id+"\nUnnormalized source.";
    const title=sourceKind==="external"?"Route requirements":source.split("\n")[0]!.slice(7);
    const branch=deriveRequirementsBranchName({namespace:"poimen",title});
    const opts={taskId:"ROUTE-1",worktreeRoot:path.join(root,".poimen-local/worktrees"),runtimeWorktreeRoot:".poimen-local/worktrees"};
    assert.throws(()=>planTaskBranchProvisioning(branch,[],opts),/changing repository/);assert.ok(!fs.existsSync(path.join(root,manifestRel)));
    assert.throws(()=>planTaskBranchProvisioning(branch,[{repoId:configuredProject.repo.id,path:root,baseBranch:"missing-base"}],opts));assert.ok(!fs.existsSync(path.join(root,manifestRel)));
    fs.writeFileSync(path.join(root,"dirty.txt"),"preserve");const targets=[{repoId:configuredProject.repo.id,path:root,baseBranch:"master"}];
    const waiting=planTaskBranchProvisioning(branch,targets,opts);assert.equal(waiting.status,"waiting-for-human");assert.throws(()=>applyBranchProvisioningPlan(waiting));assert.ok(!fs.existsSync(path.join(root,manifestRel)));
    const result=applyBranchProvisioningPlan(planTaskBranchProvisioning(branch,targets,{...opts,resolutions:{[configuredProject.repo.id]:"carry"}}));assert.equal(result[0]!.dirty_resolution,"carried-to-task-branch");assert.equal(fs.readFileSync(path.join(root,"dirty.txt"),"utf8"),"preserve");
    manifest.task.title=title;manifest.source.type=sourceKind==="external"?"issue-tracker":"local-request";manifest.lifecycle.current_phase="requirements";manifest.lifecycle.workflow_selection.status.requirements="in-progress";manifest.source_control={branch,repositories:result};write(manifestRel,manifest);
    const l=read(root,localRel);delete l.agents.codex.model_mapping["fast-bounded-worker"];delete l.agents.codex.model_mapping["frontier-long-horizon"];write(localRel,l);
    assert.equal(resolveTaskRouting(root,"ROUTE-1","requirements",undefined,"codex").status,"blocked");
    const code=runContextResolveCommand(root,{...contextOptions("requirements"),sourceInput:sourceKind},t.deps);
    assert.equal(code,sourceKind==="file"?1:0,t.output.at(-1));
    if(sourceKind==="file") {l.agents.codex.model_mapping["fast-bounded-worker"]="local-fast-bounded-worker";write(localRel,l);const reader=resolveTaskRouting(root,"ROUTE-1","requirements","requirements-source-reader","codex");assert.equal(reader.status,"configured");assert.equal(reader.native_dispatch.parameters.model,"local-fast-bounded-worker");assert.equal(reader.native_dispatch.parameters.task_name,"requirements_source_reader");assert.equal("agent_type" in reader.native_dispatch.parameters,false);assert.equal(runContextResolveCommand(root,{...contextOptions("requirements"),sourceInput:sourceKind},t.deps),0,t.output.at(-1));}
    const output=JSON.parse(t.output.at(-1)!);assert.equal(output.model_routing.native_dispatch.tool,"spawn_agent");assert.equal(read(root,runtimeRel).requirements_input,sourceKind);assert.equal(read(root,runtimeRel).phase_executions.length,0);
    assert.ok(!fs.existsSync(path.join(root,".poimen-project/tasks/ROUTE-1/requirements.md")));
    const text=renderPortableSkill(ctx,buildNamespaceContext("poimen"),".poimen/workflows/requirements.md");assert.ok(text.indexOf("administrative intake")<text.indexOf("For configured routing"));const contract=ctx.readText(".poimen/workflows/requirements.md");assert.match(contract,/never create a provisional manifest/);assert.match(contract,/parent separately resolves, dispatches and\s+awaits requirements-source-reader/);assert.match(contract,/Executors never spawn nested/);
  });
});
