import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { runSetupCommand } from "../../src/commands/setup-command.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { colorsEnabled, createTerminalPresentation } from "../../src/ui/terminal.js";
import { SetupPrompts } from "../../src/ui/setup-prompts.js";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });
function repo(name = "setup-project") { const root = makeRepo(); dirs.push(root); fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name })); return root; }
function prompts(overrides: Partial<Record<keyof SetupPrompts, any>> = {}): SetupPrompts {
  return {
    agents: async () => ["claude-code"], namespace: async (value: string) => value,
    mode: async () => "standalone", workspaceRole: async () => "root",
    repositoryId: async () => "setup-project", workspaceId: async () => "setup-workspace", ...overrides,
  };
}

describe("poimen setup", () => {
  it("configures a first-time standalone repository with the default namespace", async () => {
    const root = repo(); const t = makeDeps({ probeVersion: () => ({ ok: true, output: "2.1.205 (Claude Code)" }) });
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, prompts())).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
    expect(project.namespace.id).toBe("poimen"); expect(project.mode).toBe("standalone");
    expect(project.ai_agents["claude-code"].enabled).toBe(true);
    expect(t.output.join("\n")).toContain("POIMEN"); expect(t.output.join("\n")).toContain("Poimen setup completed");
  });

  it("supports workspace-root setup, a valid custom namespace, and multiple agents", async () => {
    const root = repo("konovo-sdlc"); const t = makeDeps();
    const p = prompts({ agents: async () => ["claude-code", "codex"], namespace: async () => "konovo", mode: async () => "workspace", workspaceRole: async () => "root", workspaceId: async () => "third-party-vendors" });
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, p)).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".konovo-project/project.yaml"), "utf8"));
    expect(project).toMatchObject({ namespace: { id: "konovo" }, mode: "workspace", repository: { id: "konovo-sdlc" }, workspace: { id: "third-party-vendors", role: "root" } });
    expect(Object.keys(project.ai_agents)).toEqual(expect.arrayContaining(["claude-code", "codex"]));
  });

  it("does not write on cancellation or dry-run", async () => {
    const cancelled = repo(); const before = snapshot(cancelled); const t = makeDeps({ confirm: async () => false });
    expect(await runSetupCommand(cancelled, { dryRun: false }, t.deps, prompts())).toBe(1);
    expect(t.output.join("\n")).toContain("Configuration cancelled."); expect(snapshotsEqual(before, snapshot(cancelled))).toBe(true);
    const dry = repo(); const dryBefore = snapshot(dry);
    expect(await runSetupCommand(dry, { dryRun: true }, makeDeps().deps, prompts())).toBe(0);
    expect(snapshotsEqual(dryBefore, snapshot(dry))).toBe(true);
  });

  it("is semantically equivalent to advanced config for equivalent values", async () => {
    const setupRoot = repo("konovo-sdlc"); const configRoot = repo("konovo-sdlc");
    const p = prompts({ namespace: async () => "konovo", mode: async () => "workspace", workspaceRole: async () => "root", workspaceId: async () => "third-party-vendors" });
    expect(await runSetupCommand(setupRoot, { dryRun: false }, makeDeps().deps, p)).toBe(0);
    expect(await runConfigCommand(configRoot, { agent: "claude-code", namespace: "konovo", mode: "workspace", workspaceRole: "root", repositoryId: "konovo-sdlc", workspaceId: "third-party-vendors", dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
    const setupProject = parseYaml(fs.readFileSync(path.join(setupRoot, ".konovo-project/project.yaml"), "utf8"));
    const configProject = parseYaml(fs.readFileSync(path.join(configRoot, ".konovo-project/project.yaml"), "utf8"));
    expect(setupProject).toEqual(configProject);
  });

  it("preselects existing enabled agents and preserves the locked namespace", async () => {
    const root = repo(); await runConfigCommand(root, { agent: "codex", namespace: "konovo", dryRun: false, yes: false }, makeDeps().deps);
    let choices: any[] = [];
    const p = prompts({ agents: async (received: any[]) => { choices = received; return ["codex"]; } });
    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, p)).toBe(0);
    expect(choices.find((choice) => choice.value === "codex")?.checked).toBe(true);
    expect(fs.existsSync(path.join(root, ".poimen"))).toBe(false);
  });

  it("rejects invalid namespaces and non-interactive setup without writing", async () => {
    const root = repo(); const before = snapshot(root);
    await expect(runSetupCommand(root, { dryRun: false }, makeDeps().deps, prompts({ namespace: async () => "INVALID" }))).rejects.toThrow(/Invalid namespace/);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    const noTty = makeDeps({ isInteractive: () => false });
    expect(await runSetupCommand(root, { dryRun: false }, noTty.deps, prompts())).toBe(1);
    expect(noTty.errors.join("\n")).toContain("poimen config");
  });

  it("keeps terminal statuses readable with and without colors", () => {
    expect(createTerminalPresentation(false).line("success", "✓ detected")).toBe("✓ detected");
    expect(createTerminalPresentation(true).line("success", "✓ detected")).toContain("\u001b[");
    expect(colorsEnabled({ NO_COLOR: "1" }, true)).toBe(false);
    expect(colorsEnabled({ NO_COLOR: "" }, true)).toBe(false);
    expect(colorsEnabled({}, false)).toBe(false);
  });
});
