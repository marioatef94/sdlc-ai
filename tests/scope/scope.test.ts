import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { addWorkspaceRepository, connectRepository, connectWorkspace } from "../../src/commands/workspace-command.js";
import { validateScope } from "../../src/config/scope.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });
function repo() { const r = makeRepo(); dirs.push(r); return r; }
async function config(r: string, extra: any = {}) { const t = makeDeps(); const code = await runConfigCommand(r, { agent: "claude-code", dryRun: false, yes: false, ...extra }, t.deps); return { code, ...t }; }
function project(r: string) { return parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8")) as any; }
function local(r: string) { return parseYaml(fs.readFileSync(path.join(r, ".poimen-local/config.yaml"), "utf8")) as any; }

describe("structural scopes", () => {
  it("defaults new configuration to standalone", async () => {
    const r = repo(); expect((await config(r)).code).toBe(0); expect(project(r).scope).toEqual({ type: "standalone" });
  });
  it("configures workspace and repository identities", async () => {
    const w = repo(); await config(w, { scope: "workspace", scopeId: "apollo-platform" }); expect(project(w).scope).toEqual({ type: "workspace", id: "apollo-platform", repositories: [] });
    const r = repo(); await config(r, { scope: "repository", scopeId: "partner-portal-fe", workspaceId: "apollo-platform" }); expect(project(r).scope).toEqual({ type: "repository", id: "partner-portal-fe", workspace: { id: "apollo-platform" } });
  });
  it("rejects invalid and incomplete scope configuration with zero writes", async () => {
    const r = repo(); const before = snapshot(r); await expect(config(r, { scope: "repository", scopeId: "child" })).rejects.toThrow("--workspace-id"); expect(snapshotsEqual(before, snapshot(r))).toBe(true);
    await expect(config(r, { scope: "invalid" })).rejects.toThrow("Invalid scope");
  });
  it("locks structural scope identity", async () => {
    const r = repo(); await config(r, { scope: "workspace", scopeId: "apollo-platform" }); const before = snapshot(r);
    await expect(config(r, { scope: "repository", scopeId: "child", workspaceId: "apollo-platform" })).rejects.toThrow("structural scope migration"); expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });
  it("registers unique workspace children and keeps paths local", async () => {
    const r = repo(); await config(r, { scope: "workspace", scopeId: "apollo-platform" }); const t = makeDeps();
    expect(addWorkspaceRepository(r, "partner-portal-fe", {}, false, t.deps)).toBe(0); expect(project(r).scope.repositories[0].id).toBe("partner-portal-fe");
    expect(() => addWorkspaceRepository(r, "partner-portal-fe", {}, false, t.deps)).toThrow("already registered");
    expect(connectRepository(r, "partner-portal-fe", "C:/local/child", false, t.deps)).toBe(0); expect(local(r).repository_connections["partner-portal-fe"].path).toBe("C:/local/child"); expect(JSON.stringify(project(r))).not.toContain("C:/local");
  });
  it("rejects local workspace identity mismatches", async () => {
    const r = repo(); await config(r, { scope: "repository", scopeId: "child", workspaceId: "apollo" }); const t = makeDeps();
    expect(connectWorkspace(r, "apollo", "../workspace", false, t.deps)).toBe(0); const p = project(r); const l = local(r); l.workspace_connections.other = { path: "../other" }; expect(() => validateScope(p, l)).toThrow("does not match parent workspace");
  });
  it("legacy projects without scope remain valid standalone", async () => {
    const r = repo(); await config(r); const p = project(r); delete p.scope; expect(() => validateScope(p, local(r))).not.toThrow();
  });
  it("reconciles a legacy project without silently adding scope", async () => {
    const r = repo(); await config(r); const pp = path.join(r, ".poimen-project/project.yaml"); const mp = path.join(r, ".poimen/manifest.yaml");
    fs.writeFileSync(pp, fs.readFileSync(pp, "utf8").replace(/scope:\n  type: standalone\n/, ""));
    fs.writeFileSync(mp, fs.readFileSync(mp, "utf8").replace(/scope:\n  type: standalone\n/, ""));
    expect((await config(r)).code).toBe(0); expect(project(r).scope).toBeUndefined();
  });
});
