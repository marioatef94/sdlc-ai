import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs"; import * as path from "node:path"; import { parse as parseYaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { validateIdentity } from "../../src/config/scope.js";
const dirs: string[]=[]; afterEach(()=>{while(dirs.length)cleanup(dirs.pop()!)}); const repo=()=>{const r=makeRepo();dirs.push(r);return r};
async function config(r:string, extra:any={}) { const t=makeDeps(); const code=await runConfigCommand(r,{agent:"claude-code",dryRun:false,yes:false,...extra},t.deps); return {code,...t}; }
const project=(r:string)=>parseYaml(fs.readFileSync(path.join(r,".poimen-project/project.yaml"),"utf8")) as any;
describe("repository operating identity",()=>{
 it("defaults to standalone and infers the repository ID with evidence",async()=>{const r=repo(); const x=await config(r); expect(x.code).toBe(0); expect(project(r).mode).toBe("standalone"); expect(project(r).repository.id).toMatch(/poimen-test/); expect(x.output.join("\n")).toContain("Repository ID"); expect(x.output.join("\n")).toContain("Confidence:");});
 it("defaults workspace role to root and persists both identities",async()=>{const r=repo(); await config(r,{mode:"workspace",repositoryId:"apollo-workspace",workspaceId:"apollo-platform"}); expect(project(r)).toMatchObject({mode:"workspace",repository:{id:"apollo-workspace"},workspace:{id:"apollo-platform",role:"root",repositories:[]}});});
 it("requires resolved workspace identity for a member",async()=>{const r=repo(); await expect(config(r,{mode:"workspace",workspaceRole:"member",repositoryId:"child"})).rejects.toThrow("Workspace ID is ambiguous");});
 it("persists an explicit workspace member",async()=>{const r=repo(); await config(r,{mode:"workspace",workspaceRole:"member",repositoryId:"child",workspaceId:"apollo"}); expect(project(r).workspace).toEqual({id:"apollo",role:"member"});});
 it("rejects workspace options in standalone and locks identity",async()=>{const r=repo(); await expect(config(r,{workspaceId:"apollo"})).rejects.toThrow("Workspace options"); await config(r,{repositoryId:"one"}); const before=snapshot(r); await expect(config(r,{repositoryId:"two"})).rejects.toThrow("migration"); expect(snapshotsEqual(before,snapshot(r))).toBe(true);});
 it("compatibility reads the prior repository form without rewriting",()=>{expect(()=>validateIdentity({scope:{type:"repository",id:"child",workspace:{id:"apollo"}}})).not.toThrow();});
});
