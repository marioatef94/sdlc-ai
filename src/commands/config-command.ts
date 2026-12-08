import { parse as parseYaml } from "yaml";
import { checkGitPrerequisite } from "../utils/git-prerequisite.js";
import * as path from "node:path";
import * as fs from "node:fs";
import { assertNoSymlinkTargets } from "../utils/filesystem.js";
import { CliError, Deps, FrameworkContext, Plan, TargetRepoContext } from "../types/index.js";
import { loadAdapterDescriptor, loadFramework } from "../config/framework-loader.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import {
  validateAdapterReferences,
  validateRoleReferences,
  validateLocalMembership,
  validateProjectMembership,
} from "../validation/semantic-validator.js";
import { buildConfigPlan, planHasConflicts, planWrites, validatePlannedContent } from "../materialization/planner.js";
import { planRuntimeSnapshot } from "../materialization/runtime-snapshot.js";
import { withLedgerEntry } from "../materialization/generation-ledger.js";
import { applyPlan, applyPlanWithValidation } from "../materialization/executor.js";
import { reconcileSkillPolicies, reconcileGlobalSkillsForAdapters } from "../skills/materialize.js";
import { listSkillIds } from "../skills/store.js";
import { renderPreviewWithDisclosure } from "../ui/views/preview.js";
import { rejectStalePlan, snapshotPlanTargets } from "../materialization/stale-plan.js";
import { renderCancelled } from "../ui/presenters/cancel.js";
import { renderError, renderPlanConflicts, renderNotConfigured } from "../ui/presenters/error.js";
import { renderNoOp, renderSuccess } from "../ui/presenters/result.js";
import { count, promptNavigationInstructions } from "../ui/prompt-theme.js";
import { createTerminalPresentation } from "../ui/terminal.js";
import { renderDashboard } from "../ui/views/dashboard.js";
import { resolvePoimenReadiness } from "../readiness/resolver.js";
import { renderReadinessSummary } from "../ui/views/status.js";
import { renderIntegrationsTable } from "../ui/views/integrations.js";
import { renderModelsTable } from "../ui/views/models.js";
import { renderRepoTable } from "../ui/views/repos.js";
import { AgentDetection } from "../config/local-config.js";
import { DEFAULT_NAMESPACE_ID, NamespaceContext, TaskHistoryStorage, buildNamespaceContext, validateNamespaceId, withTaskStorage } from "../framework/namespace.js";
import { knowledgeRootRelative, knowledgeRoleOf } from "../knowledge/placement.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath, runtimePath } from "../framework/paths.js";
import { buildRuntimeManifest, serializeRuntimeManifest } from "../config/manifest.js";
import { loadCliPackageInfo } from "../utils/cli-package.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { ScopeIdentity, assertRepoId, assertWorkspaceId, readCompleteCurrentIdentity, inferRepoId, inferWorkspaceId, readNormalizedOperatingIdentity, validateIdentity, workspaceInference } from "../config/scope.js";
import {
  collectDiscoveredRegistrations,
  collectRepoRegistration,
  interactiveRepoRegistrationPrompts,
  scriptedRepoRegistrationPrompts,
  type RepoRegistrationPrompts,
  type ScriptedRepoValues,
} from "../ui/repo-prompts.js";
import {
  composeRepoRegistrations,
  isPlausibleBranchName,
  validateWorkspaceRegistrationDocuments,
  type RepoRegistrationInput,
} from "../workspace/repo-registration.js";
import { serializeProjectConfig } from "../config/project-config.js";
import {
  interactiveIntegrationPrompts,
  OTHER_CHOICE_VALUE,
  type IntegrationPrompts,
} from "../ui/integration-prompts.js";
import {
  composeProviderIntentSelection,
  composeProviderIntentAction,
  composeLegacyMcpReadinessMigration,
} from "../integrations/configuration.js";
import {
  collectModelMapping,
  interactiveModelMappingPrompts,
  type ModelMappingPrompts,
} from "../ui/model-prompts.js";
import { composeModelMappings, type ModelMappingInput } from "../models/configuration.js";
import { runModelMappingSession } from "../models/management.js";
import { withProjectIntegrationCatalog } from "../integrations/project-catalog.js";
import { composeCustomCapability, composeCustomProvider } from "../integrations/custom-authoring.js";
import {
  JourneyRestartError,
  NavigationJourney,
  isWholeJourneyCancellation,
  navigableConfirm,
  navigablePrompts,
} from "../ui/navigation.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export interface ConfigOptions {
  agent: string[];
  dryRun: boolean;
  /** Documented automation flag: skip the interactive apply confirmation. */
  yes: boolean;
  /** Project namespace id; omitted means "poimen" on first configuration, or the locked value thereafter. */
  namespace?: string;
  mode?: "standalone" | "workspace";
  workspaceRole?: "root" | "member";
  repoId?: string;
  workspaceId?: string;
  baseBranch?: string;
  /**
   * How lifecycle phases load existing project knowledge: "knowledge-aware"
   * (default) or "cost-optimized". This is a context-loading strategy, not
   * the Workspace Knowledge scan scope and not the manual/auto execution mode.
   */
  contextStrategy?: string;
  /**
   * Standalone mode only, locked at first configuration; ignored for
   * workspace mode, which is always local. Defaults to "local". Changing
   * it after first configuration requires a dedicated migration workflow,
   * since already-written task directories stay where they were created.
   */
  taskHistory?: string;
  /** Open the interactive workspace repo-registration journey. */
  manageRepos?: boolean;
  /** Register exactly one repo from flags without a terminal (requires --yes or --dry-run). */
  scriptedRepo?: ScriptedRepoValues;
  /** Open the interactive integration configuration journey. */
  integration?: boolean;
  /** Open the machine-local model mapping journey. */
  manageModels?: boolean;
}

export interface ConfigurationOptions extends Omit<ConfigOptions, "agent"> {
  agents: readonly string[];
  presentation?: "config" | "setup";
}

export interface PreparedConfiguration {
  ctx: FrameworkContext;
  target: TargetRepoContext;
  ns: NamespaceContext;
  scope: ScopeIdentity;
  descriptors: readonly ReturnType<typeof loadAdapterDescriptor>[];
  detections: Record<string, AgentDetection>;
  plan: Plan;
}

export async function runConfigCommand(
  cwd: string,
  opts: ConfigOptions,
  deps: Deps,
  ctxOverride?: FrameworkContext,
  repoPrompts: RepoRegistrationPrompts = interactiveRepoRegistrationPrompts,
  integrationPrompts: IntegrationPrompts = interactiveIntegrationPrompts,
  modelPrompts: ModelMappingPrompts = interactiveModelMappingPrompts,
): Promise<number> {
  if (opts.manageRepos && opts.scriptedRepo) {
    if (!opts.yes && !opts.dryRun && !deps.isInteractive()) {
      throw new CliError("Scripted repo registration requires --yes (or --dry-run) because no interactive terminal is attached.");
    }
    return runRepoManagement(cwd, opts, deps, ctxOverride, scriptedRepoRegistrationPrompts(opts.scriptedRepo), true);
  }
  if (opts.manageRepos) {
    return runNavigableConfig(deps, "repos", repoPrompts,
      (promptSet, journeyDeps) => runRepoManagement(cwd, opts, journeyDeps, ctxOverride, promptSet));
  }
  if (opts.integration) {
    return runNavigableConfig(deps, "integration", integrationPrompts,
      (promptSet, journeyDeps) => runIntegrationManagement(cwd, opts, journeyDeps, ctxOverride, promptSet));
  }
  if (opts.manageModels) {
    return runFocusedModelManagement(cwd, opts, deps, ctxOverride, modelPrompts);
  }
  const mutating = opts.agent.length > 0 || opts.namespace !== undefined || opts.mode !== undefined ||
    opts.workspaceRole !== undefined || opts.repoId !== undefined || opts.workspaceId !== undefined || opts.baseBranch !== undefined ||
    opts.contextStrategy !== undefined || opts.taskHistory !== undefined ||
    opts.dryRun || opts.yes;
  if (!mutating) return showConfiguration(cwd, deps, ctxOverride);
  let agents = opts.agent;
  if (agents.length === 0) {
    agents = readEnabledAgents(cwd);
    if (agents.length === 0) {
      throw new CliError("Select at least one AI coding agent with --agent <agent-id>.");
    }
  }
  return runConfigurationCommand(cwd, { ...opts, agents, presentation: "config" }, deps, ctxOverride);
}

export function runFocusedModelManagement(
  cwd: string,
  opts: Pick<ConfigOptions, "dryRun" | "yes">,
  deps: Deps,
  ctxOverride?: FrameworkContext,
  modelPrompts: ModelMappingPrompts = interactiveModelMappingPrompts,
): Promise<number> {
  return runModelManagement(cwd, {
      agent: [], manageRepos: false, integration: false, manageModels: true, ...opts,
    }, deps, ctxOverride, modelPrompts);
}

async function runNavigableConfig<T extends object>(
  deps: Deps,
  prefix: string,
  prompts: T,
  run: (prompts: T, deps: Deps) => Promise<number>,
): Promise<number> {
  const journey = new NavigationJourney(() => deps.confirm("Cancel the entire configuration journey? [Y/n]"));
  while (true) {
    journey.beginPass();
    try {
      return await run(
        navigablePrompts(prompts, `config.${prefix}`, journey),
        { ...deps, confirm: navigableConfirm(deps.confirm, journey) },
      );
    } catch (error) {
      if (error instanceof JourneyRestartError) continue;
      if (!isWholeJourneyCancellation(error)) throw error;
      renderCancelled(deps, "Configuration");
      return 1;
    }
  }
}

async function runModelManagement(
  cwd: string,
  opts: ConfigOptions,
  deps: Deps,
  ctxOverride: FrameworkContext | undefined,
  prompts: ModelMappingPrompts,
): Promise<number> {
  return runModelMappingSession(cwd, opts, deps, ctxOverride, prompts);
}

async function runIntegrationManagement(
  cwd: string,
  opts: ConfigOptions,
  deps: Deps,
  ctxOverride: FrameworkContext | undefined,
  prompts: IntegrationPrompts,
): Promise<number> {
  if (!deps.isInteractive()) {
    renderError(deps, { what: "Integration management requires an interactive terminal" });
    return 1;
  }
  let ctx = ctxOverride ?? loadFramework();
  const target: TargetRepoContext = { root: path.resolve(cwd) };
  const discovery = discoverNamespace(target.root);
  if (discovery.status !== "configured") {
    renderNotConfigured(deps);
    return 1;
  }
  const ns = discovery.ns;
  ctx = withProjectIntegrationCatalog(ctx, target.root, ns);
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const manifestRel = runtimePath(ns, "manifest.yaml");
  const project = readBoundedYaml(path.join(target.root, projectRel)) as any;
  const local = readBoundedYaml(path.join(target.root, localRel)) as any;
  const manifest = readBoundedYaml(path.join(target.root, manifestRel)) as any;
  const agents = Object.entries<any>(project.ai_agents ?? {}).filter(([id, state]) => state?.enabled && ctx.adapterCatalog[id]?.release_support === "beta").map(([id]) => id);
  deps.out("Poimen configuration — integrations");
  deps.out(promptNavigationInstructions());
  deps.out("");
  deps.out("Current state");
  renderIntegrationsTable(ctx, project, local, deps.out);
  deps.out("");
  const base: Plan = { entries: [
    { path: projectRel, action: "NO_CHANGE", owner: "core", reason: "integration capability policy" },
    { path: localRel, action: "NO_CHANGE", owner: "core", reason: "non-secret integration connection state" },
  ] };
  const selectedIds = Object.keys(project.integrations?.connections ?? {});
  const action = prompts.action
    ? await prompts.action("list")
    : "select";
  if (action === "custom-provider" || action === "custom-capability") {
    const customPlan = action === "custom-provider"
      ? composeCustomProvider(ctx, target, ns, await requiredPrompt(prompts.customProvider, "custom provider")(ctx))
      : composeCustomCapability(ctx, target, ns, await requiredPrompt(prompts.customCapability, "custom capability")(ctx));
    deps.out("Preview");
    const customReviewed = snapshotPlanTargets(target.root, customPlan);
    await renderPreviewWithDisclosure(customPlan, ns, deps, {
      forceDetail: opts.dryRun || opts.yes,
      interactive: !opts.dryRun && !opts.yes,
    });
    if (opts.dryRun) return (deps.out("Dry run: no files were changed."), 0);
    const approved = opts.yes
      ? (deps.out("Confirmation skipped via --yes; no executable verifier is permitted."), true)
      : await deps.confirm("Save these declarative custom integration files? [Y/n]");
    if (!approved) return (renderCancelled(deps, "Configuration"), 1);
    if (rejectStalePlan(target.root, customReviewed, deps)) return 1;
    const written = applyPlanWithValidation(target, customPlan, () => {
      const persistedCtx = withProjectIntegrationCatalog(ctxOverride ?? loadFramework(), target.root, ns);
      validatePersistedIntegration(target, ns, persistedCtx);
    });
    deps.out(`Applied and validated ${count(written, "declarative YAML/Markdown file change")}.`);
    deps.out("");
    deps.out("Next");
    deps.out("Edit the generated starter files to refine operations, permissions,");
    deps.out("and contracts. Custom integrations require manual review and cannot");
    deps.out("provide automated verification logic.");
    return 0;
  }
  let composition;
  if (action === "list") {
    renderIntegrationsTable(ctx, project, local, deps.out);
    return 0;
  } else if (action === "show") {
    if (!selectedIds.length) throw new CliError("No integrations are selected for this project.");
    const id = await requiredPrompt(prompts.connection, "logical connection")(
      selectedIds.map((value) => ({ value, name: value })),
    );
    deps.out(JSON.stringify({
      integration_id: id,
      project_policy: project.integrations?.connections?.[id] ?? null,
      readiness: local.integration_readiness?.[id]?.agents ?? {},
    }, null, 2));
    return 0;
  } else if (action === "configure-native") {
    deps.out("Invoke the Poimen configuration workflow in each enabled AI coding agent.");
    deps.out("The agent owns its native access mechanism, authentication, discovery, and verification.");
    return 0;
  } else if (action === "disable" || action === "remove") {
    if (!selectedIds.length) throw new CliError("No integrations are selected for this project.");
    const connectionId = await requiredPrompt(prompts.connection, "logical connection")(
      selectedIds.map((value) => ({ value, name: value })),
    );
    composition = composeProviderIntentAction(target, ns, base, connectionId, action);
  } else if (action === "migrate-legacy") {
    composition = composeLegacyMcpReadinessMigration(target, ns, base);
  } else if (action === "edit-policy") {
    deps.out("Advanced policy editing remains in the dedicated governance mechanism.");
    deps.out("No integration intent or native configuration was changed.");
    return 0;
  } else {
    const rawChosen = prompts.catalogSelection
      ? await prompts.catalogSelection(ctx, selectedIds)
      : [await prompts.provider(Object.keys(ctx.integrationProviders).map((value) => ({ value, name: value })))];
    const requestedCustom = rawChosen.includes(OTHER_CHOICE_VALUE);
    const chosen = rawChosen.filter((providerId) => providerId !== OTHER_CHOICE_VALUE);
    if (requestedCustom) {
      deps.out("Not listed: classify an existing custom integration, or use advanced provider authoring for a reusable definition.");
    }
    for (const providerId of chosen) {
      if (!ctx.integrationProviders[providerId]) throw new CliError(`Unknown integration provider "${providerId}".`);
    }
    if (!chosen.length) return (deps.out("No catalog integrations were selected."), 0);
    const providerInputs = [];
    for (const providerId of chosen) {
      const provider = ctx.integrationProviders[providerId]!;
      const existingForProvider = Object.entries<any>(project.integrations?.connections ?? {}).filter(([, value]) => value.provider === providerId);
      const defaultId = existingForProvider.length === 0 ? providerId : `${providerId}-${existingForProvider.length + 1}`;
      const connectionId = prompts.connectionId ? (await prompts.connectionId(defaultId)).trim() : defaultId;
      const displayName = prompts.displayName ? (await prompts.displayName(provider.display_name)).trim() : provider.display_name;
      providerInputs.push({ provider: providerId, connectionId, displayName });
    }
    composition = composeProviderIntentSelection(ctx, target, ns, base, providerInputs, agents);
  }
  validateWorkspaceRegistrationDocuments(ctx, ns, composition.project, composition.local, manifest);

  deps.out("");
  deps.out("Preview");
  renderIntegrationsTable(ctx, composition.project, composition.local, deps.out);
  deps.out("");
  const integrationReviewed = snapshotPlanTargets(target.root, composition.plan);
  await renderPreviewWithDisclosure(composition.plan, ns, deps, {
    forceDetail: opts.dryRun || opts.yes,
    interactive: !opts.dryRun && !opts.yes,
  });
  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  const approved = opts.yes
    ? (deps.out("Confirmation skipped via --yes; integration scope and native permissions are unchanged."), true)
    : await deps.confirm("Save these configuration changes? [Y/n]");
  if (!approved) {
    renderCancelled(deps, "Configuration");
    return 1;
  }
  if (rejectStalePlan(target.root, integrationReviewed, deps)) return 1;
  const written = applyPlanWithValidation(target, composition.plan, () => {
    const persistedCtx = withProjectIntegrationCatalog(ctxOverride ?? loadFramework(), target.root, ns);
    validatePersistedIntegration(target, ns, persistedCtx);
  });
  deps.out(`Applied ${count(written, "file change")}.`);
  deps.out("No credentials, MCP installation, authentication, or native permissions were changed.");
  deps.out("");
  deps.out("Next");
  deps.out("Complete native configuration, authentication, and verification through");
  deps.out("each enabled AI coding agent's Poimen configuration workflow:");
  deps.out("");
  deps.out(`  ${ns.skillPrefix}-config`);
  return 0;
}

function requiredPrompt<T extends (...args: any[]) => Promise<any>>(
  prompt: T | undefined,
  label: string,
): T {
  if (!prompt) throw new CliError(`The ${label} prompt is unavailable.`);
  return prompt;
}

function validatePersistedIntegration(
  target: TargetRepoContext,
  ns: NamespaceContext,
  ctx: FrameworkContext,
): void {
  const project = readBoundedYaml(path.join(target.root, projectPath(ns, "project.yaml")));
  const local = readBoundedYaml(path.join(target.root, localPath(ns, "config.yaml")));
  const manifest = readBoundedYaml(path.join(target.root, runtimePath(ns, "manifest.yaml")));
  validateWorkspaceRegistrationDocuments(ctx, ns, project, local, manifest);
}

async function runRepoManagement(
  cwd: string,
  opts: ConfigOptions,
  deps: Deps,
  ctxOverride: FrameworkContext | undefined,
  prompts: RepoRegistrationPrompts,
  scripted = false,
): Promise<number> {
  if (!scripted && !deps.isInteractive()) {
    renderError(deps, { what: "Repo management requires an interactive terminal" });
    return 1;
  }
  let ctx = ctxOverride ?? loadFramework();
  const target: TargetRepoContext = { root: path.resolve(cwd) };
  const discovery = discoverNamespace(target.root);
  if (discovery.status !== "configured") {
    renderNotConfigured(deps);
    return 1;
  }
  const ns = discovery.ns;
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const manifestRel = runtimePath(ns, "manifest.yaml");
  const project = readBoundedYaml(path.join(target.root, projectRel)) as any;
  const local = readBoundedYaml(path.join(target.root, localRel)) as any;
  const manifest = readBoundedYaml(path.join(target.root, manifestRel)) as any;

  const plan: Plan = { entries: [
    { path: projectRel, action: "NO_CHANGE", owner: "core", reason: "workspace repo registry" },
    { path: localRel, action: "NO_CHANGE", owner: "core", reason: "machine-local repo bindings" },
  ] };
  const inputs: RepoRegistrationInput[] = [];
  const discovered = await collectDiscoveredRegistrations(target.root, project, local, inputs, prompts, deps);
  if (discovered?.length) inputs.push(...discovered);
  const addManually = discovered ? await prompts.addAnotherRepo(false) : true;
  while (addManually) {
    inputs.push(await collectRepoRegistration(target.root, project, local, inputs, prompts, deps));
    if (!await prompts.addAnotherRepo(false)) break;
  }

  const composition = composeRepoRegistrations(target, ns, plan, inputs);
  validateWorkspaceRegistrationDocuments(ctx, ns, composition.project, composition.local, manifest);

  deps.out("Poimen configuration — repos");
  deps.out(promptNavigationInstructions());
  deps.out("");
  renderRepoTable(composition.project.workspace?.repos ?? [], composition.local, deps.out);
  for (const registration of composition.registrations) {
    deps.out("");
    deps.out(`  Repo ID               ${registration.input.id}`);
    deps.out(`  Display name          ${registration.input.displayName}`);
    deps.out(`  Local path            ${registration.canonicalPath}`);
    deps.out(`  Repo type             ${registration.input.repoType}`);
    deps.out(`  Knowledge placement   ${registration.input.knowledgePlacementPolicy}`);
    deps.out(`  Base branch           ${registration.input.baseBranch ?? composition.project.source_control?.default_base_branch ?? "master"}`);
    deps.out(`  Enabled               ${registration.input.enabled ? "Yes" : "No"}`);
  }
  deps.out("");
  const registrationReviewed = snapshotPlanTargets(target.root, composition.plan);
  await renderPreviewWithDisclosure(composition.plan, ns, deps, {
    forceDetail: opts.dryRun || opts.yes,
    interactive: !opts.dryRun && !opts.yes,
  });
  deps.out("");

  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (planHasConflicts(composition.plan)) {
    renderPlanConflicts(deps, composition.plan.entries.filter((entry) => entry.action === "CONFLICT"), "Blocked entries are listed in the preview above. Nothing was applied.");
    return 1;
  }
  const approved = opts.yes
    ? (deps.out("Confirmation skipped via --yes; repo scope and filesystem permissions are unchanged."), true)
    : await deps.confirm("Save these configuration changes? [Y/n]");
  if (!approved) {
    renderCancelled(deps, "Configuration");
    return 1;
  }

  if (rejectStalePlan(target.root, registrationReviewed, deps)) return 1;
  const written = applyPlan(target, composition.plan);
  const writtenProject = readBoundedYaml(path.join(target.root, projectRel));
  const writtenLocal = readBoundedYaml(path.join(target.root, localRel));
  validateWorkspaceRegistrationDocuments(ctx, ns, writtenProject, writtenLocal, manifest);
  deps.out(`Applied ${count(written, "file change")}.`);
  deps.out(`${count(composition.registrations.length, "source repo")} registered.`);
  deps.out("Post-apply validation: workspace registry and local repo bindings match their schemas.");
  deps.out("");
  deps.out("Next");
  deps.out("Run poimen status for repository readiness and the next action.");
  return 0;
}

export async function runConfigurationCommand(
  cwd: string,
  opts: ConfigurationOptions,
  deps: Deps,
  ctxOverride?: FrameworkContext,
): Promise<number> {
  const prepared = prepareConfigurationCommand(cwd, opts, deps, ctxOverride);
  if (!prepared) return 1;
  const { ctx, target, ns, descriptors, detections, plan } = prepared;
  // Snapshot at plan time, before any preview interaction (SEC-08).
  const reviewed = snapshotPlanTargets(target.root, plan);

  if (opts.presentation !== "setup") {
    const products = descriptors.map((current) => String(current.adapter.product)).join(", ");
    deps.out(`Poimen configuration plan for ${products} (framework ${ctx.frameworkVersion}, namespace "${ns.id}"):`);
  } else {
    deps.out("Planned file changes");
  }
  deps.out("");
  await renderPreviewWithDisclosure(plan, ns, deps, {
    forceDetail: opts.dryRun || opts.yes || !deps.isInteractive(),
    interactive: deps.isInteractive() && !opts.yes && !opts.dryRun,
  });
  deps.out("");

  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (planHasConflicts(plan)) {
    renderPlanConflicts(deps, plan.entries.filter((entry) => entry.action === "CONFLICT"), "Nothing was applied; an atomic apply requires a conflict-free plan.");
    return 1;
  }
  const terminal = createTerminalPresentation();
  const writes = planWrites(plan);
  if (writes.length === 0) {
    // Managed files already match, but skills stored by an earlier release may lack their generated skill policy file (Codex).
    reconcileSkillPolicies(target.root, ns, deps.out);
    renderNoOp(deps, `All ${count(plan.entries.length, "managed file")} already match. No changes required.`);
    if (opts.presentation === "setup") {
      renderSuccess(terminal, deps, "Poimen setup completed");
      renderCompletionHandoff(prepared, deps);
    }
    return 0;
  }

  // Validate the global skill store (the same containment check the store applies) BEFORE any
  // write: a redirected store must block with zero changes, not fail after the apply (F08).
  listSkillIds("global", target.root, ns);

  let approved: boolean;
  if (opts.yes) {
    approved = true;
    deps.out("Confirmation skipped via --yes (documented automation flag).");
  } else if (!deps.isInteractive()) {
    renderError(deps, {
      what: "This terminal is not interactive; approval cannot be assumed",
      next: [
        "Rerun in an interactive terminal, or approve explicitly:",
        "",
        `  poimen config ${prepared.descriptors.map((d) => `--agent ${d.adapter.id}`).join(" ")} --yes`,
      ],
    });
    return 1;
  } else {
    approved = await deps.confirm("Apply these Poimen configuration changes? [Y/n]");
  }
  if (!approved) {
    renderCancelled(deps, opts.presentation === "setup" ? "Setup" : "Configuration");
    return 1;
  }

  if (rejectStalePlan(target.root, reviewed, deps)) return 1;
  const written = applyPreparedConfiguration(prepared, deps);
  try {
    reconcileGlobalSkillsForAdapters(target.root, ns, descriptors.map((current) => String(current.adapter.id)), deps.out);
    reconcileSkillPolicies(target.root, ns, deps.out);
  } catch (error) {
    // The configuration is already written and validated; never claim otherwise (F08).
    deps.err(`Warning: configuration was applied; global skills were not reconciled: ${error instanceof Error ? error.message.replace(/\s*No files were changed\.?$/, "") : String(error)}. Fix the cause and rerun.`);
  }
  deps.out("");
  if (opts.presentation === "setup") renderSuccess(terminal, deps, "Poimen setup completed");
  else deps.out(`Applied ${count(written, "file change")}.`);
  for (const current of descriptors) {
    if (!detections[current.adapter.id]!.installed) deps.out(`${current.adapter.product} runtime was not detected (verification_status: pending); materialization does not require it.`);
  }
  renderCompletionHandoff(prepared, deps);
  return 0;
}

function showConfiguration(cwd: string, deps: Deps, ctxOverride?: FrameworkContext): number {
  const ctx = ctxOverride ?? loadFramework();
  const discovery = discoverNamespace(path.resolve(cwd));
  if (discovery.status !== "configured") {
    renderNotConfigured(deps);
    return 1;
  }
  const project = readBoundedYaml(path.join(cwd, projectPath(discovery.ns, "project.yaml"))) as any;
  const localFile = path.join(cwd, localPath(discovery.ns, "config.yaml"));
  const local = fs.existsSync(localFile) ? readBoundedYaml(localFile) as any : {};
  const identity = readNormalizedOperatingIdentity(project);

  renderDashboard({
    ctx: withProjectIntegrationCatalog(ctx, path.resolve(cwd), discovery.ns),
    ns: discovery.ns,
    identity: identity ? {
      mode: identity.mode,
      repoId: identity.repoId ?? "—",
      ...(identity.mode === "workspace"
        ? { workspaceId: identity.workspaceId, workspaceRole: identity.workspaceRole }
        : {}),
    } : undefined,
    project,
    local,
    knowledgeInitialized: fs.existsSync(path.join(cwd, knowledgeRootRelative(knowledgeRoleOf(discovery.manifest.identity), discovery.ns.projectDir) ?? projectPath(discovery.ns, "knowledge"))),
    readiness: resolvePoimenReadiness(cwd),
  }, deps.out);
  return 0;
}

function readEnabledAgents(cwd: string): string[] {
  const discovery = discoverNamespace(path.resolve(cwd));
  if (discovery.status !== "configured") return [];
  const file = path.join(cwd, projectPath(discovery.ns, "project.yaml"));
  if (!fs.existsSync(file)) return [];
  const project = readBoundedYaml(file) as any;
  return Object.entries<any>(project.ai_agents ?? {})
    .filter(([, value]) => value?.enabled)
    .map(([id]) => id);
}

function renderCompletionHandoff(prepared: PreparedConfiguration, deps: Pick<Deps, "out">): void {
  deps.out("");
  renderReadinessSummary(resolvePoimenReadiness(prepared.target.root), deps.out);
}

export function prepareConfigurationCommand(
  cwd: string,
  opts: ConfigurationOptions,
  deps: Deps,
  ctxOverride?: FrameworkContext,
  detectionOverrides?: Record<string, AgentDetection>,
): PreparedConfiguration | undefined {
  const gitFailure = checkGitPrerequisite(cwd);
  if (gitFailure) throw new CliError(gitFailure.message);
  let ctx = ctxOverride ?? loadFramework();
  const target: TargetRepoContext = { root: path.resolve(cwd) };
  const agents = [...new Set(opts.agents)];
  if (agents.length === 0) throw new CliError("Select at least one AI coding agent.");

  const nonPublicAgents = agents.filter((agent) => ctx.adapterCatalog[agent]?.release_support !== "beta");
  if (nonPublicAgents.length > 0) throw new CliError(`AI coding agent "${nonPublicAgents[0]}" is not supported by this public beta.`);

  const nsResult = resolveNamespace(target, opts, deps);
  if (nsResult === undefined) return undefined; // resolveNamespace already reported the error
  const baseNs = nsResult;
  ctx = withProjectIntegrationCatalog(ctx, target.root, baseNs);
  if (blockLegacyConfiguration(target, baseNs, deps)) return undefined;
  const scope = resolveIdentity(target, baseNs, opts, deps);
  const taskHistoryStorage = resolveTaskHistoryStorage(target, baseNs, scope, opts);
  const ns = scope ? withTaskStorage(baseNs, { ...scope, taskHistoryStorage }) : baseNs;

  const descriptors = agents.map((agent) => loadAdapterDescriptor(ctx, agent));
  const descriptor = descriptors[0]!;
  for (const current of descriptors) validateAdapterReferences(ctx, current);
  validateAdapterReferences(ctx, descriptor); // semantic layer — fails before any write
  validateRoleReferences(ctx); // role catalog semantic layer — fails before any write

  const detections = Object.fromEntries(descriptors.map((descriptor) => [
    descriptor.adapter.id,
    detectionOverrides?.[descriptor.adapter.id] ?? detectAdapterRuntime(descriptor, deps),
  ]));
  const now = deps.now();
  const plan = buildConfigPlan(ctx, target, ns, descriptors, agents, detections, now, scope);
  if (opts.baseBranch !== undefined) applyBaseBranchOption(target, ns, plan, opts.baseBranch);
  if (opts.contextStrategy !== undefined) applyContextStrategyOption(target, ns, plan, opts.contextStrategy);
  plan.entries.push(...buildRuntimeSnapshotEntries(ctx, target, ns, scope, agents));
  plan.entries = withLedgerEntry(plan, target, ns).entries;
  const prepared = { ctx, target, ns, scope, descriptors, detections, plan };
  validatePreparedConfiguration(prepared);
  return prepared;
}

function applyBaseBranchOption(target: TargetRepoContext, ns: NamespaceContext, plan: Plan, value: string): void {
  const baseBranch = value.trim();
  if (!isPlausibleBranchName(baseBranch)) throw new CliError(`Invalid base branch "${value}".`);
  const rel = projectPath(ns, "project.yaml");
  const entry = plan.entries.find((candidate) => candidate.path === rel);
  if (!entry || entry.action === "CONFLICT") throw new CliError(`Configuration plan cannot update ${rel}.`);
  const current = entry.desiredContent ?? readTextIfExists(path.join(target.root, rel));
  if (!current) throw new CliError(`Configuration plan did not produce ${rel}.`);
  const project = parseYaml(current) as any;
  project.source_control = { ...(project.source_control ?? {}), default_base_branch: baseBranch };
  const desiredContent = serializeProjectConfig(project);
  const onDisk = readTextIfExists(path.join(target.root, rel));
  entry.action = onDisk === desiredContent ? "NO_CHANGE" : onDisk === undefined ? "CREATE" : "UPDATE";
  entry.reason = `source-control default base branch: ${baseBranch}`;
  entry.desiredContent = entry.action === "NO_CHANGE" ? undefined : desiredContent;
}

const CONTEXT_STRATEGIES = ["knowledge-aware", "cost-optimized"] as const;

/**
 * Persist the context strategy (how lifecycle phases load existing project
 * knowledge) into the tracked project.yaml `context.mode` field. This is
 * distinct from the Workspace Knowledge scan scope (`--scan`) and the manual/auto
 * execution mode; see governance/context-policy.md.
 */
function applyContextStrategyOption(target: TargetRepoContext, ns: NamespaceContext, plan: Plan, value: string): void {
  const strategy = value.trim();
  if (!(CONTEXT_STRATEGIES as readonly string[]).includes(strategy)) {
    throw new CliError(`Invalid context strategy "${value}". Use knowledge-aware or cost-optimized.`);
  }
  const rel = projectPath(ns, "project.yaml");
  const entry = plan.entries.find((candidate) => candidate.path === rel);
  if (!entry || entry.action === "CONFLICT") throw new CliError(`Configuration plan cannot update ${rel}.`);
  const current = entry.desiredContent ?? readTextIfExists(path.join(target.root, rel));
  if (!current) throw new CliError(`Configuration plan did not produce ${rel}.`);
  const project = parseYaml(current) as any;
  project.context = { ...(project.context ?? {}), mode: strategy };
  const desiredContent = serializeProjectConfig(project);
  const onDisk = readTextIfExists(path.join(target.root, rel));
  entry.action = onDisk === desiredContent ? "NO_CHANGE" : onDisk === undefined ? "CREATE" : "UPDATE";
  entry.reason = `context strategy: ${strategy}`;
  entry.desiredContent = entry.action === "NO_CHANGE" ? undefined : desiredContent;
}

export function validatePreparedConfiguration(prepared: PreparedConfiguration): void {
  // Before any backup, journal or write: no planned target may be a symbolic link.
  assertNoSymlinkTargets(prepared.target.root, prepared.plan.entries
    .filter((entry) => entry.action === "CREATE" || entry.action === "UPDATE" || entry.action === "DELETE" || (entry.action === "CONFLICT" && entry.proposedContent !== undefined))
    .map((entry) => entry.path));
  const schemas = new SchemaValidator(prepared.ctx);
  validatePlannedContent(prepared.ctx, prepared.ns, prepared.plan, schemas);
  semanticallyValidatePlannedDocs(prepared.ctx, prepared.ns, prepared.plan);
}

export function applyPreparedConfiguration(prepared: PreparedConfiguration, deps: Deps): number {
  const written = applyPreparedPlan(prepared);
  try {
    postValidateConfiguration(prepared, deps);
  } catch (error) {
    if (error instanceof CliError) {
      error.state = "Managed files were written before post-apply validation failed. Rerunning reconciles them idempotently.";
    }
    throw error;
  }
  return written;
}

export function applyPreparedPlan(prepared: PreparedConfiguration): number {
  return applyPlan(prepared.target, prepared.plan);
}

export function postValidateConfiguration(prepared: PreparedConfiguration, deps: Deps): void {
  postValidate(prepared.ctx, prepared.ns, prepared.target, deps);
}

/**
 * Resolve and lock the project namespace. Returns undefined (having already
 * reported the error via deps.err) when resolution fails; the caller must
 * treat that as exit code 1 with zero writes.
 */
function resolveNamespace(target: TargetRepoContext, opts: Pick<ConfigurationOptions, "namespace">, deps: Deps): NamespaceContext | undefined {
  const discovery = discoverNamespace(target.root);

  if (discovery.status === "conflict") {
    renderError(deps, { what: `Namespace conflict: ${discovery.reason}` });
    return undefined;
  }

  if (discovery.status === "configured") {
    if (opts.namespace !== undefined) {
      validateNamespaceId(opts.namespace); // surfaces invalid input even if it would also be rejected as a change
      if (opts.namespace !== discovery.ns.id) {
        renderError(deps, {
          what: `This repo is configured with namespace "${discovery.ns.id}"`,
          why: "Changing the namespace after first configuration is not supported; a dedicated namespace migration workflow is required.",
        });
        return undefined;
      }
    }
    return discovery.ns;
  }

  // Not configured: first configuration creates and locks the namespace.
  const id = opts.namespace ?? DEFAULT_NAMESPACE_ID;
  validateNamespaceId(id); // throws CliError (invalid shape / reserved) before any write
  const ns = buildNamespaceContext(id);
  assertNoNamespaceCollision(target, ns);
  return ns;
}

/**
 * Reject a fresh namespace whose runtime directory already exists for an
 * unrelated reason. The project/local directories are not checked here:
 * their per-file materializers already reconcile pre-existing content
 * (deep-merge / schema validation), including repos migrating from
 * before the namespace runtime manifest existed.
 */
function assertNoNamespaceCollision(target: TargetRepoContext, ns: NamespaceContext): void {
  if (fs.existsSync(path.join(target.root, ns.runtimeDir))) {
    throw new CliError(`Namespace "${ns.id}" collides with an existing path: ${ns.runtimeDir} already exists in this repo.`);
  }
}

function buildRuntimeSnapshotEntries(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, scope: ScopeIdentity | undefined, enabledAdapters: string[]) {
  const cli = loadCliPackageInfo();
  const manifestRelPath = runtimePath(ns, "manifest.yaml");
  const existingManifest = readTextIfExists(path.join(target.root, manifestRelPath));
  // Preserve an old manifest when reconciling an old project without an explicit
  // scope. This is compatibility interpretation, not an implicit migration.
  const manifestContent = scope === undefined && existingManifest !== undefined
    ? existingManifest
    : serializeRuntimeManifest(buildRuntimeManifest(ns, cli, ctx.frameworkVersion, scope!));

  const existingProjectText = readTextIfExists(path.join(target.root, projectPath(ns, "project.yaml")));
  let enabledProfiles: string[] = [];
  if (existingProjectText !== undefined) {
    try {
      const parsed = parseYaml(existingProjectText) as Record<string, any>;
      enabledProfiles = parsed?.profiles?.enabled ?? [];
    } catch {
      enabledProfiles = [];
    }
  }
  return planRuntimeSnapshot(ctx, target, ns, manifestRelPath, manifestContent, enabledProfiles, enabledAdapters);
}

export function detectAdapterRuntime(descriptor: ReturnType<typeof loadAdapterDescriptor>, deps: Deps): AgentDetection {
  const runtime = descriptor.runtime;
  if (!runtime) return { installed: false, available: false, verificationStatus: "pending" };
  const expectedPrefix = `${runtime.command} `;
  if (!runtime.verification.startsWith(expectedPrefix)) {
    return { installed: false, available: false, verificationStatus: "pending" };
  }
  const args = runtime.verification.slice(expectedPrefix.length).split(/\s+/).filter(Boolean);
  if (args.length === 0) return { installed: false, available: false, verificationStatus: "pending" };

  const probe = deps.probeVersion(runtime.command, args);
  if (probe.ok) {
    try {
      const match = new RegExp(runtime.version_pattern, "i").exec(probe.output);
      if (match?.[1]) {
        return {
          installed: true,
          available: true,
          verificationStatus: "passed",
          version: match[1],
        };
      }
    } catch {
      // Invalid adapter contracts fail closed and remain non-blocking for config.
    }
  }
  return { installed: false, available: false, verificationStatus: "pending" };
}

/** Semantic (layer 3) validation of the documents about to be written. */
function semanticallyValidatePlannedDocs(ctx: FrameworkContext, ns: NamespaceContext, plan: ReturnType<typeof buildConfigPlan>): void {
  const projectConfigPath = projectPath(ns, "project.yaml");
  const localConfigPath = localPath(ns, "config.yaml");
  let project: any;
  let local: any;
  for (const e of plan.entries) {
    if (!e.desiredContent) continue;
    if (e.path === projectConfigPath) { project = parseYaml(e.desiredContent); validateProjectMembership(ctx, project); }
    if (e.path === localConfigPath) { local = parseYaml(e.desiredContent); validateLocalMembership(ctx, local); }
  }
  if (project) validateIdentity(project, local);
}

/** Validate the resulting on-disk files after apply. */
function postValidate(ctx: FrameworkContext, ns: NamespaceContext, target: TargetRepoContext, deps: Deps): void {
  const schemas = new SchemaValidator(ctx);
  const projRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  schemas.assertValid("project.schema.json", readBoundedYaml(path.join(target.root, projRel)), projRel);
  schemas.assertValid("local-config.schema.json", readBoundedYaml(path.join(target.root, localRel)), localRel);
  validateIdentity(readBoundedYaml(path.join(target.root, projRel)), readBoundedYaml(path.join(target.root, localRel)), readBoundedYaml(path.join(target.root, runtimePath(ns, "manifest.yaml"))));
  deps.out("Post-apply validation: project and local configuration match their schemas.");
}

function resolveIdentity(target: TargetRepoContext, ns: NamespaceContext, opts: ConfigurationOptions, deps: Deps): ScopeIdentity {
  const existingText = readTextIfExists(path.join(target.root, projectPath(ns, "project.yaml")));
  const existingProject = existingText ? parseYaml(existingText) : undefined;
  const normalized = readNormalizedOperatingIdentity(existingProject);
  const mode = opts.mode ?? normalized?.mode ?? "standalone";
  if (!["standalone", "workspace"].includes(mode)) throw new CliError(`Invalid mode "${mode}". Use standalone or workspace.`);
  const role = mode === "workspace" ? (opts.workspaceRole ?? normalized?.workspaceRole ?? "root") : undefined;
  if (role && !["root", "member"].includes(role)) throw new CliError(`Invalid workspace role "${role}". Use root or member.`);
  if (mode === "standalone" && (opts.workspaceId || opts.workspaceRole)) throw new CliError("Workspace options are valid only with --mode workspace.");
  const current = readCompleteCurrentIdentity(existingProject);
  const inferredRepo = opts.repoId === undefined;
  const repo = opts.repoId ? { value: opts.repoId, evidence: "explicit --repo-id", confidence: "high" as const } : inferRepoId(target.root, existingProject);
  if (!repo) throw new CliError("Repo ID could not be inferred safely. Pass --repo-id <id>.");
  assertRepoId(repo.value);
  const localText = readTextIfExists(path.join(target.root, localPath(ns, "config.yaml")));
  let existingLocal: any;
  try { existingLocal = localText ? parseYaml(localText) : undefined; } catch { existingLocal = undefined; }
  const memberResult = role === "member" && !opts.workspaceId ? workspaceInference(existingLocal) : undefined;
  if (memberResult?.status === "ambiguous") throw new CliError(`Workspace ID could not be inferred unambiguously.\nCandidates:\n${memberResult.candidates.map((c) => `- ${c.value} — ${c.evidence}`).join("\n")}\nPass --workspace-id <id>.`);
  const workspace = mode === "workspace" ? (opts.workspaceId ? { value: opts.workspaceId, evidence: "explicit --workspace-id", confidence: "high" as const } : memberResult?.status === "resolved" ? memberResult.candidate : inferWorkspaceId(target.root, role!, repo.value, existingProject, existingLocal)) : undefined;
  if (mode === "workspace" && !workspace) throw new CliError("Workspace ID is ambiguous for a workspace member. Pass --workspace-id <id>.");
  if (workspace) assertWorkspaceId(workspace.value);
  if (opts.yes && !deps.isInteractive() && ((inferredRepo && repo.confidence !== "high") || (!!workspace && opts.workspaceId === undefined && workspace.confidence !== "high"))) {
    throw new CliError(`Non-interactive configuration cannot approve a medium-confidence inferred identity. Re-run with an explicit --repo-id or --workspace-id.`);
  }
  const desired: ScopeIdentity = { mode, repoId: repo.value, ...(mode === "workspace" ? { workspaceId: workspace!.value, workspaceRole: role! } : {}) };
  if (current && (current.mode !== desired.mode || current.repoId !== desired.repoId || current.workspaceId !== desired.workspaceId || current.workspaceRole !== desired.workspaceRole)) throw new CliError("Changing operating identity after first configuration is not supported. A dedicated migration workflow is required.");
  deps.out("Operating identity preview:");
  deps.out(`  Repo ID: ${repo.value}`); deps.out(`  Evidence: ${repo.evidence}`); deps.out(`  Confidence: ${repo.confidence}` + (repo.fallback ? " (fallback)" : ""));
  if (workspace) {
    deps.out(`  Workspace ID: ${workspace.value}`);
    deps.out(`  Evidence: ${workspace.evidence}`);
    deps.out(`  Confidence: ${workspace.confidence}` + (workspace.fallback ? " (fallback)" : ""));
    deps.out(`  Workspace role: ${role === "root" ? "Control repo" : "Workspace member"}`);
  }
  return desired;
}

const TASK_HISTORY_STORAGES = ["local", "tracked"] as const;

/**
 * Resolve task-history storage for standalone mode: "local" by default,
 * "tracked" only when explicitly requested. Locked at first configuration —
 * changing it afterward is rejected, since already-written task directories
 * stay at their original path and a silent flip would strand or duplicate
 * them. Workspace mode ignores this option entirely; it is always local.
 */
function resolveTaskHistoryStorage(
  target: TargetRepoContext,
  ns: NamespaceContext,
  scope: ScopeIdentity,
  opts: Pick<ConfigurationOptions, "taskHistory">,
): TaskHistoryStorage | undefined {
  if (scope.mode !== "standalone") return undefined;
  if (opts.taskHistory !== undefined && !(TASK_HISTORY_STORAGES as readonly string[]).includes(opts.taskHistory)) {
    throw new CliError(`Invalid task history storage "${opts.taskHistory}". Use local or tracked.`);
  }
  const manifestText = readTextIfExists(path.join(target.root, runtimePath(ns, "manifest.yaml")));
  if (manifestText === undefined) return (opts.taskHistory as TaskHistoryStorage | undefined) ?? "local";
  const existingTasksPath: string | undefined = (parseYaml(manifestText) as any)?.paths?.tasks;
  // Absent entirely predates task-storage resolution; reconcile to the original tracked default.
  const current: TaskHistoryStorage =
    existingTasksPath === undefined || existingTasksPath === `${ns.projectDir}/tasks` ? "tracked" : "local";
  if (opts.taskHistory !== undefined && opts.taskHistory !== current) {
    throw new CliError(
      `This repo's task history storage is already set to "${current}". Changing task history storage ` +
      "after first configuration is not supported; a dedicated migration workflow is required.",
    );
  }
  return current;
}

function blockLegacyConfiguration(target: TargetRepoContext, ns: NamespaceContext, deps: Deps): boolean {
  const text = readTextIfExists(path.join(target.root, projectPath(ns, "project.yaml")));
  if (text === undefined) return false;
  let project: unknown;
  try { project = parseYaml(text); } catch { return false; }
  if (readNormalizedOperatingIdentity(project)?.source !== "legacy") return false;
  renderError(deps, {
    what: "Legacy Poimen structural configuration was detected",
    why: "The configuration was read for compatibility, but this command will not silently migrate it to the current operating model.",
    next: ["An explicit migration workflow is required."],
  });
  return true;
}

