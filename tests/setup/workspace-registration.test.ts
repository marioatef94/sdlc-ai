import { afterEach, describe, expect, it, mock } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import {
  applyPreparedPlan,
  postValidateConfiguration,
  prepareConfigurationCommand,
  runConfigCommand,
  validatePreparedConfiguration,
} from "../../src/commands/config-command.js";
import { runSetupCommand, type SetupServices } from "../../src/commands/setup-command.js";
import type { SetupPrompts } from "../../src/ui/setup-prompts.js";
import type { RepoRegistrationPrompts } from "../../src/ui/repo-prompts.js";
import type { IntegrationPrompts } from "../../src/ui/integration-prompts.js";
import type { IntegrationConfigurationInput } from "../../src/integrations/configuration.js";
import type { RepoRegistrationInput } from "../../src/workspace/repo-registration.js";
import { cleanup, makeDeps as baseMakeDeps, makeRepo, snapshot } from "../helpers.js";

const dirs: string[] = [];
function makeDeps(overrides: Parameters<typeof baseMakeDeps>[0] = {}) {
  return baseMakeDeps({ probeVersion: (command) => ({ ok: true, output: `${command} 1.2.3` }), ...overrides });
}
afterEach(() => {
  mock.restoreAll();
  while (dirs.length) cleanup(dirs.pop()!);
});

function controlRepo(name = "control-repo"): string {
  const root = makeRepo(); dirs.push(root);
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name }));
  return root;
}

function sourceRepo(name: string): string {
  const root = makeRepo(); dirs.push(root);
  spawnSync("git", ["init", "-q", root], { shell: false });
  fs.writeFileSync(path.join(root, "README.md"), `# ${name}\n`);
  return root;
}

function setupPrompts(mode: "standalone" | "workspace", role: "root" | "member" = "root"): SetupPrompts {
  return {
    agents: async () => ["claude-code"],
    namespace: async (value) => value,
    mode: async () => mode,
    workspaceRole: async () => role,
    repoId: async (value) => value ?? "control-repo",
    workspaceId: async () => "platform-workspace",
  };
}

function registrationPrompts(
  entries: readonly RepoRegistrationInput[],
  overrides: Partial<RepoRegistrationPrompts> = {},
): RepoRegistrationPrompts {
  let index = 0;
  return {
    addReposNow: async () => entries.length > 0,
    repoPath: async () => entries[index]?.path ?? "",
    repoId: async (value) => entries[index]?.id ?? value ?? "",
    repoDisplayName: async (value) => entries[index]?.displayName ?? value ?? "",
    repoType: async () => entries[index]?.repoType ?? "unspecified",
    knowledgePlacementPolicy: async () => entries[index]?.knowledgePlacementPolicy ?? "target-repo",
    confirmRoutingOnly: async () => true,
    repoEnabled: async () => {
      const enabled = entries[index]?.enabled ?? true;
      index += 1;
      return enabled;
    },
    addAnotherRepo: async () => index < entries.length,
    ...overrides,
  };
}

function setupServices(overrides: Partial<SetupServices> = {}): SetupServices {
  return {
    prepareConfiguration: prepareConfigurationCommand,
    validateConfiguration: validatePreparedConfiguration,
    applyPlan: applyPreparedPlan,
    postValidateConfiguration,
    detectRuntime: () => ({ installed: true, available: true, verificationStatus: "passed", version: "1.2.3" }),
    ...overrides,
  };
}

function integrationPrompts(input: IntegrationConfigurationInput, runtime = false): IntegrationPrompts {
  return {
    configureNow: async () => true,
    capability: async () => input.capability,
    provider: async () => input.provider,
    agents: async () => input.agents,
    enabled: async () => input.enabled,
    activation: async () => input.activation,
    classification: async () => input.classification,
    connectionReference: async () => input.connectionReference ?? "",
    connected: async () => runtime && input.connected === true,
    authenticated: async () => runtime && input.authenticated === true,
    available: async () => runtime && input.available === true,
    verified: async () => runtime && input.verified === true,
    addAnother: async () => false,
  };
}

function project(root: string) {
  return parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
}

function local(root: string) {
  return parseYaml(fs.readFileSync(path.join(root, ".poimen-local/config.yaml"), "utf8"));
}

describe("workspace-aware setup registration", () => {
  it("routes config --integration into the action-based management journey", async () => {
    const root = controlRepo();
    await runSetupCommand(
      root, { dryRun: false }, makeDeps().deps, setupPrompts("standalone"), undefined,
      setupServices(), registrationPrompts([]),
    );
    let opened = false;
    const prompts = integrationPrompts({
      capability: "source-control",
      provider: "github",
      agents: ["claude-code"],
      enabled: true,
      activation: "on-demand",
      classification: "optional",
      permissions: {},
    });
    prompts.action = async () => { opened = true; return "verify"; };
    const t = makeDeps();
    expect(await runConfigCommand(
      root,
      { agent: [], integration: true, dryRun: true, yes: false },
      t.deps,
      undefined,
      registrationPrompts([]),
      prompts,
    )).toBe(0);
    expect(opened).toBe(true);
    expect(t.output.join("\n")).toContain("Preview");
    expect(t.output.join("\n")).toContain("Dry run: no files were changed.");
  });

  it("setup can configure an optional integration without storing credentials", async () => {
    const root = controlRepo();
    const input: IntegrationConfigurationInput = {
      capability: "source-control",
      provider: "github",
      agents: ["claude-code"],
      enabled: true,
      activation: "on-demand",
      classification: "optional",
      permissions: {},
      connectionReference: "work-github-mcp",
    };
    expect(await runSetupCommand(
      root, { dryRun: false }, makeDeps().deps, setupPrompts("standalone"), undefined,
      setupServices(), registrationPrompts([]), integrationPrompts(input),
    )).toBe(0);
    expect(project(root).integrations.connections.github).toMatchObject({
      enabled: true,
      capabilities: ["issue-tracker", "source-control"],
      allowed_agents: ["claude-code"],
      classification: "optional",
      configuration_owner: "agent-native",
    });
    expect(local(root).integration_readiness.github.agents["claude-code"]).toMatchObject({
      status: "pending",
      verified_at: null,
      evidence: null,
    });
    expect(JSON.stringify({ project: project(root), local: local(root) })).not.toMatch(/token|password|secret/i);
  });

  it("config does not accept manual connection answers as verification evidence", async () => {
    const root = controlRepo();
    await runSetupCommand(
      root, { dryRun: false }, makeDeps().deps, setupPrompts("standalone"), undefined,
      setupServices(), registrationPrompts([]),
    );
    const input: IntegrationConfigurationInput = {
      capability: "source-control",
      provider: "github",
      agents: ["claude-code"],
      enabled: true,
      activation: "on-demand",
      classification: "optional",
      permissions: {},
      connectionReference: "verified-github",
      connected: true,
      authenticated: true,
      available: true,
      verified: true,
    };
    expect(await runConfigCommand(
      root,
      { agent: [], integration: true, dryRun: false, yes: false },
      makeDeps().deps,
      undefined,
      registrationPrompts([]),
      integrationPrompts(input, true),
    )).toBe(0);
    expect(project(root).integrations.connections.github).toMatchObject({ enabled: true });
    expect(local(root).integration_readiness.github.agents["claude-code"]).toMatchObject({
      status: "pending",
      verified_at: null,
      evidence: null,
    });
  });

  it("setup aborts without writing when a reviewed file is created during confirmation (R03)", async () => {
    const root = controlRepo();
    const edited = "# Notes written by another editor while setup was waiting\n";
    const t = makeDeps({ confirm: async (question: string) => { if (/Apply this setup/.test(question)) fs.writeFileSync(path.join(root, "CLAUDE.md"), edited); return true; } });
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("standalone"), undefined, setupServices(), registrationPrompts([]))).toBe(1);
    expect(t.errors.join("\n")).toContain("Files changed while the plan was being reviewed");
    expect(t.errors.join("\n")).toContain("CLAUDE.md");
    expect(fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8")).toBe(edited);
    expect(fs.existsSync(path.join(root, ".poimen"))).toBe(false);
  });

  it("setup aborts when a planned file is created while an earlier setup prompt is open (R03)", async () => {
    const root = controlRepo();
    const edited = "# Written while the integrations prompt was open\n";
    const t = makeDeps();
    // Another editor creates CLAUDE.md while the user is still answering "configure integrations?".
    const prompts: IntegrationPrompts = { ...integrationPrompts({} as IntegrationConfigurationInput), configureNow: async () => { fs.writeFileSync(path.join(root, "CLAUDE.md"), edited); return false; } };
    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("standalone"), undefined, setupServices(), registrationPrompts([]), prompts)).toBe(1);
    expect(t.errors.join("\n")).toContain("CLAUDE.md");
    expect(fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8")).toBe(edited);
  });

  it("standalone setup never offers repo registration and renders native handoff", async () => {
    const root = controlRepo(); const t = makeDeps();
    const repoPrompts = registrationPrompts([], {
      addReposNow: async () => { throw new Error("standalone setup must not ask"); },
    });

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("standalone"), undefined, setupServices(), repoPrompts)).toBe(0);

    expect(t.output.join("\n")).toContain("/poimen-knowledge --here");
    expect(t.output.join("\n")).not.toContain("poimen workspace");
  });

  it("workspace control setup can skip registration and stays within config", async () => {
    const root = controlRepo(); const t = makeDeps();
    const repoPrompts = registrationPrompts([], { addReposNow: async () => false });

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), repoPrompts)).toBe(0);

    expect(project(root).workspace.repos).toEqual([]);
    expect(local(root).repo_connections).toEqual({});
    expect(t.output.join("\n")).toContain("This workspace has no source repositories yet.");
    expect(t.output.join("\n")).toContain("poimen repo add");
    expect(t.output.join("\n")).not.toContain("poimen workspace");
  });

  it("can register a repo through config after registration was skipped during setup", async () => {
    const root = controlRepo();
    const source = sourceRepo("Later Source");
    const setup = makeDeps();
    expect(await runSetupCommand(
      root,
      { dryRun: false },
      setup.deps,
      setupPrompts("workspace"),
      undefined,
      setupServices(),
      registrationPrompts([]),
    )).toBe(0);
    expect(project(root).workspace.repos).toEqual([]);

    const beforeProject = project(root);
    const beforeLocal = local(root);
    const confirm = mock.fn(async () => true);
    const config = makeDeps({ confirm });
    const input: RepoRegistrationInput = {
      path: source,
      id: "later-source",
      displayName: "Later Source",
      repoType: "library",
      knowledgePlacementPolicy: "reference-only",
      enabled: false,
      base_branch: "master",
    } as RepoRegistrationInput;
    expect(await runConfigCommand(
      root,
      { agent: [], manageRepos: true, dryRun: false, yes: false },
      config.deps,
      undefined,
      registrationPrompts([input]),
    )).toBe(0);

    const afterProject = project(root);
    const afterLocal = local(root);
    expect(afterProject.workspace.repos).toContainEqual({
      id: "later-source",
      display_name: "Later Source",
      enabled: false,
      base_branch: "master",
      classification: { repo_type: "library", source: "human", status: "confirmed" },
      knowledge: {
        initialization_status: "registered",
        placement_policy: "reference-only",
      },
    });
    expect(afterLocal.repo_connections["later-source"].path).toBe(fs.realpathSync.native(source));
    expect(afterProject.ai_agents).toEqual(beforeProject.ai_agents);
    expect(afterProject.onboarding).toEqual(beforeProject.onboarding);
    expect(afterLocal.agents).toEqual(beforeLocal.agents);
    expect(config.output.join("\n")).toContain("REPO ID");
    expect(config.output.join("\n")).toContain("Knowledge placement");
    expect(config.output.join("\n")).toContain("reference-only");
    expect(config.output.join("\n")).toMatch(/Enabled\s+No/);
    expect(config.output.join("\n")).toContain("ACTION");
    expect(config.output.join("\n")).toContain("source repo registered");
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm).toHaveBeenCalledWith("Save these configuration changes? [Y/n]");
  });

  it("config repo management writes nothing when its preview is rejected", async () => {
    const root = controlRepo();
    const source = sourceRepo("Rejected Source");
    await runSetupCommand(
      root,
      { dryRun: false },
      makeDeps().deps,
      setupPrompts("workspace"),
      undefined,
      setupServices(),
      registrationPrompts([]),
    );
    const before = snapshot(root);
    const config = makeDeps({ confirm: async () => false });
    const input: RepoRegistrationInput = {
      path: source,
      id: "rejected-source",
      displayName: "Rejected Source",
      repoType: "service",
      knowledgePlacementPolicy: "target-repo",
      enabled: true,
      base_branch: "master",
    } as RepoRegistrationInput;

    expect(await runConfigCommand(
      root,
      { agent: [], manageRepos: true, dryRun: false, yes: false },
      config.deps,
      undefined,
      registrationPrompts([input]),
    )).toBe(1);
    expect(snapshot(root)).toEqual(before);
    expect(config.output).toContain("Configuration cancelled. No files were changed.");
  });

  it("explains placement and returns safely when reference-only confirmation is rejected", async () => {
    const root = controlRepo();
    const source = sourceRepo("Placement Source");
    await runSetupCommand(
      root, { dryRun: false }, makeDeps().deps, setupPrompts("workspace"),
      undefined, setupServices(), registrationPrompts([]),
    );
    const selections = ["reference-only", "target-repo"] as const;
    let selection = 0;
    const confirmRoutingOnly = mock.fn(async () => false);
    const config = makeDeps({ confirm: async () => true });
    const input: RepoRegistrationInput = {
      path: source, id: "placement-source", displayName: "Placement Source",
      repoType: "service", knowledgePlacementPolicy: "target-repo", enabled: true,
    };
    expect(await runConfigCommand(
      root,
      { agent: [], manageRepos: true, dryRun: false, yes: false },
      config.deps,
      undefined,
      registrationPrompts([input], {
        knowledgePlacementPolicy: async () => selections[selection++] ?? "target-repo",
        confirmRoutingOnly,
      }),
    )).toBe(0);
    expect(confirmRoutingOnly).toHaveBeenCalledOnce();
    expect(project(root).workspace.repos[0].knowledge.placement_policy).toBe("target-repo");
    expect(config.output.join("\n")).toContain("Knowledge placement determines");
    expect(config.output.join("\n")).toContain("Reference-only registration permits only explicit");
    expect(config.output.join("\n")).toContain("Select the knowledge placement again");
  });

  it("workspace member compatibility mode never offers control-repo registration", async () => {
    const root = controlRepo(); const t = makeDeps();
    const repoPrompts = registrationPrompts([], {
      addReposNow: async () => { throw new Error("workspace members must not ask"); },
    });

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace", "member"), undefined, setupServices(), repoPrompts)).toBe(0);

    expect(project(root).workspace.role).toBe("member");
    expect(t.output.join("\n")).toContain("does not control the workspace registry");
  });

  it("registers one repo atomically with portable metadata and a local binding", async () => {
    const root = controlRepo(); const source = sourceRepo("API"); const sourceBefore = snapshot(source); const t = makeDeps();
    const input: RepoRegistrationInput = {
      path: path.relative(root, source),
      id: "external-api",
      displayName: "External API",
      repoType: "service",
    };

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([input]))).toBe(0);

    expect(project(root).workspace.repos).toContainEqual({
      id: "external-api",
      display_name: "External API",
      enabled: true,
      base_branch: "master",
      classification: { repo_type: "service", source: "human", status: "confirmed" },
      knowledge: {
        initialization_status: "registered",
        placement_policy: "target-repo",
      },
    });
    expect(JSON.stringify(project(root))).not.toContain(fs.realpathSync.native(source));
    expect(local(root).repo_connections["external-api"].path).toBe(fs.realpathSync.native(source));
    expect(snapshot(source)).toEqual(sourceBefore);
    expect(t.output.join("\n")).toContain("REPO ID");
    expect(t.output.join("\n")).toContain("/poimen-knowledge repo --id external-api");
    expect(t.output.join("\n")).not.toContain("poimen workspace");
  });

  it("registers multiple repos in one consolidated setup plan", async () => {
    const root = controlRepo(); const api = sourceRepo("API"); const web = sourceRepo("Web");
    const inputs: RepoRegistrationInput[] = [
      { path: api, id: "external-api", displayName: "External API", repoType: "service" },
      { path: web, id: "partner-web", displayName: "Partner Web", repoType: "web-application" },
    ];
    const t = makeDeps();

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts(inputs))).toBe(0);

    expect(project(root).workspace.repos.map((entry: any) => entry.id)).toEqual(["external-api", "partner-web"]);
    expect(Object.keys(local(root).repo_connections)).toEqual(["external-api", "partner-web"]);
    expect(t.output.join("\n")).toContain("2 repos prepared for registration");
    expect(t.output.join("\n")).toContain("external-api");
    expect(t.output.join("\n")).toContain("Run one Workspace Knowledge command, not all of them.");
  });

  it("preserves existing registrations and lets a safe rerun add another repo", async () => {
    const root = controlRepo(); const first = sourceRepo("First"); const second = sourceRepo("Second");
    const firstInput: RepoRegistrationInput = { path: first, id: "first-service", displayName: "First Service", repoType: "service" };
    const secondInput: RepoRegistrationInput = { path: second, id: "second-library", displayName: "Second Library", repoType: "library" };

    await runSetupCommand(root, { dryRun: false }, makeDeps().deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([firstInput]));
    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([secondInput]))).toBe(0);

    expect(project(root).workspace.repos.map((entry: any) => entry.id)).toEqual(["first-service", "second-library"]);
    expect(Object.keys(local(root).repo_connections)).toEqual(["first-service", "second-library"]);
  });

  it("safe rerun with no selected repo changes remains idempotent", async () => {
    const root = controlRepo(); const source = sourceRepo("Source");
    const input: RepoRegistrationInput = { path: source, id: "source-service", displayName: "Source Service", repoType: "service" };
    await runSetupCommand(root, { dryRun: false }, makeDeps().deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([input]));
    const before = snapshot(root);

    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([]))).toBe(0);
    expect(snapshot(root)).toEqual(before);
  });

  it.each(["register-now", "first-entry", "later-entry", "final-confirmation"] as const)(
    "cancellation during %s writes nothing and emits no stack trace",
    async (stage) => {
      const root = controlRepo(); const first = sourceRepo("First"); const second = sourceRepo("Second");
      const before = snapshot(root); const t = makeDeps(stage === "final-confirmation" ? { confirm: async () => false } : {});
      const entries: RepoRegistrationInput[] = [
        { path: first, id: "first-service", displayName: "First Service", repoType: "service" },
        { path: second, id: "second-service", displayName: "Second Service", repoType: "service" },
      ];
      const prompts = registrationPrompts(stage === "later-entry" ? entries : entries.slice(0, 1));
      if (stage === "register-now") prompts.addReposNow = async () => { throw exitPrompt(); };
      if (stage === "first-entry") prompts.repoPath = async () => { throw exitPrompt(); };
      if (stage === "later-entry") {
        let call = 0;
        prompts.repoPath = async () => {
          call += 1;
          if (call === 2) throw exitPrompt();
          return first;
        };
      }

      expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), prompts)).toBe(1);
      expect(snapshot(root)).toEqual(before);
      expect(t.output).toContain("Setup cancelled. No files were changed.");
      expect(t.errors).toEqual([]);
    },
  );

  it("an invalid duplicate second path causes zero writes for the entire setup", async () => {
    const root = controlRepo(); const source = sourceRepo("Source"); const before = snapshot(root); const t = makeDeps();
    const entries: RepoRegistrationInput[] = [
      { path: source, id: "first-service", displayName: "First Service", repoType: "service" },
      { path: source, id: "second-service", displayName: "Second Service", repoType: "service" },
    ];
    const prompts = registrationPrompts(entries);
    let pathCalls = 0;
    prompts.repoPath = async () => {
      pathCalls += 1;
      if (pathCalls === 3) throw exitPrompt();
      return source;
    };

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), prompts)).toBe(1);
    expect(t.errors.join("\n")).toContain("canonical Git repo");
    expect(snapshot(root)).toEqual(before);
  });

  it("a planning conflict blocks configuration and registration with zero writes", async () => {
    const root = controlRepo(); const source = sourceRepo("Source");
    fs.mkdirSync(path.join(root, ".claude", "skills", "poimen-plan"), { recursive: true });
    fs.writeFileSync(path.join(root, ".claude", "skills", "poimen-plan", "SKILL.md"), "user-modified content\n");
    const before = snapshot(root); const t = makeDeps();
    const input: RepoRegistrationInput = { path: source, id: "source-service", displayName: "Source Service", repoType: "service" };

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([input]))).toBe(1);

    expect(snapshot(root)).toEqual(before);
    const errors = t.errors.join("\n");
    expect(errors).toContain("Unresolved conflicts");
    // The blocked path is named in full with a corrective action, not left at a dead end.
    expect(errors).toContain(".claude/skills/poimen-plan/SKILL.md");
    expect(errors).toContain("Move or rename each blocked file");
  });

  it("apply failure is not reported as completion and skips post-validation", async () => {
    const root = controlRepo(); const t = makeDeps();
    const postValidate = mock.fn<SetupServices["postValidateConfiguration"]>();
    const implementationError = new Error("staged apply failed");

    await expect(runSetupCommand(
      root,
      { dryRun: false },
      t.deps,
      setupPrompts("standalone"),
      undefined,
      setupServices({
        applyPlan: () => { throw implementationError; },
        postValidateConfiguration: postValidate,
      }),
      registrationPrompts([]),
    )).rejects.toThrow("staged apply failed");

    expect(postValidate).not.toHaveBeenCalled();
    expect(t.output.join("\n")).not.toContain("Poimen setup completed");
  });

  it("post-validation runs only after a successful atomic apply", async () => {
    const root = controlRepo(); const order: string[] = [];
    const services = setupServices({
      applyPlan: (prepared) => {
        order.push("apply");
        return applyPreparedPlan(prepared);
      },
      postValidateConfiguration: (prepared, deps) => {
        order.push("post-validate");
        postValidateConfiguration(prepared, deps);
      },
    });

    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, setupPrompts("standalone"), undefined, services, registrationPrompts([]))).toBe(0);
    expect(order).toEqual(["apply", "post-validate"]);
  });
});

function exitPrompt(): Error {
  const error = new Error("User force closed the prompt");
  error.name = "ExitPromptError";
  return error;
}

// Regression: scripted `repo add --path ... --yes` retried a failed validation forever because
// the scripted prompt always returns the same flag value (100% CPU hang on duplicate paths).
describe("scripted repo registration fails fast", () => {
  it("rejects an invalid scripted path instead of re-prompting", async () => {
    const { collectRepoRegistration, scriptedRepoRegistrationPrompts } = await import("../../src/ui/repo-prompts.js");
    const root = controlRepo();
    const t = makeDeps();
    const missing = path.join(root, "does-not-exist");
    const outcome = await Promise.race([
      collectRepoRegistration(root, { mode: "workspace", repo: { id: "control-repo" }, workspace: { id: "platform-workspace", role: "root", repos: [] } }, { repo_connections: {} }, [], scriptedRepoRegistrationPrompts({ path: missing, id: "ghost" }), t.deps).then(() => "resolved", (error: Error) => error.message),
      new Promise<string>((resolve) => setTimeout(() => resolve("TIMEOUT: looped"), 5000)),
    ]);
    expect(outcome).toContain("does-not-exist");
    expect(outcome).not.toContain("TIMEOUT");
  });
});
