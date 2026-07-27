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
  assertRepoId,
  assertWorkspaceId,
  inferRepoId,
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
  collectRepoRegistration,
  interactiveRepoRegistrationPrompts,
  type RepoRegistrationPrompts,
} from "../ui/repo-prompts.js";
import {
  composeRepoRegistrations,
  repoTypeChoices,
  validateWorkspaceRegistrationDocuments,
  type PreparedRepoRegistration,
  type RepoRegistrationInput,
} from "../workspace/repo-registration.js";
import { planHasConflicts, planWrites } from "../materialization/planner.js";
import { renderPreview } from "../ui/preview.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { emitDataTable } from "../ui/data-table.js";
import { renderNativeHandoff } from "../ui/native-handoff.js";
import {
  collectIntegrationConfiguration,
  interactiveIntegrationPrompts,
  type IntegrationPrompts,
} from "../ui/integration-prompts.js";
import {
  composeIntegrationConfiguration,
  type IntegrationConfigurationInput,
} from "../integrations/configuration.js";
import { withProjectIntegrationCatalog } from "../integrations/project-catalog.js";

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

const skipIntegrationPrompts: IntegrationPrompts = {
  ...interactiveIntegrationPrompts,
  configureNow: async () => false,
};

export async function runSetupCommand(
  cwd: string,
  opts: SetupOptions,
  deps: Deps,
  prompts: SetupPrompts = interactiveSetupPrompts,
  ctxOverride?: FrameworkContext,
  services: SetupServices = defaultSetupServices,
  repoPrompts: RepoRegistrationPrompts = interactiveRepoRegistrationPrompts,
  integrationPrompts: IntegrationPrompts = skipIntegrationPrompts,
): Promise<number> {
  try {
    return await runSetupWizard(cwd, opts, deps, prompts, ctxOverride, services, repoPrompts, integrationPrompts);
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
  repoPrompts: RepoRegistrationPrompts,
  integrationPrompts: IntegrationPrompts,
): Promise<number> {
  if (!deps.isInteractive()) {
    deps.err("poimen setup requires an interactive terminal.");
    deps.err("Use poimen config --agent <agent-id> --yes for deterministic or automated configuration.");
    return 1;
  }
  let ctx = ctxOverride ?? loadFramework();
  const root = path.resolve(cwd);
  const terminal = createTerminalPresentation();
  const progress = createProgressPresenter(deps);
  deps.out(terminal.wordmark());
  deps.out(terminal.line("muted", "AI-assisted engineering delivery"));
  deps.out("Configure namespace, workspace, agents, repos, and optional integrations.");
  deps.out("No source code will be analyzed during setup.");
  deps.out("");

  const discovery = discoverNamespace(root);
  if (discovery.status === "conflict") throw new CliError(`Namespace conflict: ${discovery.reason}`);
  if (discovery.status === "configured") {
    ctx = withProjectIntegrationCatalog(ctx, root, discovery.ns);
  }
  const existingProject = discovery.status === "configured"
    ? readYaml(path.join(root, projectPath(discovery.ns, "project.yaml")))
    : undefined;
  const existingLocal = discovery.status === "configured"
    ? readYaml(path.join(root, localPath(discovery.ns, "config.yaml")))
    : undefined;
  const existingIdentity = readNormalizedOperatingIdentity(existingProject);

  deps.out("[1/6] Namespace");
  deps.out("Choose the stable namespace used by generated Poimen assets.");
  const namespace = discovery.status === "configured"
    ? discovery.ns.id
    : await promptForNamespace(prompts, deps, DEFAULT_NAMESPACE_ID);

  deps.out("");
  deps.out("[2/6] Workspace");
  deps.out("Set the repo and workspace identity.");
  const mode = existingIdentity?.mode ?? await prompts.mode("standalone");
  const repoInference = inferRepoId(root, existingProject);
  const repoId = repoInference?.confidence === "high"
    ? repoInference.value
    : await promptForRepoId(prompts, deps, repoInference?.value);
  let workspaceRole: "root" | "member" | undefined;
  let workspaceId: string | undefined;
  if (mode === "workspace") {
    workspaceRole = existingIdentity?.workspaceRole ?? await prompts.workspaceRole("root");
    const memberInference = workspaceRole === "member" ? workspaceInference(existingLocal) : undefined;
    const inferredWorkspace = memberInference?.status === "resolved"
      ? memberInference.candidate
      : inferWorkspaceId(root, workspaceRole, repoId, existingProject, existingLocal);
    workspaceId = inferredWorkspace?.confidence === "high" && memberInference?.status !== "ambiguous"
      ? inferredWorkspace.value
      : await promptForWorkspaceId(prompts, deps, inferredWorkspace?.value);
  }

  deps.out("");
  deps.out("[3/6] AI coding agents");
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
  for (const { detection, presentation } of detections) {
    if (!detection.available) continue;
    deps.out(terminal.line(presentation.tone, presentation.text));
  }
  deps.out("");

  const enabled = Object.entries<any>(existingProject?.ai_agents ?? {})
    .filter(([, value]) => value?.enabled)
    .map(([id]) => id);
  const availableDetections = detections.filter(({ detection }) => detection.available);
  const unavailableCount = detections.length - availableDetections.length;
  if (unavailableCount > 0) {
    deps.out(`${unavailableCount} supported AI coding ${unavailableCount === 1 ? "agent was" : "agents were"} not detected.`);
  }
  if (availableDetections.length === 0) {
    deps.err("No supported AI coding agents were detected.");
    deps.err("");
    deps.err("Install at least one supported AI coding agent, then rerun:");
    deps.err("");
    deps.err("  poimen setup");
    deps.err("");
    deps.err("No files were changed.");
    return 1;
  }
  const selectedAgents = await prompts.agents(availableDetections.map(({ descriptor, presentation }) => ({
    value: descriptor.adapter.id,
    name: presentation.text,
    checked: enabled.includes(descriptor.adapter.id) ||
      (enabled.length === 0 && availableDetections.length === 1),
  })));
  if (!selectedAgents.length) {
    // Defensive for injected/non-interactive prompt implementations; the real
    // checkbox performs inline validation and never submits an empty value.
    deps.err("Select at least one detected AI coding agent.");
    deps.err("No files were changed.");
    return 1;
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
      repoId,
      workspaceId,
      dryRun: opts.dryRun,
      yes: false,
      presentation: "setup",
    }, deps, ctx, detectionOverrides),
    "Configuration plan prepared",
  );
  if (!prepared) return 1;

  const base = composeRepoRegistrations(prepared.target, prepared.ns, prepared.plan, []);
  const registrationInputs: RepoRegistrationInput[] = [];
  deps.out("");
  deps.out("[4/6] Repos");
  deps.out("Review or register repos. No source is inspected.");
  if (mode === "workspace" && workspaceRole === "root") {
    deps.out("Register the application repos managed by this workspace.");
    deps.out("Registration does not scan, initialize, or modify their source code.");
    const registerNow = await repoPrompts.addReposNow(true);
    if (registerNow) {
      while (true) {
        const registration = await collectRepoRegistration(
          root,
          base.project,
          base.local,
          registrationInputs,
          repoPrompts,
          deps,
        );
        registrationInputs.push(registration);
        deps.out(`${registrationInputs.length} ${registrationInputs.length === 1 ? "repo" : "repos"} prepared for registration`);
        if (!await repoPrompts.addAnotherRepo(false)) break;
      }
    } else {
      deps.out("No source repos will be registered during setup.");
      deps.out("Repos can be added later with poimen config.");
    }
  } else {
    deps.out("Repo registration is managed by a workspace control repo.");
  }

  deps.out("");
  deps.out("[5/6] Integrations");
  deps.out("Configure optional capabilities. Credentials remain in native secure storage.");
  deps.out("Poimen will not install, authenticate, or modify native MCP or agent configuration.");
  const integrationInputs: IntegrationConfigurationInput[] = [];
  if (await integrationPrompts.configureNow(false)) {
    while (true) {
      integrationInputs.push(await collectIntegrationConfiguration(
        ctx, selectedAgents, integrationPrompts, false, base.project, base.local,
      ));
      if (!await integrationPrompts.addAnother(false)) break;
    }
  } else {
    deps.out("Optional integrations skipped. Configure them later with poimen config --integration.");
  }

  const composition = progress.run(
    "Preparing and validating consolidated setup plan",
    () => {
      const repos = composeRepoRegistrations(prepared.target, prepared.ns, prepared.plan, registrationInputs);
      const integrations = composeIntegrationConfiguration(
        ctx, prepared.target, prepared.ns, repos.plan, integrationInputs, deps.now(),
      );
      prepared.plan = integrations.plan;
      services.validateConfiguration(prepared);
      validateCompositeWorkspace(prepared, integrations.project, integrations.local);
      return { ...repos, plan: integrations.plan, project: integrations.project, local: integrations.local };
    },
    "Consolidated setup plan validated",
  );

  deps.out("");
  deps.out("[6/6] Review and apply");
  renderSetupReview(prepared, selectedAgents, composition.registrations, composition.project, composition.local, deps);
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
    renderCompletion(mode, workspaceRole, composition.project, 0, deps, prepared);
    return 0;
  }
  if (!await deps.confirm("Apply this setup? [y/N]")) {
    deps.out("Setup cancelled.");
    deps.out("No files were changed.");
    return 1;
  }

  deps.out("Result");
  progress.run("Applying and validating Poimen setup changes", () => {
    deps.out("OK Validate configuration");
    services.applyPlan(prepared);
    deps.out("OK Write tracked framework files");
    deps.out("OK Write local bindings");
    deps.out("OK Materialize enabled agent adapters");
    services.postValidateConfiguration(prepared, deps);
    const project = readYaml(path.join(root, projectPath(prepared.ns, "project.yaml")));
    const local = readYaml(path.join(root, localPath(prepared.ns, "config.yaml")));
    const manifest = readYaml(path.join(root, runtimePath(prepared.ns, "manifest.yaml")));
    if (mode === "workspace") {
      validateWorkspaceRegistrationDocuments(prepared.ctx, prepared.ns, project, local, manifest);
    }
    deps.out("OK Validate generated state");
  }, "Poimen setup changes applied and validated");

  const persistedProject = readYaml(path.join(root, projectPath(prepared.ns, "project.yaml")));
  deps.out("");
  renderCompletion(mode, workspaceRole, persistedProject, composition.registrations.length, deps, prepared);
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

async function promptForRepoId(prompts: SetupPrompts, deps: Deps, initial?: string): Promise<string> {
  let value = initial;
  while (true) {
    value = (await prompts.repoId(value)).trim();
    try {
      assertRepoId(value);
      return value;
    } catch (error) {
      deps.err(error instanceof Error ? error.message : String(error));
      deps.err("Use a stable lower-case kebab-case repo ID.");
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
  registrations: readonly PreparedRepoRegistration[],
  project: any,
  local: any,
  deps: Pick<Deps, "out">,
): void {
  deps.out("Review setup");
  deps.out("Current state and proposed configuration");
  deps.out("");
  deps.out("Framework");
  deps.out(`  Namespace          ${prepared.ns.id}`);
  const products = new Map(prepared.descriptors.map((descriptor) => [descriptor.adapter.id, descriptor.adapter.product]));
  deps.out("");
  emitDataTable(selectedAgents.map((id) => ({
    product: String(products.get(id) ?? id),
    status: prepared.detections[id]?.verificationStatus === "passed" ? "Enabled, Verified" : "Enabled, Pending",
    availability: prepared.detections[id]?.available ? "Available" : "Unavailable",
  })), [
    { header: "AI CODING AGENT", value: (row) => row.product },
    { header: "STATUS", value: (row) => row.status },
    { header: "AVAILABILITY", value: (row) => row.availability },
  ], deps.out);
  deps.out("");
  deps.out("Operating identity");
  deps.out(`  Mode               ${prepared.scope.mode === "workspace" ? "Workspace" : "Standalone"}`);
  emitDataTable([{
    workspace: prepared.scope.workspaceId ?? "—",
    role: prepared.scope.mode === "workspace"
      ? prepared.scope.workspaceRole === "root" ? "Control" : "Member"
      : "Standalone",
    namespace: prepared.ns.id,
  }], [
    { header: "WORKSPACE ID", value: (row) => row.workspace },
    { header: "ROLE", value: (row) => row.role },
    { header: "NAMESPACE", value: (row) => row.namespace },
  ], deps.out);
  if (prepared.scope.mode === "workspace" && prepared.scope.workspaceRole === "root") {
    deps.out("");
    deps.out("Registered repos");
    const registered = project.workspace?.repos ?? [];
    emitDataTable<{ id: string; name: string; type: string; binding: string }>(registered.map((repo: any) => ({
      id: repo.id,
      name: repo.display_name ?? repo.id,
      type: repoTypeChoices.find((choice) => choice.value === repo.classification?.repo_type)?.label ??
        repo.classification?.repo_type ?? "Other",
      binding: registrations.some((entry) => entry.input.id === repo.id) ? "Available" : "Configured",
    })), [
      { header: "REPO ID", value: (row) => row.id },
      { header: "NAME", value: (row) => row.name },
      { header: "TYPE", value: (row) => row.type },
      { header: "BINDING", value: (row) => row.binding },
    ], deps.out);
    deps.out("");
    deps.out(`${registered.length} ${registered.length === 1 ? "repo" : "repos"}`);
  }
  deps.out("");
  deps.out("Integrations");
  renderIntegrationTable(project, local, deps.out);
  const creates = prepared.plan.entries.filter((entry) => entry.action === "CREATE").length;
  const updates = prepared.plan.entries.filter((entry) => entry.action === "UPDATE").length;
  deps.out("");
  deps.out("Planned changes");
  deps.out(`  ${creates} ${creates === 1 ? "file" : "files"} to create`);
  deps.out(`  ${updates} ${updates === 1 ? "file" : "files"} to update`);
  deps.out(`  ${registrations.length} ${registrations.length === 1 ? "repo" : "repos"} to register`);
  deps.out(`  ${registrations.length} local ${registrations.length === 1 ? "binding" : "bindings"} to create`);
  deps.out("");
  deps.out("Setup will not:");
  deps.out("  - Analyze source code");
  deps.out("  - Generate business or technical knowledge");
  deps.out("  - Start a lifecycle phase");
  deps.out("  - Store credentials");
  deps.out("  - Install, authenticate, enable, or disable native integrations");
}

function renderIntegrationTable(project: any, local: any, out: (line: string) => void): void {
  const rows = Object.entries<any>(project.capabilities ?? {}).flatMap(([capability, policy]) => {
    const runtime = local.integrations?.[capability] ?? {};
    const bindings = Object.entries<any>(runtime.bindings ?? {});
    return bindings.length ? bindings.map(([agent, binding]) => ({
      capability,
      provider: binding.provider,
      agents: agent,
      status: `${policy.enabled ? "Enabled" : "Disabled"}, ${binding.verification_status ?? "pending"}`,
    })) : [{
      capability,
      provider: (policy.providers ?? [policy.provider]).filter(Boolean).join(", ") || "-",
      agents: (policy.allowed_agents ?? policy.agents ?? []).join(", ") || "-",
      status: policy.enabled ? "Enabled, Pending binding" : "Disabled",
    }];
  });
  emitDataTable(rows, [
    { header: "CAPABILITY", value: (row) => row.capability },
    { header: "PROVIDER", value: (row) => row.provider },
    { header: "AGENTS", value: (row) => row.agents },
    { header: "STATUS", value: (row) => row.status },
  ], out);
}

function renderCompletion(
  mode: "standalone" | "workspace",
  workspaceRole: "root" | "member" | undefined,
  project: any,
  newlyRegistered: number,
  deps: Pick<Deps, "out">,
  prepared: PreparedConfiguration,
): void {
  if (mode === "standalone") {
    deps.out("✓ Poimen setup completed");
    deps.out("");
    renderSetupHandoff(prepared, deps);
    return;
  }
  if (workspaceRole === "member") {
    deps.out("✓ Poimen workspace member setup completed");
    deps.out("");
    deps.out("This repo does not control the workspace registry.");
    deps.out("Use the workspace control repo to register and initialize source repos.");
    renderSetupHandoff(prepared, deps);
    return;
  }
  const total = project?.workspace?.repos?.length ?? 0;
  deps.out("✓ Poimen workspace setup completed");
  if (total === 0) {
    deps.out("");
    deps.out("No source repos are registered yet.");
    deps.out("");
    deps.out("Add repos later with poimen config.");
    renderSetupHandoff(prepared, deps);
    return;
  }
  const reportedCount = newlyRegistered || total;
  deps.out(`${reportedCount} source ${reportedCount === 1 ? "repo" : "repos"} ${newlyRegistered ? "registered" : "available"}`);
  deps.out("");
  renderSetupHandoff(prepared, deps);
}

function renderSetupHandoff(
  prepared: PreparedConfiguration,
  deps: Pick<Deps, "out">,
): void {
  deps.out("");
  deps.out("Repo knowledge has not been initialized.");
  deps.out("");
  deps.out("Recommended next step");
  deps.out("");
  deps.out("Initialize repo knowledge from an enabled AI coding agent:");
  emitDataTable(prepared.descriptors.map((descriptor) => ({
    agent: descriptor.adapter.product,
    capability: "frontier-long-horizon",
    model: "Unavailable",
    reason: "Configure or verify model mappings through poimen config.",
  })), [
    { header: "AI CODING AGENT", value: (row) => row.agent },
    { header: "CAPABILITY", value: (row) => row.capability },
    { header: "RESOLVED MODEL", value: (row) => row.model },
    { header: "REASON", value: (row) => row.reason },
  ], deps.out);
  deps.out("");
  renderNativeHandoff(
    prepared.ctx,
    prepared.ns,
    prepared.descriptors.map((descriptor) => descriptor.adapter.id),
    deps.out,
  );
}

function readYaml(file: string): any | undefined {
  if (!fs.existsSync(file)) return undefined;
  return parseYaml(fs.readFileSync(file, "utf8"));
}

/** @inquirer/prompts 7.x documents Ctrl+C as an Error named ExitPromptError. */
export function isPromptCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === "ExitPromptError";
}
