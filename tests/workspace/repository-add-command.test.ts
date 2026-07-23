import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import { runConfigCommand } from "../../src/commands/config-command.js";
import {
  addWorkspaceRepository,
  runAddWorkspaceRepositoryCommand,
} from "../../src/commands/workspace-command.js";
import type { RepositoryRegistrationPrompts } from "../../src/ui/repository-prompts.js";
import { cleanup, makeDeps, makeRepo, snapshot } from "../helpers.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

async function control(): Promise<string> {
  const root = makeRepo(); dirs.push(root);
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "control-repository" }));
  expect(await runConfigCommand(root, {
    agent: "claude-code",
    mode: "workspace",
    workspaceRole: "root",
    repositoryId: "control-repository",
    workspaceId: "platform-workspace",
    dryRun: false,
    yes: true,
  }, makeDeps().deps)).toBe(0);
  return root;
}

function source(): string {
  const root = makeRepo(); dirs.push(root);
  spawnSync("git", ["init", "-q", root], { shell: false });
  return root;
}

function prompts(sourcePath: string): RepositoryRegistrationPrompts {
  return {
    addRepositoriesNow: async () => true,
    repositoryPath: async () => sourcePath,
    repositoryId: async (value) => value ?? "guided-service",
    repositoryDisplayName: async (value) => value ?? "Guided Service",
    repositoryType: async () => "service",
    addAnotherRepository: async () => false,
  };
}

describe("interactive workspace repository add", () => {
  it("guides a bare interactive add through the shared registration flow", async () => {
    const root = await control(); const sourceRoot = source(); const t = makeDeps();

    expect(await runAddWorkspaceRepositoryCommand(root, {}, false, false, t.deps, prompts(sourceRoot))).toBe(0);

    const project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
    const local = parseYaml(fs.readFileSync(path.join(root, ".poimen-local/config.yaml"), "utf8"));
    expect(project.workspace.repositories[0]).toMatchObject({
      id: path.basename(sourceRoot).toLowerCase(),
      classification: { repository_type: "service", source: "human", status: "confirmed" },
    });
    expect(local.repository_connections[project.workspace.repositories[0].id].path).toBe(fs.realpathSync.native(sourceRoot));
    expect(t.output.join("\n")).toContain("does not scan, initialize, or modify");
  });

  it("keeps path-inferred ID and display-name suggestions editable", async () => {
    const root = await control(); const sourceRoot = source(); const t = makeDeps();
    const editablePrompts = prompts(sourceRoot);
    editablePrompts.repositoryId = async (suggested) => {
      expect(suggested).toBe(path.basename(sourceRoot).toLowerCase());
      return "human-selected-id";
    };
    editablePrompts.repositoryDisplayName = async (suggested) => {
      expect(suggested).toBeTruthy();
      return "Human Selected Name";
    };

    expect(await runAddWorkspaceRepositoryCommand(root, {}, false, false, t.deps, editablePrompts)).toBe(0);

    const registered = parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"))
      .workspace.repositories[0];
    expect(registered.id).toBe("human-selected-id");
    expect(registered.display_name).toBe("Human Selected Name");
  });

  it("fails non-interactive missing values with an actionable example and zero writes", async () => {
    const root = await control(); const before = snapshot(root); const t = makeDeps({ isInteractive: () => false });

    expect(await runAddWorkspaceRepositoryCommand(root, {}, false, false, t.deps, prompts(""))).toBe(1);

    expect(t.errors.join("\n")).toContain("Missing required value: --id");
    expect(t.errors.join("\n")).toContain("--repository-type service --yes");
    expect(snapshot(root)).toEqual(before);
  });

  it("preserves explicit full-flag automation with --yes semantics", async () => {
    const root = await control(); const sourceRoot = source(); const t = makeDeps({ isInteractive: () => false });

    expect(await runAddWorkspaceRepositoryCommand(root, {
      id: "explicit-service",
      path: sourceRoot,
      repositoryType: "service",
    }, false, true, t.deps)).toBe(0);

    const registered = parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"))
      .workspace.repositories[0];
    expect(registered.id).toBe("explicit-service");
    expect(registered.display_name).toBeTruthy();
  });

  it("keeps legacy explicit ID-only portable registration compatible", async () => {
    const root = await control();

    expect(await addWorkspaceRepository(root, "portable-only", { displayName: "Portable Only" }, false, true, makeDeps().deps)).toBe(0);

    const project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
    const local = parseYaml(fs.readFileSync(path.join(root, ".poimen-local/config.yaml"), "utf8"));
    expect(project.workspace.repositories[0]).toMatchObject({ id: "portable-only", display_name: "Portable Only" });
    expect(local.repository_connections).toEqual({});
  });

  it("guided add dry-run previews shared planning and writes nothing", async () => {
    const root = await control(); const sourceRoot = source(); const before = snapshot(root); const t = makeDeps();

    expect(await runAddWorkspaceRepositoryCommand(root, {}, true, false, t.deps, prompts(sourceRoot))).toBe(0);

    expect(t.output.join("\n")).toContain("Workspace mutation plan");
    expect(t.output.join("\n")).toContain("Dry run: no files were changed.");
    expect(snapshot(root)).toEqual(before);
  });
});
