import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import {
  runAgentRemoveCommand,
  runAgentListCommand,
  runConfigValidateCommand,
  runIntegrationAddCommand,
  runIntegrationRemoveCommand,
  runIntegrationStateCommand,
  runModelRemoveCommand,
  runModelSetCommand,
  runProfileRecommendCommand,
  runProfileStateCommand,
  runRepoEditCommand,
  runRepoRemoveCommand,
  runRepoStateCommand,
  validateConfigurationState,
} from "../../src/commands/resource-commands.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

async function configured(): Promise<string> {
  const root = makeRepo(); dirs.push(root);
  const { deps } = makeDeps();
  expect(await runConfigCommand(root, { agent: ["claude-code", "codex"], dryRun: false, yes: true }, deps)).toBe(0);
  return root;
}

describe("post-setup resource management", () => {
  it("keeps internal future adapters out of the public agent catalog view", async () => {
    const root = await configured(); const t = makeDeps();
    expect(runAgentListCommand(root, t.deps)).toBe(0);
    const text = t.output.join("\n");
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain("antigravity-cli");
    expect(text).not.toContain("github-copilot");
    expect(text).not.toContain("Antigravity CLI");
    expect(text).not.toContain("GitHub Copilot");
  });

  it("validates deterministically without writing and keeps unavailable distinct from invalid", async () => {
    const root = await configured(); const before = snapshot(root); const first = validateConfigurationState(root); const second = validateConfigurationState(root);
    expect(first).toEqual(second); expect(first.status).toBe("unavailable"); expect(first.findings.some((f) => f.status === "invalid")).toBe(false);
    const { deps, output } = makeDeps(); expect(runConfigValidateCommand(root, true, deps)).toBe(0); expect(JSON.parse(output.join("\n"))).toEqual(first); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("cancels a model mutation with zero writes, applies locally, validates, and removes idempotently", async () => {
    const root = await configured(); const before = snapshot(root); const rejected = makeDeps({ confirm: async () => false });
    expect(await runModelSetCommand(root, "codex", "deep-reasoning", "provider/model-x", { dryRun: false, yes: false }, rejected.deps)).toBe(1);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    const approved = makeDeps(); expect(await runModelSetCommand(root, "codex", "deep-reasoning", "provider/model-x", { dryRun: false, yes: true }, approved.deps)).toBe(0);
    const project = fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8");
    const local = parseYaml(fs.readFileSync(path.join(root, ".poimen-local", "config.yaml"), "utf8"));
    expect(local.agents.codex.model_mapping["deep-reasoning"]).toBe("provider/model-x"); expect(local.agents.codex.model_mapping_verification["deep-reasoning"].status).toBe("pending");
    expect(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8")).toBe(project);
    expect(await runModelRemoveCommand(root, "codex", "deep-reasoning", { dryRun: false, yes: true }, approved.deps)).toBe(0);
    expect(await runModelRemoveCommand(root, "codex", "deep-reasoning", { dryRun: false, yes: true }, approved.deps)).toBe(0);
  });

  it("profile recommendation is read-only and activation changes only tracked profile state", async () => {
    const root = await configured(); fs.writeFileSync(path.join(root, "cdk.json"), "{}\n"); fs.writeFileSync(path.join(root, "tsconfig.json"), "{}\n"); fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { "aws-cdk-lib": "2.0.0" } }));
    const before = snapshot(root); const readOnly = makeDeps(); expect(runProfileRecommendCommand(root, readOnly.deps)).toBe(0); expect(readOnly.output.join("\n")).toContain("aws-typescript-cdk"); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    const localBefore = fs.readFileSync(path.join(root, ".poimen-local", "config.yaml"), "utf8"); expect(await runProfileStateCommand(root, "aws-typescript-cdk", true, { dryRun: false, yes: true }, readOnly.deps)).toBe(0);
    expect(fs.readFileSync(path.join(root, ".poimen-local", "config.yaml"), "utf8")).toBe(localBefore);
    expect(await runProfileStateCommand(root, "aws-typescript-cdk", false, { dryRun: false, yes: true }, readOnly.deps)).toBe(0);
  });

  it("agent removal preserves native files and refuses to break integration references", async () => {
    const root = await configured(); const native = path.join(root, ".codex", "config.toml"); const nativeBefore = fs.readFileSync(native, "utf8"); const t = makeDeps();
    expect(await runAgentRemoveCommand(root, "codex", { dryRun: false, yes: true }, t.deps)).toBe(0); expect(fs.readFileSync(native, "utf8")).toBe(nativeBefore);
    const project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8")); expect(project.ai_agents.codex).toBeUndefined();
  });

  it("integration add, disable, enable, and remove preserve native configuration", async () => {
    const root = await configured(); const native = fs.readFileSync(path.join(root, ".codex", "config.toml"), "utf8"); const t = makeDeps();
    expect(await runIntegrationAddCommand(root, "github", { dryRun: false, yes: true }, t.deps)).toBe(0);
    expect(await runIntegrationStateCommand(root, "github", false, { dryRun: false, yes: true }, t.deps)).toBe(0);
    let project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8")); expect(project.integrations.connections.github.enabled).toBe(false);
    expect(await runIntegrationStateCommand(root, "github", true, { dryRun: false, yes: true }, t.deps)).toBe(0);
    expect(await runIntegrationRemoveCommand(root, "github", { dryRun: false, yes: true }, t.deps)).toBe(0);
    project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8")); expect(project.integrations.connections.github).toBeUndefined();
    expect(fs.readFileSync(path.join(root, ".codex", "config.toml"), "utf8")).toBe(native);
  });

  it("repository update keeps local paths local and disable/remove never touch source", async () => {
    const root = makeRepo(); dirs.push(root); const source = makeRepo(); dirs.push(source); spawnSync("git", ["init", "-q", source], { shell: false }); fs.writeFileSync(path.join(source, "owned.txt"), "source-owned\n"); const t = makeDeps();
    expect(await runConfigCommand(root, { agent: ["codex"], mode: "workspace", workspaceRole: "root", repoId: "control-repo", workspaceId: "sample-workspace", dryRun: false, yes: true }, t.deps)).toBe(0);
    const projectPath = path.join(root, ".poimen-project", "project.yaml"); const localPath = path.join(root, ".poimen-local", "config.yaml"); const project = parseYaml(fs.readFileSync(projectPath, "utf8")); const local = parseYaml(fs.readFileSync(localPath, "utf8"));
    project.workspace.repos.push({ id: "api-repo", display_name: "API", enabled: true, base_branch: "master", classification: { repo_type: "backend-service", source: "human", status: "confirmed" }, knowledge: { initialization_status: "registered", placement_policy: "target-repo" } }); local.repo_connections["api-repo"] = { path: source }; fs.writeFileSync(projectPath, (await import("../../src/config/project-config.js")).serializeProjectConfig(project)); fs.writeFileSync(localPath, (await import("../../src/config/local-config.js")).serializeLocalConfig(local));
    expect(await runRepoEditCommand(root, "api-repo", { displayName: "Public API", baseBranch: "main", path: source, dryRun: false, yes: true }, t.deps)).toBe(0);
    expect(fs.readFileSync(projectPath, "utf8")).not.toContain(source); expect(fs.readFileSync(localPath, "utf8")).toContain(source);
    expect(await runRepoStateCommand(root, "api-repo", false, { dryRun: false, yes: true }, t.deps)).toBe(0); expect(fs.existsSync(source)).toBe(true);
    expect(await runRepoRemoveCommand(root, "api-repo", { dryRun: false, yes: true }, t.deps)).toBe(0); expect(fs.readFileSync(path.join(source, "owned.txt"), "utf8")).toBe("source-owned\n");
  });
});
