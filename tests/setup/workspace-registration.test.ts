import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import {
  applyPreparedPlan,
  postValidateConfiguration,
  prepareConfigurationCommand,
  validatePreparedConfiguration,
} from "../../src/commands/config-command.js";
import { runSetupCommand, type SetupServices } from "../../src/commands/setup-command.js";
import type { SetupPrompts } from "../../src/ui/setup-prompts.js";
import type { RepositoryRegistrationPrompts } from "../../src/ui/repository-prompts.js";
import type { RepositoryRegistrationInput } from "../../src/workspace/repository-registration.js";
import * as repositoryDiscovery from "../../src/discovery/repository-discovery.js";
import * as initCommand from "../../src/commands/init-command.js";
import { cleanup, makeDeps, makeRepo, snapshot } from "../helpers.js";

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (dirs.length) cleanup(dirs.pop()!);
});

function controlRepository(name = "control-repository"): string {
  const root = makeRepo(); dirs.push(root);
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name }));
  return root;
}

function sourceRepository(name: string): string {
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
    repositoryId: async (value) => value ?? "control-repository",
    workspaceId: async () => "platform-workspace",
  };
}

function registrationPrompts(
  entries: readonly RepositoryRegistrationInput[],
  overrides: Partial<RepositoryRegistrationPrompts> = {},
): RepositoryRegistrationPrompts {
  let index = 0;
  return {
    addRepositoriesNow: async () => entries.length > 0,
    repositoryPath: async () => entries[index]?.path ?? "",
    repositoryId: async (value) => entries[index]?.id ?? value ?? "",
    repositoryDisplayName: async (value) => entries[index]?.displayName ?? value ?? "",
    repositoryType: async () => {
      const type = entries[index]?.repositoryType ?? "unspecified";
      index += 1;
      return type;
    },
    addAnotherRepository: async () => index < entries.length,
    ...overrides,
  };
}

function setupServices(overrides: Partial<SetupServices> = {}): SetupServices {
  return {
    prepareConfiguration: prepareConfigurationCommand,
    validateConfiguration: validatePreparedConfiguration,
    applyPlan: applyPreparedPlan,
    postValidateConfiguration,
    detectRuntime: () => ({ installed: false, available: false, verificationStatus: "pending" }),
    ...overrides,
  };
}

function project(root: string) {
  return parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
}

function local(root: string) {
  return parseYaml(fs.readFileSync(path.join(root, ".poimen-local/config.yaml"), "utf8"));
}

describe("workspace-aware setup registration", () => {
  it("standalone setup never offers repository registration and recommends initialization preview", async () => {
    const root = controlRepository(); const t = makeDeps();
    const repositoryPrompts = registrationPrompts([], {
      addRepositoriesNow: async () => { throw new Error("standalone setup must not ask"); },
    });

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("standalone"), undefined, setupServices(), repositoryPrompts)).toBe(0);

    expect(t.output.join("\n")).toContain("poimen init --here --dry-run");
    expect(t.output.join("\n")).not.toContain("workspace repository add");
  });

  it("workspace control setup can skip registration and recommends the independent add command", async () => {
    const root = controlRepository(); const t = makeDeps();
    const repositoryPrompts = registrationPrompts([], { addRepositoriesNow: async () => false });

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), repositoryPrompts)).toBe(0);

    expect(project(root).workspace.repositories).toEqual([]);
    expect(local(root).repository_connections).toEqual({});
    expect(t.output.join("\n")).toContain("No source repositories are registered yet.");
    expect(t.output.join("\n")).toContain("poimen workspace repository add");
    expect(t.output.join("\n")).not.toContain("poimen init --here");
  });

  it("workspace member compatibility mode never offers control-repository registration", async () => {
    const root = controlRepository(); const t = makeDeps();
    const repositoryPrompts = registrationPrompts([], {
      addRepositoriesNow: async () => { throw new Error("workspace members must not ask"); },
    });

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace", "member"), undefined, setupServices(), repositoryPrompts)).toBe(0);

    expect(project(root).workspace.role).toBe("member");
    expect(t.output.join("\n")).toContain("does not control the workspace registry");
  });

  it("registers one repository atomically with portable metadata and a local binding", async () => {
    const root = controlRepository(); const source = sourceRepository("API"); const sourceBefore = snapshot(source); const t = makeDeps();
    const input: RepositoryRegistrationInput = {
      path: path.relative(root, source),
      id: "external-api",
      displayName: "External API",
      repositoryType: "service",
    };
    const scan = vi.spyOn(repositoryDiscovery, "discoverRepository");
    const init = vi.spyOn(initCommand, "runInitCommand");

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([input]))).toBe(0);

    expect(project(root).workspace.repositories).toContainEqual({
      id: "external-api",
      display_name: "External API",
      enabled: true,
      classification: { repository_type: "service", source: "human", status: "confirmed" },
    });
    expect(JSON.stringify(project(root))).not.toContain(fs.realpathSync.native(source));
    expect(local(root).repository_connections["external-api"].path).toBe(fs.realpathSync.native(source));
    expect(snapshot(source)).toEqual(sourceBefore);
    expect(scan).not.toHaveBeenCalled();
    expect(init).not.toHaveBeenCalled();
    expect(t.output.join("\n")).toContain("poimen workspace repository list");
    expect(t.output.join("\n")).toContain("workspace repository init --id <repository-id>");
    expect(t.output.join("\n")).not.toContain("poimen init --here");
  });

  it("registers multiple repositories in one consolidated setup plan", async () => {
    const root = controlRepository(); const api = sourceRepository("API"); const web = sourceRepository("Web");
    const inputs: RepositoryRegistrationInput[] = [
      { path: api, id: "external-api", displayName: "External API", repositoryType: "service" },
      { path: web, id: "partner-web", displayName: "Partner Web", repositoryType: "web-application" },
    ];
    const t = makeDeps();

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts(inputs))).toBe(0);

    expect(project(root).workspace.repositories.map((entry: any) => entry.id)).toEqual(["external-api", "partner-web"]);
    expect(Object.keys(local(root).repository_connections)).toEqual(["external-api", "partner-web"]);
    expect(t.output.join("\n")).toContain("2 repositories prepared for registration");
    expect(t.output.join("\n")).toContain("2 source repositories registered");
  });

  it("preserves existing registrations and lets a safe rerun add another repository", async () => {
    const root = controlRepository(); const first = sourceRepository("First"); const second = sourceRepository("Second");
    const firstInput: RepositoryRegistrationInput = { path: first, id: "first-service", displayName: "First Service", repositoryType: "service" };
    const secondInput: RepositoryRegistrationInput = { path: second, id: "second-library", displayName: "Second Library", repositoryType: "library" };

    await runSetupCommand(root, { dryRun: false }, makeDeps().deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([firstInput]));
    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([secondInput]))).toBe(0);

    expect(project(root).workspace.repositories.map((entry: any) => entry.id)).toEqual(["first-service", "second-library"]);
    expect(Object.keys(local(root).repository_connections)).toEqual(["first-service", "second-library"]);
  });

  it("safe rerun with no selected repository changes remains idempotent", async () => {
    const root = controlRepository(); const source = sourceRepository("Source");
    const input: RepositoryRegistrationInput = { path: source, id: "source-service", displayName: "Source Service", repositoryType: "service" };
    await runSetupCommand(root, { dryRun: false }, makeDeps().deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([input]));
    const before = snapshot(root);

    expect(await runSetupCommand(root, { dryRun: false }, makeDeps().deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([]))).toBe(0);
    expect(snapshot(root)).toEqual(before);
  });

  it.each(["register-now", "first-entry", "later-entry", "final-confirmation"] as const)(
    "cancellation during %s writes nothing and emits no stack trace",
    async (stage) => {
      const root = controlRepository(); const first = sourceRepository("First"); const second = sourceRepository("Second");
      const before = snapshot(root); const t = makeDeps(stage === "final-confirmation" ? { confirm: async () => false } : {});
      const entries: RepositoryRegistrationInput[] = [
        { path: first, id: "first-service", displayName: "First Service", repositoryType: "service" },
        { path: second, id: "second-service", displayName: "Second Service", repositoryType: "service" },
      ];
      const prompts = registrationPrompts(stage === "later-entry" ? entries : entries.slice(0, 1));
      if (stage === "register-now") prompts.addRepositoriesNow = async () => { throw exitPrompt(); };
      if (stage === "first-entry") prompts.repositoryPath = async () => { throw exitPrompt(); };
      if (stage === "later-entry") {
        let call = 0;
        prompts.repositoryPath = async () => {
          call += 1;
          if (call === 2) throw exitPrompt();
          return first;
        };
      }

      expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), prompts)).toBe(1);
      expect(snapshot(root)).toEqual(before);
      expect(t.output).toContain("Setup cancelled.");
      expect(t.output).toContain("No files were changed.");
      expect(t.errors).toEqual([]);
    },
  );

  it("an invalid duplicate second path causes zero writes for the entire setup", async () => {
    const root = controlRepository(); const source = sourceRepository("Source"); const before = snapshot(root); const t = makeDeps();
    const entries: RepositoryRegistrationInput[] = [
      { path: source, id: "first-service", displayName: "First Service", repositoryType: "service" },
      { path: source, id: "second-service", displayName: "Second Service", repositoryType: "service" },
    ];
    const prompts = registrationPrompts(entries);
    let pathCalls = 0;
    prompts.repositoryPath = async () => {
      pathCalls += 1;
      if (pathCalls === 3) throw exitPrompt();
      return source;
    };

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), prompts)).toBe(1);
    expect(t.errors.join("\n")).toContain("canonical Git repository");
    expect(snapshot(root)).toEqual(before);
  });

  it("a planning conflict blocks configuration and registration with zero writes", async () => {
    const root = controlRepository(); const source = sourceRepository("Source");
    fs.mkdirSync(path.join(root, ".claude", "skills", "poimen-plan"), { recursive: true });
    fs.writeFileSync(path.join(root, ".claude", "skills", "poimen-plan", "SKILL.md"), "user-modified content\n");
    const before = snapshot(root); const t = makeDeps();
    const input: RepositoryRegistrationInput = { path: source, id: "source-service", displayName: "Source Service", repositoryType: "service" };

    expect(await runSetupCommand(root, { dryRun: false }, t.deps, setupPrompts("workspace"), undefined, setupServices(), registrationPrompts([input]))).toBe(1);

    expect(snapshot(root)).toEqual(before);
    expect(t.errors.join("\n")).toContain("Unresolved conflicts");
  });

  it("apply failure is not reported as completion and skips post-validation", async () => {
    const root = controlRepository(); const t = makeDeps();
    const postValidate = vi.fn<SetupServices["postValidateConfiguration"]>();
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
    const root = controlRepository(); const order: string[] = [];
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
