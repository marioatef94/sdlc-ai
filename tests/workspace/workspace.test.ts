import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { addWorkspaceRepository, connectRepository, inspectRepository, validateWorkspace } from "../../src/commands/workspace-command.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });
const repo = () => { const value = makeRepo(); dirs.push(value); return value; };

async function configured(mode: "root" | "member", repositoryId: string): Promise<string> {
  const root = repo(); const { deps } = makeDeps();
  expect(await runConfigCommand(root, { agent: "claude-code", mode: "workspace", workspaceRole: mode, repositoryId, workspaceId: "apollo-platform", dryRun: false, yes: true }, deps)).toBe(0);
  return root;
}

describe("workspace governance", () => {
  it("dry-run renders a complete plan and preserves bytes and timestamps", async () => {
    const root = await configured("root", "apollo-root"); const file = path.join(root, ".poimen-project/project.yaml");
    const before = fs.readFileSync(file); const mtime = fs.statSync(file).mtimeMs; const t = makeDeps();
    expect(await addWorkspaceRepository(root, "member-one", {}, true, false, t.deps)).toBe(0);
    expect(t.output.join("\n")).toContain("UPDATE  .poimen-project/project.yaml"); expect(t.output.join("\n")).toContain("Dry run: no files were changed.");
    expect(fs.readFileSync(file).equals(before)).toBe(true); expect(fs.statSync(file).mtimeMs).toBe(mtime);
  });

  it("non-interactive execution and rejection write nothing", async () => {
    const root = await configured("root", "apollo-root"); const before = snapshot(root);
    const noninteractive = makeDeps({ isInteractive: () => false });
    expect(await addWorkspaceRepository(root, "member-one", {}, false, false, noninteractive.deps)).toBe(1);
    expect(noninteractive.errors.join("\n")).toContain("approval cannot be assumed"); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    const rejected = makeDeps({ confirm: async () => false });
    expect(await addWorkspaceRepository(root, "member-one", {}, false, false, rejected.deps)).toBe(1); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("valid --yes mutation applies, post-validates, and keeps paths local", async () => {
    const root = await configured("root", "apollo-root"); const t = makeDeps();
    expect(await addWorkspaceRepository(root, "member-one", {}, false, true, t.deps)).toBe(0);
    expect(t.output.join("\n")).toContain("Post-apply validation");
    expect(await connectRepository(root, "member-one", "../member-one", false, true, t.deps)).toBe(0);
    expect(fs.readFileSync(path.join(root, ".poimen-local/config.yaml"), "utf8")).toContain("../member-one");
    expect(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8")).not.toContain("../member-one");
  });

  it("workspace members cannot register repositories and unregistered connections fail", async () => {
    const member = await configured("member", "member-one");
    await expect(addWorkspaceRepository(member, "member-two", {}, false, true, makeDeps().deps)).rejects.toThrow("workspace root");
    const root = await configured("root", "apollo-root");
    await expect(connectRepository(root, "missing-member", "../missing", false, true, makeDeps().deps)).rejects.toThrow("not registered");
  });

  it("selected member inspection validates exact identities without reading its local config", async () => {
    const root = await configured("root", "apollo-root"); const member = await configured("member", "member-one");
    await addWorkspaceRepository(root, "member-one", {}, false, true, makeDeps().deps);
    await connectRepository(root, "member-one", member, false, true, makeDeps().deps);
    fs.writeFileSync(path.join(member, ".poimen-local/config.yaml"), "this is intentionally invalid and must not be read\n");
    const before = snapshot(member); const ok = makeDeps(); expect(inspectRepository(root, "member-one", ok.deps)).toBe(0);
    expect(ok.output.join("\n")).toContain("Project/manifest identity: matched"); expect(ok.output.at(-1)).toBe("No files were changed."); expect(snapshotsEqual(before, snapshot(member))).toBe(true);
  });

  it("inspection reports workspace mismatch precisely and validate remains non-recursive", async () => {
    const root = await configured("root", "apollo-root"); const member = await configured("member", "member-one");
    await addWorkspaceRepository(root, "member-one", {}, false, true, makeDeps().deps); await connectRepository(root, "member-one", member, false, true, makeDeps().deps);
    const projectFile = path.join(member, ".poimen-project/project.yaml"); const project = parseYaml(fs.readFileSync(projectFile, "utf8")); project.workspace.id = "vendor-platform"; fs.writeFileSync(projectFile, stringifyYaml(project));
    const inspected = makeDeps(); expect(inspectRepository(root, "member-one", inspected.deps)).toBe(1);
    expect(inspected.output.join("\n")).toContain("Workspace ID: mismatched"); expect(inspected.output.join("\n")).toContain("Expected workspace ID: apollo-platform"); expect(inspected.output.at(-1)).toBe("No files were changed.");
    const validated = makeDeps(); expect(validateWorkspace(root, validated.deps)).toBe(0); expect(validated.output).toContain("Connected repositories were not inspected.");
  });
});
