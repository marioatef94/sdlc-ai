import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { isPromptCancellation, runSetupCommand } from "../../src/commands/setup-command.js";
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
function exitPrompt(): Error { const error = new Error("User force closed the prompt"); error.name = "ExitPromptError"; return error; }
function aborting(stage: keyof SetupPrompts): SetupPrompts { return prompts({ [stage]: async () => { throw exitPrompt(); } }); }

describe("poimen setup", () => {
  it("configures a first-time standalone repository with the default namespace", async () => {
    const root = repo(); const t = makeDeps({ probeVersion: () => ({ ok: true, output: "2.1.205 (Claude Code)" }) });
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, prompts({ repositoryId: async () => { throw new Error("high-confidence repository ID should not prompt"); } }))).toBe(0);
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
    expect(t.output.join("\n")).toContain("Setup cancelled."); expect(snapshotsEqual(before, snapshot(cancelled))).toBe(true);
    const dry = repo(); const dryBefore = snapshot(dry);
    expect(await runSetupCommand(dry, { dryRun: true }, makeDeps().deps, prompts())).toBe(0);
    expect(snapshotsEqual(dryBefore, snapshot(dry))).toBe(true);
  });

  it("is semantically equivalent to advanced config for equivalent values", async () => {
    const setupParent = makeRepo(); const configParent = makeRepo(); dirs.push(setupParent, configParent);
    const setupRoot = path.join(setupParent, "target"); const configRoot = path.join(configParent, "target");
    fs.mkdirSync(setupRoot); fs.mkdirSync(configRoot);
    fs.writeFileSync(path.join(setupRoot, "package.json"), JSON.stringify({ name: "konovo-sdlc" }));
    fs.writeFileSync(path.join(configRoot, "package.json"), JSON.stringify({ name: "konovo-sdlc" }));
    const p = prompts({ namespace: async () => "konovo", mode: async () => "workspace", workspaceRole: async () => "root", workspaceId: async () => "third-party-vendors" });
    expect(await runSetupCommand(setupRoot, { dryRun: false }, makeDeps().deps, p)).toBe(0);
    expect(await runConfigCommand(configRoot, { agent: "claude-code", namespace: "konovo", mode: "workspace", workspaceRole: "root", repositoryId: "konovo-sdlc", workspaceId: "third-party-vendors", dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
    expect(snapshot(setupRoot)).toEqual(snapshot(configRoot));
  });

  it("preselects existing enabled agents and preserves the locked namespace", async () => {
    const root = repo(); await runConfigCommand(root, { agent: "codex", namespace: "konovo", dryRun: false, yes: false }, makeDeps().deps);
    let choices: any[] = [];
    const p = prompts({ agents: async (received: any[]) => { choices = received; return ["codex"]; }, namespace: async () => { throw new Error("locked namespace must not prompt"); } });
    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, p)).toBe(0);
    expect(choices.find((choice) => choice.value === "codex")?.checked).toBe(true);
    expect(fs.existsSync(path.join(root, ".poimen"))).toBe(false);
  });

  it("preserves existing stable workspace identity over new repository evidence", async () => {
    const root = repo("original-package");
    await runConfigCommand(root, { agent: "claude-code", namespace: "konovo", mode: "workspace", workspaceRole: "root", repositoryId: "stable-repo", workspaceId: "stable-workspace", dryRun: false, yes: false }, makeDeps().deps);
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "conflicting-new-name" }));
    const before = snapshot(root);
    const p = prompts({ agents: async () => ["claude-code"], namespace: async () => { throw new Error("namespace migration is outside setup"); }, mode: async () => { throw new Error("existing mode must be preserved"); }, workspaceRole: async () => { throw new Error("existing role must be preserved"); }, repositoryId: async () => { throw new Error("existing repository ID must win"); }, workspaceId: async () => { throw new Error("existing workspace ID must win"); } });
    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, p)).toBe(0);
    expect(snapshot(root)).toEqual(before);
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
    expect(colorsEnabled({ CI: "1" }, true)).toBe(false);
    expect(colorsEnabled({ TERM: "dumb" }, true)).toBe(false);
    for (const tone of ["success", "warning", "error", "active", "muted"] as const) {
      expect(createTerminalPresentation(false).line(tone, `${tone}: status`)).not.toContain("\u001b[");
    }
  });

  it.each(["agents", "namespace", "mode"] as const)("handles Ctrl+C cancellation during %s with zero writes", async (stage) => {
    const root = repo(); const before = snapshot(root); const t = makeDeps();
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, aborting(stage))).toBe(1);
    expect(t.output).toContain("Setup cancelled."); expect(t.output).toContain("No files were changed.");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("handles Ctrl+C during repository identity, workspace identity, and final confirmation", async () => {
    for (const scenario of ["repository", "workspace", "confirm"] as const) {
      const root = makeRepo(); dirs.push(root); const before = snapshot(root); const t = makeDeps(scenario === "confirm" ? { confirm: async () => { throw exitPrompt(); } } : {});
      const p = scenario === "repository" ? aborting("repositoryId") : scenario === "workspace"
        ? prompts({ mode: async () => "workspace", workspaceId: async () => { throw exitPrompt(); } }) : prompts();
      expect(await runSetupCommand(root, { dryRun: false }, t.deps, p)).toBe(1);
      expect(t.output).toContain("Setup cancelled."); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    }
  });

  it("does not misclassify unrelated errors as prompt cancellation", async () => {
    expect(isPromptCancellation(new Error("boom"))).toBe(false);
    await expect(runSetupCommand(repo(), { dryRun: false }, makeDeps().deps, prompts({ agents: async () => { throw new Error("boom"); } }))).rejects.toThrow("boom");
  });

  it("reruns idempotently without rewriting files or changing stable identity", async () => {
    const root = repo(); const p = prompts(); await runSetupCommand(root, { dryRun: false }, makeDeps().deps, p);
    const before = snapshot(root); expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, p)).toBe(0);
    expect(snapshot(root)).toEqual(before);
  });

  it("prompts before persisting low-confidence repository and workspace identities", async () => {
    const root = makeRepo(); dirs.push(root); let repositoryDefault: string | undefined; let workspaceDefault: string | undefined;
    const p = prompts({ repositoryId: async (value?: string) => { repositoryDefault = value; return "confirmed-repo"; }, mode: async () => "workspace", workspaceId: async (value?: string) => { workspaceDefault = value; return "confirmed-workspace"; } });
    await runSetupCommand(root, { dryRun: true }, makeDeps().deps, p);
    expect(repositoryDefault).toBeTruthy(); expect(workspaceDefault).toBe("confirmed-repo");
    expect(fs.existsSync(path.join(root, ".poimen-project"))).toBe(false);
  });

  it("asks when multiple credible workspace connections make workspace identity ambiguous", async () => {
    const root = repo();
    await runConfigCommand(root, { agent: "claude-code", mode: "workspace", workspaceRole: "member", repositoryId: "member-repo", workspaceId: "workspace-a", dryRun: false, yes: false }, makeDeps().deps);
    const localPath = path.join(root, ".poimen-local/config.yaml");
    const original = fs.readFileSync(localPath, "utf8");
    fs.writeFileSync(localPath, original.replace("workspace_connections: {}", "workspace_connections:\n  workspace-a:\n    path: A\n  workspace-b:\n    path: B"));
    const before = snapshot(root); let asked = false; const t = makeDeps();
    const p = prompts({ workspaceId: async () => { asked = true; throw exitPrompt(); } });
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, p)).toBe(1);
    expect(asked).toBe(true); expect(snapshot(root)).toEqual(before);
  });

  it("presents one verified recommendation and honest pending agent states", async () => {
    const root = repo(); let choices: any[] = [];
    const t = makeDeps({ probeVersion: (command) => command === "claude" ? { ok: true, output: "2.1.205 (Claude Code)" } : { ok: false, output: "not found" } });
    await runSetupCommand(root, { dryRun: true }, t.deps, prompts({ agents: async (value: any[]) => { choices = value; return ["claude-code"]; } }));
    expect(choices.find((choice) => choice.value === "claude-code")?.checked).toBe(true);
    expect(t.output.join("\n")).toContain("Claude Code 2.1.205 detected");
    expect(t.output.join("\n")).toContain("not detected (verification pending)");
  });

  it("labels setup review and file changes separately and stays within configuration scope", async () => {
    const root = repo(); const t = makeDeps(); await runSetupCommand(root, { dryRun: false }, t.deps, prompts());
    const output = t.output.join("\n"); expect(output).toContain("Review setup"); expect(output).toContain("Planned file changes");
    expect(fs.existsSync(path.join(root, ".poimen-project/knowledge"))).toBe(false);
    expect(fs.existsSync(path.join(root, ".poimen-project/tasks"))).toBe(false);
  });
});
