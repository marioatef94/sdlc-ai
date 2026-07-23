import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import {
  applyPreparedPlan,
  detectAdapterRuntime,
  postValidateConfiguration,
  prepareConfigurationCommand,
  validatePreparedConfiguration,
  type PreparedConfiguration,
} from "./config-command.js";
import { loadAdapterDescriptor, loadFramework } from "../config/framework-loader.js";
import { DEFAULT_NAMESPACE_ID, validateNamespaceId } from "../framework/namespace.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath, runtimePath } from "../framework/paths.js";
import {
  assertRepositoryId,
  assertWorkspaceId,
  inferRepositoryId,
  inferWorkspaceId,
  readNormalizedOperatingIdentity,
  workspaceInference,
} from "../config/scope.js";
import { CliError, type Deps, type FrameworkContext, type Plan } from "../types/index.js";
import { interactiveSetupPrompts, type SetupPrompts } from "../ui/setup-prompts.js";
import { createTerminalPresentation } from "../ui/terminal.js";
import { presentAgentStatus } from "../ui/agent-status.js";
import { createProgressPresenter } from "../ui/progress.js";
import {
  collectRepositoryRegistration,
  interactiveRepositoryRegistrationPrompts,
  type RepositoryRegistrationPrompts,
} from "../ui/repository-prompts.js";
import {
  composeRepositoryRegistrations,
  repositoryTypeChoices,
  validateWorkspaceRegistrationDocuments,
  type PreparedRepositoryRegistration,
  type RepositoryRegistrationInput,
} from "../workspace/repository-registration.js";
import { planHasConflicts, planWrites } from "../materialization/planner.js";
import { renderPreview } from "../ui/preview.js";
import { readTextIfExists } from "../utils/filesystem.js";

export interface SetupOptions { dryRun: boolean; }

export interface SetupServices {
  prepareConfiguration: typeof prepareConfigurationCommand;
  validateConfiguration: typeof validatePreparedConfiguration;
  applyPlan: typeof applyPreparedPlan;
  postValidateConfiguration: typeof postValidateConfiguration;
  detectRuntime: typeof detectAdapterRuntime;
}

const defaultSetupServices: SetupServices = {
  prepareConfiguration: prepareConfigurationCommand,
  validateConfiguration: validatePreparedConfiguration,
  applyPlan: applyPreparedPlan,
  postValidateConfiguration,
  detectRuntime: detectAdapterRuntime,
};

export async function runSetupCommand(
  cwd: string,
  opts: SetupOptions,
  deps: Deps,
  prompts: SetupPrompts = interactiveSetupPrompts,
  ctxOverride?: FrameworkContext,
  services: SetupServices = defaultSetupServices,
  repositoryPrompts: RepositoryRegistrationPrompts = interactiveRepositoryRegistrationPrompts,
): Promise<number> {
  try {
    return await runSetupWizard(cwd, opts, deps, prompts, ctxOverride, services, repositoryPrompts);
  } catch (error) {
    if (!isPromptCancellation(error)) throw error;
    deps.out("Setup cancelled.");
    deps.out("No files were changed.");
    return 1;
  }
}

async function runSetupWizard(
  cwd: string,
  opts: SetupOptions,
  deps: Deps,
  prompts: SetupPrompts,
  ctxOverride: FrameworkContext | undefined,
  services: SetupServices,
  repositoryPrompts: RepositoryRegistrationPrompts,
): Promise<number> {
  if (!deps.isInteractive()) {
    deps.err("poimen setup requires an interactive terminal.");
    deps.err("Use poimen config --agent <agent-id> --yes for deterministic or automated configuration.");
    return 1;
  }
  const ctx = ctxOverride ?? loadFramework();
  const root = path.resolve(cwd);
  const terminal = createTerminalPresentation();
  const progress = createProgressPresenter(deps);
  deps.out(terminal.wordmark());
  deps.out(terminal.line("muted", "AI-assisted engineering delivery"));
  deps.out("");

  const discovery = discoverNamespace(root);
  if (discovery.status === "conflict") throw new CliError(`Namespace conflict: ${discovery.reason}`);
  const existingProject = discovery.status === "configured"
    ? readYaml(path.join(root, projectPath(discovery.ns, "project.yaml")))
    : undefined;
  const existingLocal = discovery.status === "configured"
    ? readYaml(path.join(root, localPath(discovery.ns, "config.yaml")))
    : undefined;
  const existingIdentity = readNormalizedOperatingIdentity(existingProject);

  deps.out("Step 1 — AI coding agents");
  deps.out("Select the local AI coding agents Poimen should configure.");
  const descriptors = Object.keys(ctx.adapterCatalog).map((id) => loadAdapterDescriptor(ctx, id));
  const detections = progress.run(
    "Detecting supported AI coding agents",
    () => descriptors.map((descriptor) => {
      const detection = services.detectRuntime(descriptor, deps);
      return {
        descriptor,
        detection,
        presentation: presentAgentStatus(descriptor.adapter.product, detection),
      };
    }),
    "AI coding-agent detection completed",
  );
  for (const { presentation } of detections) {
    deps.out(terminal.line(presentation.tone, presentation.text));
  }
  deps.out("");

  const enabled = Object.entries<any>(existingProject?.ai_agents ?? {})
    .filter(([, value]) => value?.enabled)
    .map(([id]) => id);
  const verifiedCount = detections.filter(({ presentation }) => presentation.verified).length;
  const selectedAgents = await prompts.agents(detections.map(({ descriptor, presentation }) => ({
    value: descriptor.adapter.id,
    name: presentation.text,
    checked: enabled.includes(descriptor.adapter.id) ||
      (enabled.length === 0 && verifiedCount === 1 && presentation.verified),
  })));
  if (!selectedAgents.length) throw new CliError("Setup requires at least one selected AI coding agent. No files were changed.");

  deps.out("");
  deps.out("Step 2 — Framework and operating identity");
  deps.out("Set stable framework, repository, and workspace identities.");
  const namespace = discovery.status === "configured"
    ? discovery.ns.id
    : await promptForNamespace(prompts, deps, DEFAULT_NAMESPACE_ID);
  const mode = existingIdentity?.mode ?? await prompts.mode("standalone");
  const repositoryInference = inferRepositoryId(root, existingProject);
  const repositoryId = repositoryInference?.confidence === "high"
    ? repositoryInference.value
    : await promptForRepositoryId(prompts, deps, repositoryInference?.value);

  let workspaceRole: "root" | "member" | undefined;
  let workspaceId: string | undefined;
  if (mode === "workspace") {
    workspaceRole = existingIdentity?.workspaceRole ?? await prompts.workspaceRole("root");
    const memberInference = workspaceRole === "member" ? workspaceInference(existingLocal) : undefined;
    const inferredWorkspace = memberInference?.status === "resolved"
      ? memberInference.candidate
      : inferWorkspaceId(root, workspaceRole, repositoryId, existingProject, existingLocal);
    workspaceId = inferredWorkspace?.confidence === "high" && memberInference?.status !== "ambiguous"
      ? inferredWorkspace.value
      : await promptForWorkspaceId(prompts, deps, inferredWorkspace?.value);
  }

  const detectionOverrides = Object.fromEntries(
    detections.map(({ descriptor, detection }) => [descriptor.adapter.id, detection]),
  );
  const prepared = progress.run(
    "Preparing configuration plan",
    () => services.prepareConfiguration(root, {
      agents: selectedAgents,
      namespace,
      mode,
      workspaceRole,
      repositoryId,
      workspaceId,
      dryRun: opts.dryRun,
      yes: false,
      presentation: "setup",
    }, deps, ctx, detectionOverrides),
    "Configuration plan prepared",
  );
  if (!prepared) return 1;

  const base = composeRepositoryRegistrations(prepared.target, prepared.ns, prepared.plan, []);
  const registrationInputs: RepositoryRegistrationInput[] = [];
  if (mode === "workspace" && workspaceRole === "root") {
    deps.out("");
    deps.out("Step 3 — Source repositories");
    deps.out("Register the application repositories managed by this workspace.");
    deps.out("Registration does not scan, initialize, or modify their source code.");
    const registerNow = await repositoryPrompts.addRepositoriesNow(true);
    if (registerNow) {
      while (true) {
        const registration = await collectRepositoryRegistration(
          root,
          base.project,
          base.local,
          registrationInputs,
          repositoryPrompts,
          deps,
        );
        registrationInputs.push(registration);
        deps.out(`${registrationInputs.length} ${registrationInputs.length === 1 ? "repository" : "repositories"} prepared for registration`);
        if (!await repositoryPrompts.addAnotherRepository(false)) break;
      }
    } else {
      deps.out("No source repositories will be registered during setup.");
      deps.out("Register them later with: poimen workspace repository add");
    }
  }

  const composition = progress.run(
    "Preparing and validating consolidated setup plan",
    () => {
      const result = composeRepositoryRegistrations(prepared.target, prepared.ns, prepared.plan, registrationInputs);
      prepared.plan = result.plan;
      services.validateConfiguration(prepared);
      validateCompositeWorkspace(prepared, result.project, result.local);
      return result;
    },
    "Consolidated setup plan validated",
  );

  deps.out("");
  deps.out(`Step ${mode === "workspace" && workspaceRole === "root" ? "4" : "3"} — Review`);
  renderSetupReview(prepared, selectedAgents, composition.registrations, composition.project, deps);
  deps.out("");
  deps.out("Detailed file preview");
  deps.out("---------------------");
  renderPreview(prepared.plan, deps.out);
  deps.out("");

  if (planHasConflicts(prepared.plan)) {
    deps.err("Unresolved conflicts exist. Nothing was applied.");
    deps.err("No files were changed.");
    return 1;
  }
  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (planWrites(prepared.plan).length === 0) {
    deps.out("Setup is already up to date. No files were changed.");
    renderCompletion(mode, workspaceRole, composition.project, 0, deps);
    return 0;
  }
  if (!await deps.confirm("Apply these Poimen setup changes? [y/N]")) {
    deps.out("Setup cancelled.");
    deps.out("No files were changed.");
    return 1;
  }

  progress.run("Applying and validating Poimen setup changes", () => {
    services.applyPlan(prepared);
    services.postValidateConfiguration(prepared, deps);
    const project = readYaml(path.join(root, projectPath(prepared.ns, "project.yaml")));
    const local = readYaml(path.join(root, localPath(prepared.ns, "config.yaml")));
    const manifest = readYaml(path.join(root, runtimePath(prepared.ns, "manifest.yaml")));
    if (mode === "workspace") {
      validateWorkspaceRegistrationDocuments(prepared.ctx, prepared.ns, project, local, manifest);
    }
  }, "Poimen setup changes applied and validated");

  const persistedProject = readYaml(path.join(root, projectPath(prepared.ns, "project.yaml")));
  deps.out("");
  renderCompletion(mode, workspaceRole, persistedProject, composition.registrations.length, deps);
  return 0;
}

async function promptForNamespace(prompts: SetupPrompts, deps: Deps, initial: string): Promise<string> {
  let value = initial;
  while (true) {
    value = (await prompts.namespace(value)).trim();
    try {
      validateNamespaceId(value);
      return value;
    } catch (error) {
      deps.err(error instanceof Error ? error.message : String(error));
      deps.err("Use lower-case kebab-case. The entered value is available for correction.");
    }
  }
}

async function promptForRepositoryId(prompts: SetupPrompts, deps: Deps, initial?: string): Promise<string> {
  let value = initial;
  while (true) {
    value = (await prompts.repositoryId(value)).trim();
    try {
      assertRepositoryId(value);
      return value;
    } catch (error) {
      deps.err(error instanceof Error ? error.message : String(error));
      deps.err("Use a stable lower-case kebab-case repository ID.");
    }
  }
}

async function promptForWorkspaceId(prompts: SetupPrompts, deps: Deps, initial?: string): Promise<string> {
  let value = initial;
  while (true) {
    value = (await prompts.workspaceId(value)).trim();
    try {
      assertWorkspaceId(value);
      return value;
    } catch (error) {
      deps.err(error instanceof Error ? error.message : String(error));
      deps.err("Use a stable lower-case kebab-case workspace ID.");
    }
  }
}

function validateCompositeWorkspace(prepared: PreparedConfiguration, project: any, local: any): void {
  if (prepared.scope.mode !== "workspace") return;
  const manifest = effectiveYaml(prepared.target.root, prepared.plan, runtimePath(prepared.ns, "manifest.yaml"));
  validateWorkspaceRegistrationDocuments(prepared.ctx, prepared.ns, project, local, manifest);
}

function effectiveYaml(root: string, plan: Plan, relPath: string): any {
  const entry = plan.entries.find((candidate) => candidate.path === relPath);
  const text = entry?.desiredContent ?? readTextIfExists(path.join(root, relPath));
  if (!text) throw new CliError(`Setup plan is missing ${relPath}. No files were changed.`);
  return parseYaml(text);
}

function renderSetupReview(
  prepared: PreparedConfiguration,
  selectedAgents: readonly string[],
  registrations: readonly PreparedRepositoryRegistration[],
  project: any,
  deps: Pick<Deps, "out">,
): void {
  deps.out("Review setup");
  deps.out("------------");
  deps.out("");
  deps.out("Framework");
  deps.out(`  Namespace          ${prepared.ns.id}`);
  const products = new Map(prepared.descriptors.map((descriptor) => [descriptor.adapter.id, descriptor.adapter.product]));
  deps.out(`  Agents             ${selectedAgents.map((id) => products.get(id) ?? id).join(", ")}`);
  deps.out("");
  deps.out("Operating identity");
  deps.out(`  Mode               ${prepared.scope.mode === "workspace" ? "Workspace" : "Standalone"}`);
  deps.out(`  Repository         ${prepared.scope.repositoryId}`);
  if (prepared.scope.mode === "workspace") {
    deps.out(`  Workspace          ${prepared.scope.workspaceId}`);
    deps.out(`  Role               ${prepared.scope.workspaceRole === "root" ? "Control repository" : "Workspace member"}`);
  }
  if (prepared.scope.mode === "workspace" && prepared.scope.workspaceRole === "root") {
    deps.out("");
    deps.out("Source repositories");
    const existingCount = (project.workspace?.repositories ?? []).length - registrations.length;
    if (existingCount > 0) deps.out(`  Existing           ${existingCount} preserved`);
    if (registrations.length === 0) deps.out("  None prepared during this setup");
    registrations.forEach((registration, index) => {
      const type = repositoryTypeChoices.find((choice) => choice.value === registration.input.repositoryType)?.label ?? registration.input.repositoryType;
      deps.out(`  ${index + 1}. ${registration.input.id}`);
      deps.out(`     Name            ${registration.input.displayName}`);
      deps.out(`     Type            ${type}`);
      deps.out(`     Path            ${registration.canonicalPath}`);
      deps.out("     Binding         Available");
    });
  }
  const creates = prepared.plan.entries.filter((entry) => entry.action === "CREATE").length;
  const updates = prepared.plan.entries.filter((entry) => entry.action === "UPDATE").length;
  deps.out("");
  deps.out("Planned changes");
  deps.out(`  ${creates} ${creates === 1 ? "file" : "files"} to create`);
  deps.out(`  ${updates} ${updates === 1 ? "file" : "files"} to update`);
  deps.out(`  ${registrations.length} ${registrations.length === 1 ? "repository" : "repositories"} to register`);
  deps.out(`  ${registrations.length} local ${registrations.length === 1 ? "binding" : "bindings"} to create`);
}

function renderCompletion(
  mode: "standalone" | "workspace",
  workspaceRole: "root" | "member" | undefined,
  project: any,
  newlyRegistered: number,
  deps: Pick<Deps, "out">,
): void {
  if (mode === "standalone") {
    deps.out("✓ Poimen setup completed");
    deps.out("");
    deps.out("Next:");
    deps.out("  Preview repository initialization:");
    deps.out("  poimen init --here --dry-run");
    return;
  }
  if (workspaceRole === "member") {
    deps.out("✓ Poimen workspace member setup completed");
    deps.out("");
    deps.out("This repository does not control the workspace registry.");
    deps.out("Use the workspace control repository to register and initialize source repositories.");
    return;
  }
  const total = project?.workspace?.repositories?.length ?? 0;
  deps.out("✓ Poimen workspace setup completed");
  if (total === 0) {
    deps.out("");
    deps.out("No source repositories are registered yet.");
    deps.out("");
    deps.out("Next:");
    deps.out("  poimen workspace repository add");
    return;
  }
  const reportedCount = newlyRegistered || total;
  deps.out(`${reportedCount} source ${reportedCount === 1 ? "repository" : "repositories"} ${newlyRegistered ? "registered" : "available"}`);
  deps.out("");
  deps.out("Next:");
  deps.out("  Review repositories:");
  deps.out("  poimen workspace repository list");
  deps.out("");
  deps.out("  Preview initialization:");
  deps.out("  poimen workspace repository init --id <repository-id> --scan full --depth standard --dry-run");
}

function readYaml(file: string): any | undefined {
  if (!fs.existsSync(file)) return undefined;
  return parseYaml(fs.readFileSync(file, "utf8"));
}

/** @inquirer/prompts 7.x documents Ctrl+C as an Error named ExitPromptError. */
export function isPromptCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === "ExitPromptError";
}
