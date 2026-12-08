import { afterEach, describe, expect, it, mock } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { isPromptCancellation, runSetupCommand, SetupServices } from "../../src/commands/setup-command.js";
import {
  applyPreparedPlan,
  postValidateConfiguration,
  prepareConfigurationCommand,
  runConfigCommand,
  validatePreparedConfiguration,
} from "../../src/commands/config-command.js";
import type { AgentDetection } from "../../src/config/local-config.js";
import { colorsEnabled, createTerminalPresentation } from "../../src/ui/terminal.js";
import { SetupPrompts } from "../../src/ui/setup-prompts.js";
import type { RepoRegistrationPrompts } from "../../src/ui/repo-prompts.js";
import { cleanup, initRepoAt, makeDeps as baseMakeDeps, makePlainDir, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { requestBack } from "../../src/ui/navigation.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });
function makeDeps(overrides: Parameters<typeof baseMakeDeps>[0] = {}) {
  return baseMakeDeps({ probeVersion: (command) => ({ ok: true, output: `${command} 1.2.3` }), ...overrides });
}
function repo(name = "setup-project") { const root = makeRepo(); dirs.push(root); fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name })); return root; }
function prompts(overrides: Partial<Record<keyof SetupPrompts, any>> = {}): SetupPrompts {
  return {
    agents: async () => ["claude-code"], namespace: async (value: string) => value,
    mode: async () => "standalone", workspaceRole: async () => "root",
    repoId: async () => "setup-project", workspaceId: async () => "setup-workspace", ...overrides,
  };
}
function exitPrompt(): Error { const error = new Error("User force closed the prompt"); error.name = "ExitPromptError"; return error; }
function aborting(stage: keyof SetupPrompts): SetupPrompts { return prompts({ [stage]: async () => { throw exitPrompt(); } }); }
function registrationPrompts(overrides: Partial<RepoRegistrationPrompts> = {}): RepoRegistrationPrompts {
  return {
    addReposNow: async () => false,
    repoPath: async () => "",
    repoId: async (value) => value ?? "source-repo",
    repoDisplayName: async (value) => value ?? "Source Repo",
    repoType: async (value) => value,
    addAnotherRepo: async () => false,
    ...overrides,
  };
}
function services(detectRuntime: SetupServices["detectRuntime"]): SetupServices {
  return {
    prepareConfiguration: prepareConfigurationCommand,
    validateConfiguration: validatePreparedConfiguration,
    applyPlan: applyPreparedPlan,
    postValidateConfiguration,
    detectRuntime,
  };
}

describe("poimen setup", () => {
  it("does not warn about optional beta agents that are not installed", async () => {
    const root = repo("selective-agent"); const t = makeDeps();
    const runtime = services(descriptor => descriptor.adapter.id === "claude-code"
      ? { installed: true, available: true, verificationStatus: "passed", version: "1.2.3" }
      : { installed: false, available: false, verificationStatus: "pending" });
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, prompts(), undefined, runtime, registrationPrompts())).toBe(0);
    const printed = t.output.join("\n");
    expect(printed).not.toMatch(/beta AI coding agents? (was|were) not detected/i);
    expect(printed).toContain("Poimen Setup");
  });

  it("filters the Other integration sentinel without aborting setup or writing a connection", async () => {
    const root = repo(); const t = makeDeps();
    const integrationPrompts: any = {
      configureNow: async () => true,
      catalogSelection: async () => ["__other__"],
    };
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, prompts(), undefined, undefined, registrationPrompts(), integrationPrompts)).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8"));
    expect(project.integrations.connections).toEqual({});
    expect(t.output.join("\n")).toMatch(/classif/i);
  });

  it("stops with zero writes when no supported agent is detected", async () => {
    const root = repo(); const before = snapshot(root); const t = baseMakeDeps();
    let prompted = false;
    expect(await runSetupCommand(
      root,
      { dryRun: false },
      t.deps,
      prompts({ agents: async () => { prompted = true; return ["claude-code"]; } }),
    )).toBe(1);
    expect(prompted).toBe(false);
    expect(snapshot(root)).toEqual(before);
    expect(t.errors.join("\n")).toContain("ERROR  No beta-supported AI coding agents were detected");
    expect(t.errors.join("\n")).toContain("No files were changed.");
    expect(t.errors.join("\n")).toContain("poimen setup");
  });

  it.each([
    [["codex"], "codex"],
    [["gemini-cli"], "gemini-cli"],
    [["claude-code", "codex"], "claude-code"],
  ] as const)("supports detected-agent selection %j", async (available, selected) => {
    const root = repo(); const t = makeDeps(); let choices: any[] = [];
    const setupServices = services((descriptor) => ({
      installed: available.includes(descriptor.adapter.id as any),
      available: available.includes(descriptor.adapter.id as any),
      verificationStatus: available.includes(descriptor.adapter.id as any) ? "passed" : "pending",
      ...(available.includes(descriptor.adapter.id as any) ? { version: "1.2.3" } : {}),
    }));
    expect(await runSetupCommand(
      root,
      { dryRun: true },
      t.deps,
      prompts({ agents: async (received: any[]) => { choices = received; return [selected]; } }),
      undefined,
      setupServices,
    )).toBe(0);
    expect(choices.map((choice) => choice.value)).toEqual([...available]);
    if (available.length === 1) expect(choices[0]?.checked).toBe(true);
  });

  it("defensively rejects an injected empty selection with zero writes", async () => {
    const root = repo(); const before = snapshot(root); const t = makeDeps();
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, prompts({ agents: async () => [] }))).toBe(1);
    expect(snapshot(root)).toEqual(before);
    expect(t.errors).toContain("ERROR  Select at least one detected AI coding agent");
    expect(t.errors.join("\n")).toContain("No files were changed.");
  });

  it("configures a first-time standalone repo with the default namespace", async () => {
    const root = repo(); const t = makeDeps({ probeVersion: () => ({ ok: true, output: "2.1.205 (Claude Code)" }) });
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, prompts({ repoId: async () => { throw new Error("high-confidence repo ID should not prompt"); } }))).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
    expect(project.namespace.id).toBe("poimen"); expect(project.mode).toBe("standalone");
    expect(project.ai_agents["claude-code"].enabled).toBe(true);
    expect(t.output.join("\n")).not.toContain("Poimen CLI v0.1.0");
    expect(t.output.join("\n")).not.toContain("████");
    expect(t.output.join("\n")).toContain("Poimen setup completed");
    expect(t.output.join("\n")).toContain("Readiness and next action");
    expect(t.output.join("\n")).toContain("Optional —");
    expect(t.output.join("\n")).toContain("poimen status");
    expect(t.output.join("\n")).toContain(`Target repository\n  ${path.resolve(root)}`);
    expect(t.output.join("\n")).toContain("TRACKED / PORTABLE");
    expect(t.output.join("\n")).toContain("MACHINE-LOCAL");
    expect(t.output.join("\n")).toContain("AGENT-NATIVE");
    expect(t.output.join("\n")).toContain("CREDENTIALS");
  });

  it("uses the recommended namespace without asking for custom text and keeps customization available", async () => {
    const defaultRoot = repo();
    expect(await runSetupCommand(defaultRoot, { dryRun: true }, makeDeps().deps, prompts({
      useDefaultNamespace: async (initial: boolean) => { expect(initial).toBe(true); return true; },
      namespace: async () => { throw new Error("custom namespace must not be requested"); },
    }))).toBe(0);

    const customRoot = repo();
    expect(await runSetupCommand(customRoot, { dryRun: true }, makeDeps().deps, prompts({
      useDefaultNamespace: async () => false,
      namespace: async () => "acme",
    }))).toBe(0);
  });

  it("restores the namespace choice as a boolean when Back returns from custom namespace", async () => {
    const defaults: boolean[] = [];
    const p = prompts({
      useDefaultNamespace: async (initial: boolean) => { defaults.push(initial); return defaults.length > 1; },
      namespace: async () => requestBack(),
    });
    expect(await runSetupCommand(repo(), { dryRun: true }, makeDeps().deps, p)).toBe(0);
    expect(defaults).toEqual([true, false]);
  });

  it("Quick Setup via --quick skips the experience and namespace questions and uses the default namespace", async () => {
    const root = repo(); const t = makeDeps();
    const p = prompts({
      experience: async () => { throw new Error("experience must not be requested with --quick"); },
      useDefaultNamespace: async () => { throw new Error("namespace choice must not be requested in Quick Setup"); },
      namespace: async () => { throw new Error("custom namespace must not be requested in Quick Setup"); },
    });
    expect(await runSetupCommand(root, { dryRun: false, quick: true }, t.deps, p)).toBe(0);
    expect(fs.existsSync(path.join(root, ".poimen-project/project.yaml"))).toBe(true);
    expect(t.output.join("\n")).toContain("Quick Setup");
  });

  it("Quick Setup chosen interactively behaves like --quick; Advanced keeps the namespace question", async () => {
    const quickRoot = repo();
    expect(await runSetupCommand(quickRoot, { dryRun: true }, makeDeps().deps, prompts({
      experience: async () => "quick" as const,
      useDefaultNamespace: async () => { throw new Error("must not ask in Quick Setup"); },
    }))).toBe(0);

    let asked = false;
    expect(await runSetupCommand(repo(), { dryRun: true }, makeDeps().deps, prompts({
      experience: async () => "advanced" as const,
      useDefaultNamespace: async () => { asked = true; return true; },
    }))).toBe(0);
    expect(asked).toBe(true);
  });

  it("supports workspace-root setup, a valid custom namespace, and multiple agents", async () => {
    const root = repo("acme-sdlc"); const t = makeDeps();
    const p = prompts({ agents: async () => ["claude-code", "codex"], namespace: async () => "acme", mode: async () => "workspace", workspaceRole: async () => "root", workspaceId: async () => "third-party-vendors" });
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, p, undefined, undefined, registrationPrompts())).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".acme-project/project.yaml"), "utf8"));
    expect(project).toMatchObject({ namespace: { id: "acme" }, mode: "workspace", repo: { id: "acme-sdlc" }, workspace: { id: "third-party-vendors", role: "root" } });
    expect(Object.keys(project.ai_agents)).toEqual(expect.arrayContaining(["claude-code", "codex"]));
  });

  it("does not write on cancellation or dry-run", async () => {
    const cancelled = repo(); const before = snapshot(cancelled); const t = makeDeps({ confirm: async () => false });
    expect(await runSetupCommand(cancelled, { dryRun: false }, t.deps, prompts())).toBe(1);
    expect(t.output).toContain("Setup cancelled. No files were changed.");
    expect(t.errors).toEqual([]); expect(snapshotsEqual(before, snapshot(cancelled))).toBe(true);
    const dry = repo(); const dryBefore = snapshot(dry);
    expect(await runSetupCommand(dry, { dryRun: true }, makeDeps().deps, prompts())).toBe(0);
    expect(snapshotsEqual(dryBefore, snapshot(dry))).toBe(true);
  });

  it("uses Back to revisit the previous setup step with its value restored and zero writes", async () => {
    const root = repo();
    const before = snapshot(root);
    const namespaceDefaults: string[] = [];
    let modeCalls = 0;
    const p = prompts({
      namespace: async (initial: string) => {
        namespaceDefaults.push(initial);
        return namespaceDefaults.length === 1 ? "poimen" : "acme";
      },
      mode: async () => {
        modeCalls += 1;
        if (modeCalls === 1) requestBack();
        return "standalone";
      },
    });

    expect(await runSetupCommand(root, { dryRun: true }, makeDeps().deps, p)).toBe(0);
    expect(namespaceDefaults).toEqual(["poimen", "poimen"]);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("returns from workspace role to mode and clears workspace-only downstream answers", async () => {
    const root = repo();
    const before = snapshot(root);
    const modeDefaults: Array<"standalone" | "workspace"> = [];
    let roleCalls = 0;
    let workspaceIdCalls = 0;
    const p = prompts({
      mode: async (initial: "standalone" | "workspace") => {
        modeDefaults.push(initial);
        return modeDefaults.length === 1 ? "workspace" : "standalone";
      },
      workspaceRole: async () => {
        roleCalls += 1;
        requestBack();
      },
      workspaceId: async () => {
        workspaceIdCalls += 1;
        return "must-not-survive";
      },
    });

    expect(await runSetupCommand(root, { dryRun: true }, makeDeps().deps, p)).toBe(0);
    expect(modeDefaults).toEqual(["standalone", "workspace"]);
    expect(roleCalls).toBe(1);
    expect(workspaceIdCalls).toBe(0);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("is semantically equivalent to advanced config for equivalent values", async () => {
    const setupParent = makePlainDir(); const configParent = makePlainDir(); dirs.push(setupParent, configParent);
    const setupRoot = path.join(setupParent, "target"); const configRoot = path.join(configParent, "target");
    initRepoAt(setupRoot); initRepoAt(configRoot);
    fs.writeFileSync(path.join(setupRoot, "package.json"), JSON.stringify({ name: "acme-sdlc" }));
    fs.writeFileSync(path.join(configRoot, "package.json"), JSON.stringify({ name: "acme-sdlc" }));
    const p = prompts({ namespace: async () => "acme", mode: async () => "workspace", workspaceRole: async () => "root", workspaceId: async () => "third-party-vendors" });
    expect(await runSetupCommand(setupRoot, { dryRun: false }, makeDeps().deps, p, undefined, undefined, registrationPrompts())).toBe(0);
    expect(await runConfigCommand(configRoot, { agent: ["claude-code"], namespace: "acme", mode: "workspace", workspaceRole: "root", repoId: "acme-sdlc", workspaceId: "third-party-vendors", dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
    expect(snapshot(setupRoot)).toEqual(snapshot(configRoot));
  });

  it("preselects existing enabled agents and preserves the locked namespace", async () => {
    const root = repo(); await runConfigCommand(root, { agent: ["codex"], namespace: "acme", dryRun: false, yes: false }, makeDeps().deps);
    let choices: any[] = [];
    const p = prompts({ agents: async (received: any[]) => { choices = received; return ["codex"]; }, namespace: async () => { throw new Error("locked namespace must not prompt"); } });
    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, p, undefined, undefined, registrationPrompts())).toBe(0);
    expect(choices.find((choice) => choice.value === "codex")?.checked).toBe(true);
    expect(fs.existsSync(path.join(root, ".poimen"))).toBe(false);
  });

  it("preserves existing stable workspace identity over new repo evidence", async () => {
    const root = repo("original-package");
    await runConfigCommand(root, { agent: ["claude-code"], namespace: "acme", mode: "workspace", workspaceRole: "root", repoId: "stable-repo", workspaceId: "stable-workspace", dryRun: false, yes: false }, makeDeps().deps);
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "conflicting-new-name" }));
    const before = snapshot(root);
    const p = prompts({ agents: async () => ["claude-code"], namespace: async () => { throw new Error("namespace migration is outside setup"); }, mode: async () => { throw new Error("existing mode must be preserved"); }, workspaceRole: async () => { throw new Error("existing role must be preserved"); }, repoId: async () => { throw new Error("existing repo ID must win"); }, workspaceId: async () => { throw new Error("existing workspace ID must win"); } });
    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, p, undefined, undefined, registrationPrompts())).toBe(0);
    expect(snapshot(root)).toEqual(before);
  });

  it("rejects invalid namespaces and non-interactive setup without writing", async () => {
    const root = repo(); const before = snapshot(root);
    const t = makeDeps(); const values = ["INVALID", "poimen"];
    expect(await runSetupCommand(root, { dryRun: true }, t.deps, prompts({ namespace: async () => values.shift()! }))).toBe(0);
    expect(t.errors.join("\n")).toMatch(/Invalid namespace|lower-case kebab-case/);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    const noTty = makeDeps({ isInteractive: () => false });
    expect(await runSetupCommand(root, { dryRun: false }, noTty.deps, prompts())).toBe(1);
    expect(noTty.errors.join("\n")).toContain("poimen config");
    expect(noTty.errors.join("\n")).toMatch(/poimen config --agent <agent-id> --repo-id [a-z0-9<][^\s]* --yes/);
    expect(noTty.errors.join("\n")).not.toContain("--agent <agent-id> --yes");
  });

  it("refuses setup outside a Git work tree with zero writes", async () => {
    const root = makePlainDir(); dirs.push(root);
    const before = snapshot(root); const t = makeDeps();
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, prompts())).toBe(1);
    expect(t.errors.join("\n")).toContain("not inside a Git work tree");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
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
    expect(t.output).toContain("Setup cancelled. No files were changed.");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("handles Ctrl+C during repo identity, workspace identity, and final confirmation", async () => {
    for (const scenario of ["repo", "workspace", "confirm"] as const) {
      const root = makeRepo(); dirs.push(root); const before = snapshot(root); const t = makeDeps(scenario === "confirm" ? { confirm: async () => { throw exitPrompt(); } } : {});
      const p = scenario === "repo" ? aborting("repoId") : scenario === "workspace"
        ? prompts({ mode: async () => "workspace", workspaceId: async () => { throw exitPrompt(); } }) : prompts();
      expect(await runSetupCommand(root, { dryRun: false }, t.deps, p)).toBe(1);
      expect(t.output).toContain("Setup cancelled. No files were changed.");
      expect(t.errors).toEqual([]); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    }
  });

  it("handles Ctrl+C during workspace role before configuration or materialization", async () => {
    const root = repo();
    await runConfigCommand(root, {
      agent: ["claude-code"],
      mode: "workspace",
      workspaceRole: "root",
      repoId: "setup-project",
      workspaceId: "setup-workspace",
      dryRun: false,
      yes: false,
    }, makeDeps().deps);
    const projectFile = path.join(root, ".poimen-project/project.yaml");
    fs.writeFileSync(projectFile, fs.readFileSync(projectFile, "utf8").replace("\n  role: root\n", "\n"));
    const before = snapshot(root); const t = makeDeps();
    const prepareConfiguration = mock.fn<SetupServices["prepareConfiguration"]>();
    const setupServices: SetupServices = {
      prepareConfiguration,
      validateConfiguration: validatePreparedConfiguration,
      applyPlan: applyPreparedPlan,
      postValidateConfiguration,
      detectRuntime: () => ({ installed: false, available: false, verificationStatus: "pending" }),
    };

    expect(await runSetupCommand(
      root,
      { dryRun: false },
      t.deps,
      prompts({
        mode: async () => { throw new Error("existing workspace mode must be preserved"); },
        workspaceRole: async () => { throw exitPrompt(); },
      }),
      undefined,
      setupServices,
    )).toBe(1);

    expect(isPromptCancellation(exitPrompt())).toBe(true);
    expect(prepareConfiguration).not.toHaveBeenCalled();
    expect(t.output).toContain("Setup cancelled. No files were changed.");
    expect(t.errors).toEqual([]);
    expect(snapshot(root)).toEqual(before);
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

  it("prompts before persisting low-confidence repo and workspace identities", async () => {
    // Nest the repo under a named parent: the root-role workspace-id inference
    // derives a medium-confidence default from the parent directory name, and
    // on macOS os.tmpdir()'s parent segment is the single letter "T", which is
    // not a valid ID. A named parent keeps the low-confidence default present
    // on every OS.
    const parent = makePlainDir(); dirs.push(parent);
    const root = path.join(parent, "control-repo"); initRepoAt(root);
    let repoDefault: string | undefined; let workspaceDefault: string | undefined;
    const p = prompts({ repoId: async (value?: string) => { repoDefault = value; return "confirmed-repo"; }, mode: async () => "workspace", workspaceId: async (value?: string) => { workspaceDefault = value; return "confirmed-workspace"; } });
    await runSetupCommand(root, { dryRun: true }, makeDeps().deps, p, undefined, undefined, registrationPrompts());
    expect(repoDefault).toBeTruthy(); expect(workspaceDefault).toBeTruthy();
    expect(fs.existsSync(path.join(root, ".poimen-project"))).toBe(false);
  });

  it("asks when multiple credible workspace connections make workspace identity ambiguous", async () => {
    const root = repo();
    await runConfigCommand(root, { agent: ["claude-code"], mode: "workspace", workspaceRole: "member", repoId: "member-repo", workspaceId: "workspace-a", dryRun: false, yes: false }, makeDeps().deps);
    const localPath = path.join(root, ".poimen-local/config.yaml");
    const original = fs.readFileSync(localPath, "utf8");
    fs.writeFileSync(localPath, original.replace("workspace_connections: {}", "workspace_connections:\n  workspace-a:\n    path: A\n  workspace-b:\n    path: B"));
    const before = snapshot(root); let asked = false; const t = makeDeps();
    const p = prompts({ workspaceId: async () => { asked = true; throw exitPrompt(); } });
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, p)).toBe(1);
    expect(asked).toBe(true); expect(snapshot(root)).toEqual(before);
  });

  it("uses one status mapping for the detection summary and agent choices", async () => {
    const root = repo(); let choices: any[] = []; const t = makeDeps();
    const states: Record<string, AgentDetection> = {
      "claude-code": { installed: true, available: true, verificationStatus: "passed", version: "2.1.205" },
      codex: { installed: false, available: true, verificationStatus: "pending" },
      "gemini-cli": { installed: false, available: true, verificationStatus: "failed" },
      "antigravity-cli": { installed: false, available: false, verificationStatus: "pending" },
      "github-copilot": { installed: true, available: false, verificationStatus: "passed", version: "contradictory" },
    };
    const setupServices = services((descriptor) => states[descriptor.adapter.id]!);

    expect(await runSetupCommand(
      root,
      { dryRun: true },
      t.deps,
      prompts({ agents: async (value: any[]) => { choices = value; return ["claude-code"]; } }),
      undefined,
      setupServices,
    )).toBe(0);

    const expected = new Map([
      ["claude-code", "Claude 2.1.205 detected"],
      ["codex", "OpenAI Codex verification pending"],
      ["gemini-cli", "Gemini CLI verification failed"],
      ["antigravity-cli", "Antigravity CLI not available"],
      ["github-copilot", "GitHub Copilot not available"],
    ]);
    for (const choice of choices) {
      expect(choice.name).toBe(expected.get(choice.value));
      expect(t.output).toContain(choice.name);
    }
    expect(choices.find((choice) => choice.value === "claude-code")?.checked).toBe(false);
    expect(choices.find((choice) => choice.value === "gemini-cli")?.checked).toBe(false);
    expect(choices.find((choice) => choice.value === "antigravity-cli")).toBeUndefined();
    expect(choices.find((choice) => choice.value === "github-copilot")).toBeUndefined();
    expect(t.output.join("\n")).not.toContain("Antigravity CLI not available");
    expect(t.output.join("\n")).not.toContain("GitHub Copilot not available");
    expect(t.output.join("\n")).not.toContain("beta AI coding agents were not detected.");
    expect(t.output.join("\n")).not.toContain("\u001b[");
  });

  it("labels setup review and file changes separately and stays within configuration scope", async () => {
    const root = repo(); const t = makeDeps(); await runSetupCommand(root, { dryRun: false }, t.deps, prompts());
    const output = t.output.join("\n"); expect(output).toContain("Review setup"); expect(output).toContain("Planned changes"); expect(output).toContain("Detailed file preview");
    expect(fs.existsSync(path.join(root, ".poimen-project/knowledge"))).toBe(false);
    expect(fs.existsSync(path.join(root, ".poimen-project/tasks"))).toBe(false);
  });

});
