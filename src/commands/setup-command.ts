import * as fs from "node:fs";
import { checkGitPrerequisite } from "../utils/git-prerequisite.js";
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
import { renderWordmark } from "../ui/brand.js";
import { presentAgentStatus } from "../ui/agent-status.js";
import { createProgressPresenter } from "../ui/progress.js";
import {
  collectDiscoveredRegistrations,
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
import { rejectStalePlan, snapshotPlanTargets } from "../materialization/stale-plan.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { renderCancelled } from "../ui/presenters/cancel.js";
import { renderError, renderPlanConflicts } from "../ui/presenters/error.js";
import { renderNoOp, renderSuccess } from "../ui/presenters/result.js";
import { count, promptNavigationInstructions } from "../ui/prompt-theme.js";
import { renderAgentsTable } from "../ui/views/agents.js";
import { renderIntegrationsTable } from "../ui/views/integrations.js";
import {
  JourneyRestartError,
  NavigationJourney,
  isWholeJourneyCancellation,
  navigableConfirm,
  navigablePrompts,
} from "../ui/navigation.js";
import { renderRepoTable } from "../ui/views/repos.js";
import {
  interactiveIntegrationPrompts,
  OTHER_CHOICE_VALUE,
  type IntegrationPrompts,
} from "../ui/integration-prompts.js";
import {
  composeProviderIntentSelection,
  type ProviderIntentInput,
} from "../integrations/configuration.js";
import { withProjectIntegrationCatalog } from "../integrations/project-catalog.js";
import { resolvePoimenReadiness } from "../readiness/resolver.js";
import { renderReadinessSummary } from "../ui/views/status.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export interface SetupOptions { dryRun: boolean; /** Choose Quick Setup without asking (interactive prompts for the remaining choices still apply). */ quick?: boolean; }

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
  const journey = new NavigationJourney(() => deps.confirm("Cancel the entire setup journey? [Y/n]"));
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

function suggestedRepoId(cwd: string): string {
  try {
    return inferRepoId(path.resolve(cwd))?.value ?? "<repo-id>";
  } catch {
    return "<repo-id>";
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
        `  poimen config --agent <agent-id> --repo-id ${suggestedRepoId(cwd)} --yes`,
      ],
    });
    return 1;
  }
  const gitFailure = checkGitPrerequisite(cwd);
  if (gitFailure) {
    renderError(deps, { what: "Git prerequisite is not met", why: gitFailure.message });
    return 1;
  }
  let ctx = ctxOverride ?? loadFramework();
  const root = path.resolve(cwd);
  const terminal = createTerminalPresentation();
  const progress = createProgressPresenter(deps);
  const wordmark = renderWordmark();
  if (wordmark) {
    deps.out(wordmark);
    deps.out("");
  }
  deps.out("Poimen Setup");
  deps.out("");
  deps.out("Target repository");
  deps.out(`  ${root}`);
  deps.out("");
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

  // Quick and Advanced share this engine; Quick only skips optional decisions and uses defaults.
  const quick = discovery.status !== "configured" && (opts.quick === true || (prompts.experience ? await prompts.experience() === "quick" : false));
  if (quick) deps.out(terminal.line("muted", "Quick Setup: default namespace; integrations and model mappings can be added later."));
  deps.out("");
  deps.out("[1/6] Namespace");
  deps.out(terminal.line("muted", "The default 'poimen' namespace is recommended. It changes generated names, never the poimen executable."));
  const namespace = discovery.status === "configured"
    ? discovery.ns.id
    : quick ? DEFAULT_NAMESPACE_ID : await promptForFirstNamespace(prompts, deps);

  deps.out("");
  deps.out("[2/6] Workspace");
  deps.out(terminal.line("muted", "Standalone is recommended for one Git repo; workspace uses this repo as a control repo for explicitly registered repos."));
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
  const betaAdapterIds = Object.entries(ctx.adapterCatalog)
    .filter(([, entry]) => entry.release_support === "beta")
    .map(([id]) => id);
  const descriptors = betaAdapterIds.map((id) => loadAdapterDescriptor(ctx, id));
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
  const preservedDeferredAgents = enabled.filter(
    (id) => ctx.adapterCatalog[id]?.release_support !== "beta",
  );
  const availableDetections = detections.filter(({ detection }) => detection.available);
  if (availableDetections.length === 0 && preservedDeferredAgents.length === 0) {
    renderError(deps, {
      what: "No beta-supported AI coding agents were detected",
      why: "Poimen probes each beta-supported agent CLI with its version command; none responded on this machine.",
      next: [
        "Install at least one supported AI coding agent, then rerun:",
        "",
        "  poimen setup",
      ],
    });
    return 1;
  }
  const selectedBetaAgents = availableDetections.length > 0
    ? await prompts.agents(availableDetections.map(({ descriptor, presentation }) => ({
      value: descriptor.adapter.id,
      name: presentation.text,
      checked: enabled.includes(descriptor.adapter.id) ||
        (enabled.length === 0 && availableDetections.length === 1),
    })))
    : [];
  const selectedAgents = [...new Set([...selectedBetaAgents, ...preservedDeferredAgents])];
  if (preservedDeferredAgents.length > 0) {
    deps.out(terminal.line(
      "muted",
      "Existing internal adapter selections were preserved for compatibility.",
    ));
  }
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
  // The base plan already reflects the disk; snapshot it now, before the repo and integration
  // prompts, so an edit made while any later prompt is open is still caught (R03).
  const baseReviewed = snapshotPlanTargets(prepared.target.root, prepared.plan);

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
      const discovered = await collectDiscoveredRegistrations(root, base.project, base.local, registrationInputs, repoPrompts, deps);
      if (discovered) {
        registrationInputs.push(...discovered);
        deps.out(`${count(registrationInputs.length, "repo")} prepared for registration`);
      }
      const manualLoop = discovered ? !quick && await repoPrompts.addAnotherRepo(false) : true;
      while (manualLoop) {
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
      deps.out("Add repos later:  poimen repo add");
    }
  } else {
    deps.out("Repo registration is managed by a workspace control repo.");
  }

  deps.out("");
  deps.out("[5/6] Integrations");
  deps.out("Integrations allow your AI coding agents to access external systems and supporting tools.");
  deps.out("");
  deps.out("Poimen records which integrations this workspace intends to use.");
  deps.out("Configuration, authentication, and verification are completed later through your");
  deps.out("AI coding agent.");
  let selectedProviderIds: string[] = [];
  if (quick) {
    deps.out("Integrations deferred (Quick Setup). Configure later:  poimen integration add");
  } else if (await integrationPrompts.configureNow(false)) {
    if (integrationPrompts.catalogSelection) {
      selectedProviderIds = await integrationPrompts.catalogSelection(
        ctx, Object.keys(base.project.integrations?.connections ?? {}),
      );
    } else {
      // Compatibility for injected/non-interactive prompt adapters. The shipped
      // interactive journey always uses the provider-centric catalog selection.
      const capability = await integrationPrompts.capability(
        Object.values(ctx.integrationCatalog).map((entry: any) => ({
          value: entry.id,
          name: entry.display_name ?? entry.id,
        })),
      );
      const providers = ctx.integrationCatalog[capability]?.providers ?? [];
      selectedProviderIds = providers.length
        ? [await integrationPrompts.provider(providers.map((provider: any) => ({
          value: provider.id,
          name: provider.display_name ?? provider.id,
        })))]
        : [];
    }
  } else {
    deps.out("Integrations skipped. Configure later:  poimen integration add");
  }
  const requestedCustom = selectedProviderIds.includes(OTHER_CHOICE_VALUE);
  selectedProviderIds = selectedProviderIds.filter((id) => id !== OTHER_CHOICE_VALUE);
  if (requestedCustom) {
    deps.out("Not listed: custom integration classification is planned; no catalog definition or connection was written.");
  }
  const providerInputs: ProviderIntentInput[] = [];
  for (const providerId of selectedProviderIds) {
    const provider = ctx.integrationProviders[providerId];
    if (!provider) throw new CliError(`Unknown integration provider "${providerId}".`);
    const existingForProvider = Object.entries<any>(base.project.integrations?.connections ?? {}).filter(([, value]) => value.provider === providerId);
    const defaultId = existingForProvider.length === 0 ? providerId : `${providerId}-${existingForProvider.length + 1}`;
    const connectionId = integrationPrompts.connectionId ? (await integrationPrompts.connectionId(defaultId)).trim() : defaultId;
    const displayName = integrationPrompts.displayName ? (await integrationPrompts.displayName(provider.display_name)).trim() : provider.display_name;
    providerInputs.push({ provider: providerId, connectionId, displayName });
  }

  const composition = progress.run(
    "Preparing and validating consolidated setup plan",
    () => {
      const repos = composeRepoRegistrations(prepared.target, prepared.ns, prepared.plan, registrationInputs);
      const integrations = composeProviderIntentSelection(
        ctx, prepared.target, prepared.ns, repos.plan, providerInputs, selectedAgents,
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
  deps.out(terminal.heading("plannedChanges"));
  // Snapshot at plan time; apply re-checks it so an edit made during review is never overwritten (SEC-08).
  const reviewed = snapshotPlanTargets(prepared.target.root, prepared.plan);
  await renderPreviewWithDisclosure(prepared.plan, prepared.ns, deps, {
    forceDetail: opts.dryRun,
    interactive: !opts.dryRun,
  });
  if (composition.registrations.length > 0) {
    deps.out(`  ${count(composition.registrations.length, "repo")} to register, with ${count(composition.registrations.length, "local binding")}.`);
  }
  deps.out("");
  deps.out("File and state boundaries:");
  deps.out(`  TRACKED / PORTABLE   .${prepared.ns.id}/ and .${prepared.ns.id}-project/ policy, configuration, and managed instructions`);
  deps.out(`  MACHINE-LOCAL        .${prepared.ns.id}-local/ paths, readiness, and raw evidence (Gitignored)`);
  deps.out("  AGENT-NATIVE         Selected Claude, Codex, or Gemini files declared by their adapters");
  deps.out("  CREDENTIALS          Never stored by Poimen");
  deps.out("");
  deps.out("Setup will not:");
  deps.out("  - Analyze source code");
  deps.out("  - Generate business or technical knowledge");
  deps.out("  - Start a lifecycle phase");
  deps.out("  - Store credentials");
  deps.out("  - Install, authenticate, enable, or disable native integrations");
  deps.out("");

  if (planHasConflicts(prepared.plan)) {
    renderPlanConflicts(deps, prepared.plan.entries.filter((entry) => entry.action === "CONFLICT"), "Blocked entries are listed in the preview above. Nothing was applied.");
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
  if (!await deps.confirm("Apply this setup? [Y/n]")) {
    renderCancelled(deps, "Setup");
    return 1;
  }

  // The earliest fingerprint of each target is the baseline the human reviewed against.
  if (rejectStalePlan(prepared.target.root, new Map([...reviewed, ...baseReviewed]), deps)) return 1;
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

async function promptForFirstNamespace(prompts: SetupPrompts, deps: Deps): Promise<string> {
  if (!prompts.useDefaultNamespace) {
    return promptForNamespace(prompts, deps, DEFAULT_NAMESPACE_ID);
  }
  if (await prompts.useDefaultNamespace(true)) {
    return DEFAULT_NAMESPACE_ID;
  }
  return promptForNamespace(prompts, deps, DEFAULT_NAMESPACE_ID);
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
  const terminal = createTerminalPresentation();
  deps.out(`${terminal.heading("review")} setup`);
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
    deps.out(terminal.heading("repos"));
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
  deps.out(terminal.heading("integrations"));
  renderIntegrationsTable(prepared.ctx, project, local, deps.out);
}

function renderCompletion(
  mode: "standalone" | "workspace",
  workspaceRole: "root" | "member" | undefined,
  _project: any,
  _local: any,
  _newlyRegistered: number,
  deps: Pick<Deps, "out">,
  prepared: PreparedConfiguration,
): void {
  const terminal = createTerminalPresentation();
  renderSuccess(terminal, deps, mode === "workspace" ? "Poimen workspace setup completed" : "Poimen setup completed");
  deps.out("");
  if (workspaceRole === "member") {
    deps.out("This workspace member does not control the workspace registry; manage registrations in the control repository.");
    deps.out("");
  }
  renderReadinessSummary(resolvePoimenReadiness(prepared.target.root), deps.out);
}

function readYaml(file: string): any | undefined {
  if (!fs.existsSync(file)) return undefined;
  return readBoundedYaml(file);
}

/** @inquirer/prompts 7.x documents Ctrl+C as an Error named ExitPromptError. */
export function isPromptCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === "ExitPromptError";
}
