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
import { CliError, type AgentMcpDiscoveryReport, type Deps, type FrameworkContext, type LogicalMcpConnection, type Plan } from "../types/index.js";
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
  validateWorkspaceRegistrationDocuments,
  type PreparedRepoRegistration,
  type RepoRegistrationInput,
} from "../workspace/repo-registration.js";
import { planHasConflicts, planWrites } from "../materialization/planner.js";
import { renderPreviewWithDisclosure } from "../ui/views/preview.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { renderCancelled } from "../ui/presenters/cancel.js";
import { renderError } from "../ui/presenters/error.js";
import { renderNoOp, renderSuccess } from "../ui/presenters/result.js";
import { count, promptNavigationInstructions } from "../ui/prompt-theme.js";
import { renderAgentsTable } from "../ui/views/agents.js";
import { renderIntegrationsTable } from "../ui/views/integrations.js";
import { renderNextStep } from "../ui/views/next-step.js";
import {
  JourneyRestartError,
  NavigationJourney,
  isWholeJourneyCancellation,
  navigableConfirm,
  navigablePrompts,
} from "../ui/navigation.js";
import { renderRepoTable } from "../ui/views/repos.js";
import {
  collectIntegrationConfiguration,
  interactiveIntegrationPrompts,
  type IntegrationPrompts,
} from "../ui/integration-prompts.js";
import {
  composeIntegrationConfiguration,
  composeDiscoveredMcpSelection,
  type IntegrationConfigurationInput,
} from "../integrations/configuration.js";
import { discoverMcpConnections, logicalMcpConnections } from "../integrations/discovery.js";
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
  navigation: false,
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
  const journey = new NavigationJourney(() => deps.confirm("Cancel the entire setup journey? [y/N]"));
  while (true) {
    journey.beginPass();
    const promptSet = navigablePrompts(prompts, "setup", journey);
    const repoPromptSet = navigablePrompts(repoPrompts, "setup.repo", journey);
    const integrationPromptSet = navigablePrompts(integrationPrompts, "setup.integration", journey);
    const journeyDeps = { ...deps, confirm: navigableConfirm(deps.confirm, journey) };
    try {
      return await runSetupWizard(
        cwd, opts, journeyDeps, promptSet, ctxOverride, services, repoPromptSet, integrationPromptSet,
      );
    } catch (error) {
      if (error instanceof JourneyRestartError) continue;
      if (!isWholeJourneyCancellation(error) && !isPromptCancellation(error)) throw error;
      renderCancelled(deps, "Setup");
      return 1;
    }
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
    renderError(deps, {
      what: "poimen setup requires an interactive terminal",
      next: [
        "Rerun in an interactive terminal, or configure deterministically:",
        "",
        "  poimen config --agent <agent-id> --yes",
      ],
    });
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
  deps.out("Nothing is written until you approve the reviewed plan.");
  deps.out(promptNavigationInstructions());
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
  deps.out(terminal.line("muted", "Used for generated directories, skills, and framework-facing names."));
  const namespace = discovery.status === "configured"
    ? discovery.ns.id
    : await promptForNamespace(prompts, deps, DEFAULT_NAMESPACE_ID);

  deps.out("");
  deps.out("[2/6] Workspace");
  deps.out(terminal.line("muted", "Repo and workspace identity for this repo."));
  const mode = existingIdentity?.mode ?? await prompts.mode("standalone");
  let workspaceRole: "root" | "member" | undefined;
  let workspaceId: string | undefined;
  if (mode === "workspace") {
    workspaceRole = existingIdentity?.workspaceRole ?? await prompts.workspaceRole("root");
  }
  const repoInference = inferRepoId(root, existingProject);
  const repoId = repoInference?.confidence === "high"
    ? repoInference.value
    : await promptForRepoId(prompts, deps, repoInference?.value);
  if (mode === "workspace") {
    const selectedWorkspaceRole = workspaceRole!;
    const memberInference = selectedWorkspaceRole === "member" ? workspaceInference(existingLocal) : undefined;
    const inferredWorkspace = memberInference?.status === "resolved"
      ? memberInference.candidate
      : inferWorkspaceId(root, selectedWorkspaceRole, repoId, existingProject, existingLocal);
    workspaceId = inferredWorkspace?.confidence === "high" && memberInference?.status !== "ambiguous"
      ? inferredWorkspace.value
      : await promptForWorkspaceId(prompts, deps, inferredWorkspace?.value);
  }

  deps.out("");
  deps.out("[3/6] AI coding agents");
  deps.out(terminal.line("muted", "Select which locally detected agents Poimen should configure."));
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
    deps.out(terminal.line(
      "warning",
      `${terminal.symbol("warning")} ${unavailableCount} supported AI coding ${unavailableCount === 1 ? "agent was" : "agents were"} not detected.`,
    ));
  }
  if (availableDetections.length === 0) {
    renderError(deps, {
      what: "No supported AI coding agents were detected",
      why: "Poimen probes each supported agent CLI with its version command; none responded on this machine.",
      next: [
        "Install at least one supported AI coding agent, then rerun:",
        "",
        "  poimen setup",
      ],
    });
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
    renderError(deps, { what: "Select at least one detected AI coding agent" });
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
  deps.out(terminal.line("muted", "Review or register repos. No source is inspected."));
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
        deps.out(`${count(registrationInputs.length, "repo")} prepared for registration`);
        if (!await repoPrompts.addAnotherRepo(false)) break;
      }
    } else {
      deps.out("No source repos will be registered during setup.");
      deps.out("Add repos later:  poimen config --manage-repos");
    }
  } else {
    deps.out("Repo registration is managed by a workspace control repo.");
  }

  deps.out("");
  deps.out("[5/6] Integrations");
  deps.out(terminal.line("muted", "Agent-reported MCPs. Credentials remain in your agents' native secure storage."));
  deps.out("Poimen will not install, authenticate, or modify native MCP or agent configuration.");
  const integrationInputs: IntegrationConfigurationInput[] = [];
  let discovered: LogicalMcpConnection[] = [];
  let discoveryReports: AgentMcpDiscoveryReport[] = [];
  let selectedConnectionIds: string[] = [];
  if (await integrationPrompts.configureNow(false)) {
    const refreshDiscovery = () => {
      deps.out("Checking MCP integrations configured in selected AI coding agents...");
      discoveryReports = discoverMcpConnections(
        selectedAgents.map((agent) => loadAdapterDescriptor(ctx, agent)),
        (command, args) => deps.probeVersion(command, args),
        deps.now(),
      );
      for (const report of discoveryReports) {
        const product = String(ctx.adapterCatalog[report.agent_id]?.product ?? report.agent_id);
        deps.out(report.status === "completed"
          ? `[OK] ${product} — ${count(report.connections.length, "MCP")} found`
          : `[WARN] ${product} — ${report.status === "unsupported-by-agent" ? "discovery is not supported by this adapter" : "discovery failed"}`);
      }
      discovered = logicalMcpConnections(discoveryReports, ctx);
    };
    refreshDiscovery();
    while (discovered.length === 0 && integrationPrompts.missingMcpAction) {
      const product = String(ctx.adapterCatalog[selectedAgents[0]!]?.product ?? selectedAgents[0]);
      const missingAction = await integrationPrompts.missingMcpAction(product);
      if (missingAction === "continue") break;
      if (missingAction === "back") throw new JourneyRestartError("Integration step requested back navigation.");
      if (missingAction === "configure-native") {
        deps.out(`Configure the MCP through ${product} in another terminal. Poimen will not install, authenticate, or configure it.`);
        continue;
      }
      refreshDiscovery();
    }
    if (integrationPrompts.discoveredConnections) {
      if (discovered.length) {
        selectedConnectionIds = await integrationPrompts.discoveredConnections(
          discovered,
          Object.keys(base.project.integrations?.connections ?? {}),
        );
      }
    } else {
      while (true) {
        integrationInputs.push(await collectIntegrationConfiguration(
          ctx, selectedAgents, integrationPrompts, false, base.project, base.local,
        ));
        if (!await integrationPrompts.addAnother(false)) break;
      }
    }
  } else {
    deps.out("Optional integrations skipped. Configure later:  poimen config --integration");
  }

  const composition = progress.run(
    "Preparing and validating consolidated setup plan",
    () => {
      const repos = composeRepoRegistrations(prepared.target, prepared.ns, prepared.plan, registrationInputs);
      const integrations = discovered.length || selectedConnectionIds.length
        ? composeDiscoveredMcpSelection(
          prepared.target, prepared.ns, repos.plan, discovered, selectedConnectionIds, discoveryReports,
        )
        : composeIntegrationConfiguration(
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
  deps.out("Planned changes");
  await renderPreviewWithDisclosure(prepared.plan, prepared.ns, deps, {
    forceDetail: opts.dryRun,
    interactive: !opts.dryRun,
  });
  if (composition.registrations.length > 0) {
    deps.out(`  ${count(composition.registrations.length, "repo")} to register, with ${count(composition.registrations.length, "local binding")}.`);
  }
  deps.out("");
  deps.out("Setup will not:");
  deps.out("  - Analyze source code");
  deps.out("  - Generate business or technical knowledge");
  deps.out("  - Start a lifecycle phase");
  deps.out("  - Store credentials");
  deps.out("  - Install, authenticate, enable, or disable native integrations");
  deps.out("");

  if (planHasConflicts(prepared.plan)) {
    renderError(deps, {
      what: "Unresolved conflicts exist",
      why: "Blocked entries are listed in the preview above. Nothing was applied.",
    });
    return 1;
  }
  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (planWrites(prepared.plan).length === 0) {
    renderNoOp(deps, `All ${count(prepared.plan.entries.length, "managed file")} already match. No changes required.`);
    renderCompletion(mode, workspaceRole, composition.project, composition.local, 0, deps, prepared);
    return 0;
  }
  if (!await deps.confirm("Apply this setup? [y/N]")) {
    renderCancelled(deps, "Setup");
    return 1;
  }

  const written = progress.run("Applying and validating Poimen setup changes", () => {
    const applied = services.applyPlan(prepared);
    try {
      services.postValidateConfiguration(prepared, deps);
      const project = readYaml(path.join(root, projectPath(prepared.ns, "project.yaml")));
      const local = readYaml(path.join(root, localPath(prepared.ns, "config.yaml")));
      const manifest = readYaml(path.join(root, runtimePath(prepared.ns, "manifest.yaml")));
      if (mode === "workspace") {
        validateWorkspaceRegistrationDocuments(prepared.ctx, prepared.ns, project, local, manifest);
      }
    } catch (error) {
      if (error instanceof CliError) {
        error.state = "Managed files were written before post-apply validation failed. Rerunning reconciles them idempotently.";
      }
      throw error;
    }
    return applied;
  }, "Setup changes applied and validated");
  deps.out(`${count(written, "file")} written.`);

  const persistedProject = readYaml(path.join(root, projectPath(prepared.ns, "project.yaml")));
  const persistedLocal = readYaml(path.join(root, localPath(prepared.ns, "config.yaml")));
  deps.out("");
  renderCompletion(mode, workspaceRole, persistedProject, persistedLocal, composition.registrations.length, deps, prepared);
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
  deps.out(createTerminalPresentation().line("muted", "Stable lower-case kebab-case ID for this repo."));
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
  deps.out(createTerminalPresentation().line("muted", "Stable ID shared by every repo in this workspace."));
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
  if (!text) throw new CliError(`Setup plan is missing ${relPath}.`);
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
  deps.out(`  Namespace   ${prepared.ns.id}`);
  const products = new Map(prepared.descriptors.map((descriptor) => [descriptor.adapter.id, descriptor.adapter.product]));
  deps.out("");
  renderAgentsTable(selectedAgents.map((id) => ({
    product: String(products.get(id) ?? id),
    enabled: true,
    available: Boolean(prepared.detections[id]?.available),
    verificationStatus: prepared.detections[id]?.verificationStatus,
  })), deps.out);
  deps.out("");
  deps.out("Operating identity");
  const identity: Array<[string, string]> = [
    ["Mode", prepared.scope.mode === "workspace" ? "Workspace" : "Standalone"],
    ["Repo ID", prepared.scope.repoId],
  ];
  if (prepared.scope.mode === "workspace") {
    identity.push(["Workspace ID", prepared.scope.workspaceId ?? "—"]);
    identity.push(["Role", prepared.scope.workspaceRole === "root" ? "Control repo" : "Workspace member"]);
  }
  const width = Math.max(...identity.map(([label]) => label.length));
  for (const [label, value] of identity) deps.out(`  ${label.padEnd(width)}   ${value}`);
  if (prepared.scope.mode === "workspace" && prepared.scope.workspaceRole === "root") {
    deps.out("");
    deps.out("Registered repos");
    const registered = project.workspace?.repos ?? [];
    const bindingLocal = {
      repo_connections: Object.fromEntries(registered.map((repo: any) => [
        repo.id,
        registrations.some((entry) => entry.input.id === repo.id) || local?.repo_connections?.[repo.id]?.path
          ? { path: "available" }
          : {},
      ])),
    };
    renderRepoTable(registered, bindingLocal, deps.out);
    deps.out("");
    deps.out(count(registered.length, "repo"));
  }
  deps.out("");
  deps.out("Integrations");
  renderIntegrationsTable(project, local, deps.out);
}

function renderCompletion(
  mode: "standalone" | "workspace",
  workspaceRole: "root" | "member" | undefined,
  project: any,
  local: any,
  newlyRegistered: number,
  deps: Pick<Deps, "out">,
  prepared: PreparedConfiguration,
): void {
  const terminal = createTerminalPresentation();
  const products = prepared.descriptors.map((descriptor) => String(descriptor.adapter.product));
  const summarize = () => {
    const pairs: Array<[string, string]> = [
      ["Namespace", prepared.ns.id],
      ["Mode", mode === "workspace"
        ? `Workspace ${workspaceRole === "member" ? "member" : "control repo"} (${prepared.scope.repoId})`
        : `Standalone repo (${prepared.scope.repoId})`],
      ["AI agents", products.join(", ")],
    ];
    const width = Math.max(...pairs.map(([label]) => label.length));
    deps.out("");
    for (const [label, value] of pairs) deps.out(`  ${label.padEnd(width)}   ${value}`);
    deps.out("");
  };
  if (mode === "standalone") {
    renderSuccess(terminal, deps, "Poimen setup completed");
    summarize();
    renderNextStep(prepared.ctx, prepared.ns, project, local, deps.out);
    return;
  }
  if (workspaceRole === "member") {
    renderSuccess(terminal, deps, "Poimen workspace member setup completed");
    summarize();
    deps.out("This repo does not control the workspace registry.");
    deps.out("Use the workspace control repo to register and initialize source repos.");
    deps.out("");
    renderNextStep(prepared.ctx, prepared.ns, project, local, deps.out);
    return;
  }
  const total = project?.workspace?.repos?.length ?? 0;
  renderSuccess(terminal, deps, "Poimen workspace setup completed");
  summarize();
  if (total === 0) {
    deps.out("No source repos are registered yet.");
    deps.out("Add repos later:  poimen config --manage-repos");
    deps.out("");
    renderNextStep(prepared.ctx, prepared.ns, project, local, deps.out, { target: "registered" });
    return;
  }
  const reportedCount = newlyRegistered || total;
  deps.out(`${count(reportedCount, "source repo")} ${newlyRegistered ? "registered" : "available"}`);
  deps.out("");
  renderNextStep(prepared.ctx, prepared.ns, project, local, deps.out, { target: "registered" });
}

function readYaml(file: string): any | undefined {
  if (!fs.existsSync(file)) return undefined;
  return parseYaml(fs.readFileSync(file, "utf8"));
}

/** @inquirer/prompts 7.x documents Ctrl+C as an Error named ExitPromptError. */
export function isPromptCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === "ExitPromptError";
}
