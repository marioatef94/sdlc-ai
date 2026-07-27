import { parse as parseYaml } from "yaml";
import * as path from "node:path";
import * as fs from "node:fs";
import { CliError, Deps, FrameworkContext, Plan, TargetRepoContext } from "../types/index.js";
import { loadAdapterDescriptor, loadFramework } from "../config/framework-loader.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import {
  validateAdapterReferences,
  validateLocalMembership,
  validateProjectMembership,
} from "../validation/semantic-validator.js";
import { buildConfigPlan, planHasConflicts, planWrites, validatePlannedContent } from "../materialization/planner.js";
import { planRuntimeSnapshot } from "../materialization/runtime-snapshot.js";
import { applyPlan, applyPlanWithValidation } from "../materialization/executor.js";
import { renderPreview } from "../ui/preview.js";
import { AgentDetection } from "../config/local-config.js";
import { DEFAULT_NAMESPACE_ID, NamespaceContext, buildNamespaceContext, validateNamespaceId } from "../framework/namespace.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath, runtimePath } from "../framework/paths.js";
import { buildRuntimeManifest, serializeRuntimeManifest } from "../config/manifest.js";
import { loadCliPackageInfo } from "../utils/cli-package.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { ScopeIdentity, assertRepoId, assertWorkspaceId, readCompleteCurrentIdentity, inferRepoId, inferWorkspaceId, readNormalizedOperatingIdentity, validateIdentity, workspaceInference } from "../config/scope.js";
import { emitDataTable } from "../ui/data-table.js";
import { renderNativeHandoff } from "../ui/native-handoff.js";
import {
  collectRepoRegistration,
  interactiveRepoRegistrationPrompts,
  type RepoRegistrationPrompts,
} from "../ui/repo-prompts.js";
import {
  composeRepoRegistrations,
  validateWorkspaceRegistrationDocuments,
  type RepoRegistrationInput,
} from "../workspace/repo-registration.js";
import {
  collectIntegrationConfiguration,
  interactiveIntegrationPrompts,
  type IntegrationPrompts,
} from "../ui/integration-prompts.js";
import {
  composeIntegrationConfiguration,
  composeIntegrationBinding,
  composeIntegrationPolicyEdit,
  composeIntegrationPolicyAction,
  composeIntegrationVerification,
  compatibleTransports,
  type IntegrationConfigurationInput,
} from "../integrations/configuration.js";
import { verifyIntegrationBindings } from "../integrations/verification.js";
import {
  collectModelMapping,
  interactiveModelMappingPrompts,
  type ModelMappingPrompts,
} from "../ui/model-prompts.js";
import { composeModelMappings, type ModelMappingInput } from "../models/configuration.js";
import { withProjectIntegrationCatalog } from "../integrations/project-catalog.js";
import { composeCustomCapability, composeCustomProvider } from "../integrations/custom-authoring.js";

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
  /** Open the interactive workspace repo-registration journey. */
  manageRepos?: boolean;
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
  if (opts.manageRepos) {
    return runRepoManagement(cwd, opts, deps, ctxOverride, repoPrompts);
  }
  if (opts.integration) {
    return runIntegrationManagement(cwd, opts, deps, ctxOverride, integrationPrompts);
  }
  if (opts.manageModels) {
    return runModelManagement(cwd, opts, deps, ctxOverride, modelPrompts);
  }
  const mutating = opts.agent.length > 0 || opts.namespace !== undefined || opts.mode !== undefined ||
    opts.workspaceRole !== undefined || opts.repoId !== undefined || opts.workspaceId !== undefined ||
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

async function runModelManagement(
  cwd: string,
  opts: ConfigOptions,
  deps: Deps,
  ctxOverride: FrameworkContext | undefined,
  prompts: ModelMappingPrompts,
): Promise<number> {
  if (!deps.isInteractive()) {
    deps.err("Model mapping management requires an interactive terminal.");
    return 1;
  }
  let ctx = ctxOverride ?? loadFramework();
  const target: TargetRepoContext = { root: path.resolve(cwd) };
  const discovery = discoverNamespace(target.root);
  if (discovery.status !== "configured") throw new CliError("Poimen is not configured. Run poimen setup.");
  const ns = discovery.ns;
  ctx = withProjectIntegrationCatalog(ctx, target.root, ns);
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const project = parseYaml(fs.readFileSync(path.join(target.root, projectRel), "utf8")) as any;
  const local = parseYaml(fs.readFileSync(path.join(target.root, localRel), "utf8")) as any;
  const agents = Object.entries<any>(project.ai_agents ?? {}).filter(([, state]) => state?.enabled).map(([id]) => id);
  deps.out("Current state");
  renderModelTable(ctx, project, local, deps.out);
  const inputs: ModelMappingInput[] = [];
  do {
    inputs.push(await collectModelMapping(agents, prompts));
  } while (await prompts.addAnother(false));
  const base: Plan = { entries: [
    { path: projectRel, action: "NO_CHANGE", owner: "core", reason: "tracked agent policy" },
    { path: localRel, action: "NO_CHANGE", owner: "core", reason: "machine-local model mappings" },
  ] };
  const composition = composeModelMappings(target, ns, base, inputs, deps.now());
  deps.out("Preview");
  renderModelTable(ctx, composition.project, composition.local, deps.out);
  renderPreview(composition.plan, deps.out);
  if (opts.dryRun) return (deps.out("Dry run: no files were changed."), 0);
  const approved = opts.yes
    ? (deps.out("Confirmation skipped via --yes; no model availability is inferred."), true)
    : await deps.confirm("Save these configuration changes? [y/N]");
  if (!approved) return (deps.out("Configuration cancelled."), deps.out("No files were changed."), 1);
  const written = applyPlan(target, composition.plan);
  deps.out("Result");
  deps.out(`Applied ${written} machine-local file change(s).`);
  deps.out("Recommended next step");
  deps.out("Use only mappings marked Verified in contextual Poimen recommendations.");
  return 0;
}

async function runIntegrationManagement(
  cwd: string,
  opts: ConfigOptions,
  deps: Deps,
  ctxOverride: FrameworkContext | undefined,
  prompts: IntegrationPrompts,
): Promise<number> {
  if (!deps.isInteractive()) {
    deps.err("Integration management requires an interactive terminal.");
    deps.err("No files were changed.");
    return 1;
  }
  let ctx = ctxOverride ?? loadFramework();
  const target: TargetRepoContext = { root: path.resolve(cwd) };
  const discovery = discoverNamespace(target.root);
  if (discovery.status !== "configured") throw new CliError("Poimen is not configured. Run poimen setup.");
  const ns = discovery.ns;
  ctx = withProjectIntegrationCatalog(ctx, target.root, ns);
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const manifestRel = runtimePath(ns, "manifest.yaml");
  const project = parseYaml(fs.readFileSync(path.join(target.root, projectRel), "utf8")) as any;
  const local = parseYaml(fs.readFileSync(path.join(target.root, localRel), "utf8")) as any;
  const manifest = parseYaml(fs.readFileSync(path.join(target.root, manifestRel), "utf8")) as any;
  const agents = Object.entries<any>(project.ai_agents ?? {}).filter(([, state]) => state?.enabled).map(([id]) => id);
  const inputs: IntegrationConfigurationInput[] = [];

  deps.out("Poimen configuration");
  deps.out("Current state");
  renderIntegrationTable(project, local, deps.out);
  deps.out("");
  const base: Plan = { entries: [
    { path: projectRel, action: "NO_CHANGE", owner: "core", reason: "integration capability policy" },
    { path: localRel, action: "NO_CHANGE", owner: "core", reason: "non-secret integration connection state" },
  ] };
  const action = await prompts.action?.() ?? "configure";
  if (action === "custom-provider" || action === "custom-capability") {
    const customPlan = action === "custom-provider"
      ? composeCustomProvider(ctx, target, ns, await requiredPrompt(prompts.customProvider, "custom provider")(ctx))
      : composeCustomCapability(ctx, target, ns, await requiredPrompt(prompts.customCapability, "custom capability")(ctx));
    deps.out("Preview");
    renderPreview(customPlan, deps.out);
    if (opts.dryRun) return (deps.out("Dry run: no files were changed."), 0);
    const approved = opts.yes
      ? (deps.out("Confirmation skipped via --yes; no executable verifier is permitted."), true)
      : await deps.confirm("Save these declarative custom integration files? [y/N]");
    if (!approved) return (deps.out("Configuration cancelled."), deps.out("No files were changed."), 1);
    const written = applyPlanWithValidation(target, customPlan, () => {
      const persistedCtx = withProjectIntegrationCatalog(ctxOverride ?? loadFramework(), target.root, ns);
      validatePersistedIntegration(target, ns, persistedCtx);
    });
    deps.out("Result");
    deps.out(`Applied and validated ${written} declarative YAML/Markdown file change(s).`);
    deps.out("Custom integrations require manual review and cannot provide automated verification logic.");
    return 0;
  }
  deps.out("Required user decisions");
  let composition;
  if (action === "verify") {
    const scope = await prompts.verificationScope?.() ?? "all";
    let selected: { capability?: string; agent?: string } | undefined;
    if (scope !== "all") {
      const configured = Object.keys(project.capabilities ?? {});
      const capability = await prompts.capability(configured.map((value) => ({ value, name: value })));
      selected = { capability };
      if (scope === "binding") {
        const bindings = Object.keys(local.integrations?.[capability]?.bindings ?? {});
        if (!bindings.length) throw new CliError(`Integration "${capability}" has no configured bindings. No files were changed.`);
        selected.agent = await requiredPrompt(prompts.agent, "agent")(
          bindings.map((value) => ({ value, name: String(ctx.adapterCatalog[value]?.product ?? value) })),
        );
      }
    }
    composition = composeIntegrationVerification(
      target,
      ns,
      base,
      verifyIntegrationBindings(ctx, local, deps, deps.now(), selected),
    );
  } else if (action === "disable" || action === "remove") {
    const configured = Object.keys(project.capabilities ?? {});
    const capability = await prompts.capability(configured.map((value) => ({ value, name: value })));
    composition = composeIntegrationPolicyAction(target, ns, base, capability, action);
  } else if (action === "bind") {
    const configured = Object.keys(project.capabilities ?? {});
    const capability = await prompts.capability(configured.map((value) => ({ value, name: value })));
    const policy = project.capabilities[capability];
    const allowed = (policy.allowed_agents ?? []).filter((agent: string) => project.ai_agents?.[agent]?.enabled);
    const agent = await requiredPrompt(prompts.agent, "agent")(
      allowed.map((value: string) => ({ value, name: String(ctx.adapterCatalog[value]?.product ?? value) })),
    );
    const hasBinding = Boolean(local.integrations?.[capability]?.bindings?.[agent]);
    const bindingAction = await requiredPrompt(prompts.bindingAction, "binding action")(hasBinding);
    if (bindingAction === "unbind") {
      composition = composeIntegrationBinding(ctx, target, ns, base, capability, agent, "unbind");
    } else {
      const providers = ctx.integrationCatalog[capability]!.providers.filter((provider: any) =>
        (policy.providers ?? []).includes(provider.id) && compatibleTransports(provider, agent).length);
      if (!providers.length) throw new CliError(`No verified compatible provider is available for "${capability}/${agent}". No files were changed.`);
      const provider = await prompts.provider(providers.map((entry: any) => ({ value: entry.id, name: entry.display_name ?? entry.id })));
      const providerEntry = providers.find((entry: any) => entry.id === provider)!;
      const transport = await requiredPrompt(prompts.transport, "transport")(
        compatibleTransports(providerEntry, agent).map((value) => ({ value, name: value })),
      );
      const reference = await prompts.connectionReference(
        local.integrations?.[capability]?.bindings?.[agent]?.connection_reference ?? undefined,
      );
      composition = composeIntegrationBinding(ctx, target, ns, base, capability, agent, bindingAction, {
        provider, transport, connectionReference: reference,
      });
    }
  } else if (action === "edit-policy") {
    const configured = Object.keys(project.capabilities ?? {});
    const capability = await prompts.capability(configured.map((value) => ({ value, name: value })));
    const policy = project.capabilities[capability];
    const catalog = ctx.integrationCatalog[capability];
    if (!catalog) throw new CliError(`Unknown integration capability "${capability}". No files were changed.`);
    const allowed = await prompts.agents(agents.map((value) => ({
      value, name: String(ctx.adapterCatalog[value]?.product ?? value),
      checked: (policy.allowed_agents ?? []).includes(value),
    })));
    const enabled = await prompts.enabled(policy.enabled);
    const activation = enabled ? await prompts.activation(policy.activation ?? "on-demand") : "disabled";
    const classification = await prompts.classification(policy.project_requirement ?? "optional");
    const permissions = structuredClone(policy.permissions ?? catalog.default_permissions);
    for (const [operation, initial] of Object.entries<any>(permissions)) {
      if (prompts.permission) permissions[operation] = await prompts.permission(
        operation, initial, catalog.default_permissions[operation],
      );
    }
    let fallback = structuredClone(policy.fallback ?? catalog.default_fallback);
    if (prompts.fallbackType && prompts.fallbackDescription) {
      fallback = {
        type: await prompts.fallbackType(fallback?.type),
        description: await prompts.fallbackDescription(fallback?.description),
      };
    }
    composition = composeIntegrationPolicyEdit(ctx, target, ns, base, {
      capability, enabled, activation, classification, agents: allowed, permissions, fallback,
    });
  } else {
    while (true) {
      inputs.push(await collectIntegrationConfiguration(ctx, agents, prompts, false, project, local));
      if (!await prompts.addAnother(false)) break;
    }
    composition = composeIntegrationConfiguration(ctx, target, ns, base, inputs, deps.now());
  }
  validateWorkspaceRegistrationDocuments(ctx, ns, composition.project, composition.local, manifest);

  deps.out("");
  deps.out("Preview");
  renderIntegrationTable(composition.project, composition.local, deps.out);
  deps.out("");
  renderPreview(composition.plan, deps.out);
  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  const approved = opts.yes
    ? (deps.out("Confirmation skipped via --yes; integration scope and native permissions are unchanged."), true)
    : await deps.confirm("Save these configuration changes? [y/N]");
  if (!approved) {
    deps.out("Configuration cancelled.");
    deps.out("No files were changed.");
    return 1;
  }
  const written = applyPlanWithValidation(target, composition.plan, () => {
    const persistedCtx = withProjectIntegrationCatalog(ctxOverride ?? loadFramework(), target.root, ns);
    validatePersistedIntegration(target, ns, persistedCtx);
  });
  deps.out("Result");
  deps.out(`Applied ${written} file change(s).`);
  deps.out("No credentials, MCP installation, authentication, or native permissions were changed.");
  deps.out("");
  deps.out("Recommended next step");
  deps.out("Complete any missing installation/authentication in the selected native AI coding agent, then rerun verification.");
  return 0;
}

function requiredPrompt<T extends (...args: any[]) => Promise<any>>(
  prompt: T | undefined,
  label: string,
): T {
  if (!prompt) throw new CliError(`The ${label} prompt is unavailable. No files were changed.`);
  return prompt;
}

function validatePersistedIntegration(
  target: TargetRepoContext,
  ns: NamespaceContext,
  ctx: FrameworkContext,
): void {
  const project = parseYaml(fs.readFileSync(path.join(target.root, projectPath(ns, "project.yaml")), "utf8"));
  const local = parseYaml(fs.readFileSync(path.join(target.root, localPath(ns, "config.yaml")), "utf8"));
  const manifest = parseYaml(fs.readFileSync(path.join(target.root, runtimePath(ns, "manifest.yaml")), "utf8"));
  validateWorkspaceRegistrationDocuments(ctx, ns, project, local, manifest);
}

async function runRepoManagement(
  cwd: string,
  opts: ConfigOptions,
  deps: Deps,
  ctxOverride: FrameworkContext | undefined,
  prompts: RepoRegistrationPrompts,
): Promise<number> {
  if (!deps.isInteractive()) {
    deps.err("Repo management requires an interactive terminal.");
    deps.err("No files were changed.");
    return 1;
  }
  let ctx = ctxOverride ?? loadFramework();
  const target: TargetRepoContext = { root: path.resolve(cwd) };
  const discovery = discoverNamespace(target.root);
  if (discovery.status !== "configured") {
    deps.err("ERROR  Poimen is not configured");
    deps.err("");
    deps.err("Next:");
    deps.err("  Run poimen setup");
    return 1;
  }
  const ns = discovery.ns;
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const manifestRel = runtimePath(ns, "manifest.yaml");
  const project = parseYaml(fs.readFileSync(path.join(target.root, projectRel), "utf8")) as any;
  const local = parseYaml(fs.readFileSync(path.join(target.root, localRel), "utf8")) as any;
  const manifest = parseYaml(fs.readFileSync(path.join(target.root, manifestRel), "utf8")) as any;

  const plan: Plan = { entries: [
    { path: projectRel, action: "NO_CHANGE", owner: "core", reason: "workspace repo registry" },
    { path: localRel, action: "NO_CHANGE", owner: "core", reason: "machine-local repo bindings" },
  ] };
  const inputs: RepoRegistrationInput[] = [];
  while (true) {
    inputs.push(await collectRepoRegistration(target.root, project, local, inputs, prompts, deps));
    if (!await prompts.addAnotherRepo(false)) break;
  }

  const composition = composeRepoRegistrations(target, ns, plan, inputs);
  validateWorkspaceRegistrationDocuments(ctx, ns, composition.project, composition.local, manifest);

  deps.out("Poimen repo-management plan");
  deps.out("");
  renderRepoTable(composition.project.workspace?.repos ?? [], composition.local, deps.out);
  for (const registration of composition.registrations) {
    deps.out("");
    deps.out(`Repo ID: ${registration.input.id}`);
    deps.out(`Display name: ${registration.input.displayName}`);
    deps.out(`Local path: ${registration.canonicalPath}`);
    deps.out(`Repo type: ${registration.input.repoType}`);
    deps.out(`Knowledge placement: ${registration.input.knowledgePlacementPolicy}`);
    deps.out(`Enabled: ${registration.input.enabled ? "Yes" : "No"}`);
  }
  deps.out("");
  renderPreview(composition.plan, deps.out);
  deps.out("");

  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (planHasConflicts(composition.plan)) {
    deps.err("Unresolved conflicts exist. Nothing was applied.");
    return 1;
  }
  const approved = opts.yes
    ? (deps.out("Confirmation skipped via --yes; repo scope and filesystem permissions are unchanged."), true)
    : await deps.confirm("Save these configuration changes? [y/N]");
  if (!approved) {
    deps.out("Configuration cancelled.");
    deps.out("No files were changed.");
    return 1;
  }

  const written = applyPlan(target, composition.plan);
  const writtenProject = parseYaml(fs.readFileSync(path.join(target.root, projectRel), "utf8"));
  const writtenLocal = parseYaml(fs.readFileSync(path.join(target.root, localRel), "utf8"));
  validateWorkspaceRegistrationDocuments(ctx, ns, writtenProject, writtenLocal, manifest);
  deps.out(`Applied ${written} file change(s).`);
  deps.out(`${composition.registrations.length} ${composition.registrations.length === 1 ? "source repo" : "source repos"} registered.`);
  deps.out("Post-apply validation: workspace registry and local repo bindings match their schemas.");
  deps.out("");
  deps.out("Recommended next step");
  deps.out("Initialize or refresh repo knowledge from an enabled AI coding agent after model mappings are verified.");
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

  let planHeading = "Planned file changes\n--------------------";
  if (opts.presentation !== "setup") {
    const agentIds = descriptors.map((current) => current.adapter.id).join(", ");
    const plural = descriptors.length === 1 ? "" : "s";
    planHeading = `Poimen configuration plan for agent${plural} "${agentIds}" (framework ${ctx.frameworkVersion}, namespace "${ns.id}"):`;
  }
  deps.out(planHeading);
  deps.out("");
  renderPreview(plan, deps.out);
  deps.out("");

  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (planHasConflicts(plan)) {
    deps.err("Unresolved conflicts exist. Nothing was applied (atomic apply requires a conflict-free plan).");
    return 1;
  }
  const writes = planWrites(plan);
  if (writes.length === 0) {
    deps.out("Configuration is already up to date. No changes required.");
    if (opts.presentation === "setup") deps.out("✓ Poimen setup completed");
    if (opts.presentation === "setup") renderCompletionHandoff(prepared, deps);
    return 0;
  }

  let approved: boolean;
  if (opts.yes) {
    approved = true;
    deps.out("Confirmation skipped via --yes (documented automation flag).");
  } else if (!deps.isInteractive()) {
    deps.err("This terminal is not interactive; approval cannot be assumed.");
    deps.err("Re-run in an interactive terminal, or pass --yes to approve explicitly.");
    deps.err("No files were changed.");
    return 1;
  } else {
    approved = await deps.confirm("Apply these Poimen configuration changes? [y/N]");
  }
  if (!approved) {
    deps.out(opts.presentation === "setup" ? "Setup cancelled." : "Configuration cancelled.");
    deps.out("No files were changed.");
    return 1;
  }

  const written = applyPreparedConfiguration(prepared, deps);
  deps.out("");
  if (opts.presentation === "setup") deps.out("✓ Poimen setup completed");
  else deps.out(`Applied ${written} file change(s).`);
  for (const current of descriptors) {
    if (!detections[current.adapter.id]!.installed) deps.out(`${current.adapter.product} runtime was not detected (verification_status: pending); materialization does not require it.`);
  }
  renderCompletionHandoff(prepared, deps);
  return 0;
}

function showConfiguration(cwd: string, deps: Deps, ctxOverride?: FrameworkContext): number {
  let ctx = ctxOverride ?? loadFramework();
  const discovery = discoverNamespace(path.resolve(cwd));
  if (discovery.status !== "configured") {
    deps.err("ERROR  Poimen is not configured");
    deps.err("");
    deps.err("Next:");
    deps.err("  Run poimen setup");
    return 1;
  }
  const project = parseYaml(fs.readFileSync(path.join(cwd, projectPath(discovery.ns, "project.yaml")), "utf8")) as any;
  const localFile = path.join(cwd, localPath(discovery.ns, "config.yaml"));
  const local = fs.existsSync(localFile) ? parseYaml(fs.readFileSync(localFile, "utf8")) as any : {};
  const identity = readNormalizedOperatingIdentity(project);
  const workspaceId = identity?.workspaceId ?? "—";
  const role = identity?.mode === "workspace"
    ? identity.workspaceRole === "root" ? "Control" : "Member"
    : "Standalone";

  deps.out("Poimen configuration");
  deps.out("");
  emitDataTable([{
    workspaceId,
    role,
    controlRepo: identity?.repoId ?? "—",
    status: identity ? "Valid" : "Invalid",
  }], [
    { header: "WORKSPACE ID", value: (row) => row.workspaceId },
    { header: "ROLE", value: (row) => row.role },
    { header: "NAMESPACE", value: () => discovery.ns.id },
  ], deps.out);

  const agentRows = Object.entries<any>(project.ai_agents ?? {}).map(([id, value]) => {
    const state = local.agents?.[id] ?? {};
    return {
      product: String(ctx.adapterCatalog[id]?.product ?? id),
      enabled: value?.enabled ? "Yes" : "No",
      availability: state.available ? "Available" : "Unavailable",
      verification: state.verification_status === "passed" ? "Verified" :
        state.verification_status === "failed" ? "Failed" : "Pending",
    };
  });
  deps.out("");
  emitDataTable(agentRows, [
    { header: "AI CODING AGENT", value: (row) => row.product },
    { header: "STATUS", value: (row) => row.enabled === "Yes" ? "Enabled" : "Disabled" },
    { header: "AVAILABILITY", value: (row) => row.availability },
  ], deps.out);

  const repos = project.workspace?.repos ?? [];
  deps.out("");
  renderRepoTable(repos, local, deps.out);
  deps.out("");
  deps.out(`${repos.length} ${repos.length === 1 ? "repo" : "repos"}`);
  deps.out("");
  renderIntegrationTable(project, local, deps.out);
  deps.out("");
  renderModelTable(ctx, project, local, deps.out);
  deps.out("");
  deps.out("Manage:");
  deps.out("  Workspace | AI coding agents | Model mappings | Repos | Integrations | Verification");
  return 0;
}

function renderRepoTable(repos: any[], local: any, out: (line: string) => void): void {
  emitDataTable<{ id: string; name: string; type: string; binding: string }>(repos.map((repo: any) => ({
    id: repo.id,
    name: repo.display_name ?? repo.id,
    type: displayRepoType(repo.classification?.repo_type),
    binding: local.repo_connections?.[repo.id]?.path ? "Available" : "Not configured",
  })), [
    { header: "REPO ID", value: (row) => row.id },
    { header: "NAME", value: (row) => row.name },
    { header: "TYPE", value: (row) => row.type },
    { header: "BINDING", value: (row) => row.binding },
  ], out);
}

function renderIntegrationTable(project: any, local: any, out: (line: string) => void): void {
  emitDataTable(Object.entries<any>(project.capabilities ?? {}).flatMap(([capability, policy]) => {
    const state = local.integrations?.[capability] ?? {};
    const bindings = Object.entries<any>(state.bindings ?? {});
    if (bindings.length === 0) {
      return [{
        capability,
        provider: (policy.providers ?? [policy.provider]).filter(Boolean).join(", ") || "-",
        agents: (policy.allowed_agents ?? policy.agents ?? []).join(", ") || "-",
        status: policy.enabled ? "Enabled, Pending binding" : "Disabled",
      }];
    }
    return bindings.map(([agent, binding]) => ({
      capability,
      provider: binding.provider,
      agents: agent,
      status: `${policy.enabled ? "Enabled" : "Disabled"}, ${binding.verification_status ?? "Pending"}`,
    }));
  }), [
    { header: "CAPABILITY", value: (row) => row.capability },
    { header: "PROVIDER", value: (row) => row.provider },
    { header: "AGENTS", value: (row) => row.agents },
    { header: "STATUS", value: (row) => row.status },
  ], out);
}

function renderModelTable(ctx: FrameworkContext, project: any, local: any, out: (line: string) => void): void {
  const rows = Object.entries<any>(project.ai_agents ?? {}).flatMap(([id, policy]) => {
    if (!policy?.enabled) return [];
    return Object.entries<string>(local.agents?.[id]?.model_mapping ?? {}).map(([capability, model]) => ({
      agent: String(ctx.adapterCatalog[id]?.product ?? id),
      capability,
      model: local.agents?.[id]?.model_mapping_verification?.[capability]?.status === "passed" ? model : "-",
      reason: local.agents?.[id]?.model_mapping_verification?.[capability]?.status === "passed"
        ? "Verified machine-local mapping"
        : "Mapping is not verified",
    }));
  });
  emitDataTable(rows, [
    { header: "AI CODING AGENT", value: (row) => row.agent },
    { header: "CAPABILITY", value: (row) => row.capability },
    { header: "RESOLVED MODEL", value: (row) => row.model },
    { header: "REASON", value: (row) => row.reason },
  ], out);
  if (!rows.length) out("Model recommendation unavailable. Configure or verify model mappings through poimen config.");
}

function readEnabledAgents(cwd: string): string[] {
  const discovery = discoverNamespace(path.resolve(cwd));
  if (discovery.status !== "configured") return [];
  const file = path.join(cwd, projectPath(discovery.ns, "project.yaml"));
  if (!fs.existsSync(file)) return [];
  const project = parseYaml(fs.readFileSync(file, "utf8")) as any;
  return Object.entries<any>(project.ai_agents ?? {})
    .filter(([, value]) => value?.enabled)
    .map(([id]) => id);
}

function displayRepoType(value: unknown): string {
  if (typeof value !== "string" || !value) return "Other";
  return value.split("-").map((word) => word === "api" ? "API" : word === "fe" ? "FE" :
    `${word.charAt(0).toUpperCase()}${word.slice(1)}`).join(" ");
}

function renderCompletionHandoff(prepared: PreparedConfiguration, deps: Pick<Deps, "out">): void {
  deps.out("");
  deps.out("Repo knowledge has not been initialized.");
  deps.out("");
  deps.out("Recommended next step");
  deps.out("");
  deps.out("Initialize repo knowledge from an enabled AI coding agent.");
  emitDataTable(prepared.descriptors.map((descriptor) => ({
    agent: descriptor.adapter.product,
    capability: "frontier-long-horizon",
    model: "Unavailable",
    reason: "Model recommendation unavailable; configure or verify model mappings through poimen config.",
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

export function prepareConfigurationCommand(
  cwd: string,
  opts: ConfigurationOptions,
  deps: Deps,
  ctxOverride?: FrameworkContext,
  detectionOverrides?: Record<string, AgentDetection>,
): PreparedConfiguration | undefined {
  let ctx = ctxOverride ?? loadFramework();
  const target: TargetRepoContext = { root: path.resolve(cwd) };
  const agents = [...new Set(opts.agents)];
  if (agents.length === 0) throw new CliError("Select at least one AI coding agent.");

  if (agents.includes("antigravity")) {
    deps.err('The legacy "antigravity" adapter combined two different Google coding agents.');
    deps.err("");
    deps.err("Select one explicitly:");
    deps.err("");
    deps.err("  poimen config --agent gemini-cli");
    deps.err("  poimen config --agent antigravity-cli");
    deps.err("");
    deps.err("No files were changed.");
    return undefined;
  }

  const nsResult = resolveNamespace(target, opts, deps);
  if (nsResult === undefined) return undefined; // resolveNamespace already reported the error
  const ns = nsResult;
  ctx = withProjectIntegrationCatalog(ctx, target.root, ns);
  if (blockLegacyConfiguration(target, ns, deps)) return undefined;
  const scope = resolveIdentity(target, ns, opts, deps);

  const descriptors = agents.map((agent) => loadAdapterDescriptor(ctx, agent));
  const descriptor = descriptors[0]!;
  for (const current of descriptors) validateAdapterReferences(ctx, current);
  validateAdapterReferences(ctx, descriptor); // semantic layer — fails before any write

  const detections = Object.fromEntries(descriptors.map((descriptor) => [
    descriptor.adapter.id,
    detectionOverrides?.[descriptor.adapter.id] ?? detectAdapterRuntime(descriptor, deps),
  ]));
  const now = deps.now();
  const plan = buildConfigPlan(ctx, target, ns, descriptors, agents, detections, now, scope);
  plan.entries.push(...buildRuntimeSnapshotEntries(ctx, target, ns, scope));
  const prepared = { ctx, target, ns, scope, descriptors, detections, plan };
  validatePreparedConfiguration(prepared);
  return prepared;
}

export function validatePreparedConfiguration(prepared: PreparedConfiguration): void {
  const schemas = new SchemaValidator(prepared.ctx);
  validatePlannedContent(prepared.ctx, prepared.ns, prepared.plan, schemas);
  semanticallyValidatePlannedDocs(prepared.ctx, prepared.ns, prepared.plan);
}

export function applyPreparedConfiguration(prepared: PreparedConfiguration, deps: Deps): number {
  const written = applyPreparedPlan(prepared);
  postValidateConfiguration(prepared, deps);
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
    deps.err(`Namespace conflict: ${discovery.reason}`);
    deps.err("No files were changed.");
    return undefined;
  }

  if (discovery.status === "configured") {
    if (opts.namespace !== undefined) {
      validateNamespaceId(opts.namespace); // surfaces invalid input even if it would also be rejected as a change
      if (opts.namespace !== discovery.ns.id) {
        deps.err(`This repo is configured with namespace "${discovery.ns.id}".`);
        deps.err("Changing the namespace after first configuration is not supported.");
        deps.err("A dedicated namespace migration workflow is required.");
        deps.err("No files were changed.");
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
    throw new CliError(`Namespace "${ns.id}" collides with an existing path: ${ns.runtimeDir} already exists in this repo. No files were changed.`);
  }
}

function buildRuntimeSnapshotEntries(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, scope?: ScopeIdentity) {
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
  return planRuntimeSnapshot(ctx, target, ns, manifestRelPath, manifestContent, enabledProfiles);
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
  schemas.assertValid("project.schema.json", parseYaml(fs.readFileSync(path.join(target.root, projRel), "utf8")), projRel);
  schemas.assertValid("local-config.schema.json", parseYaml(fs.readFileSync(path.join(target.root, localRel), "utf8")), localRel);
  validateIdentity(parseYaml(fs.readFileSync(path.join(target.root, projRel), "utf8")), parseYaml(fs.readFileSync(path.join(target.root, localRel), "utf8")), parseYaml(fs.readFileSync(path.join(target.root, runtimePath(ns, "manifest.yaml")), "utf8")));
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
  if (memberResult?.status === "ambiguous") throw new CliError(`Workspace ID could not be inferred unambiguously.\nCandidates:\n${memberResult.candidates.map((c) => `- ${c.value} — ${c.evidence}`).join("\n")}\nPass --workspace-id <id>.\nNo files were changed.`);
  const workspace = mode === "workspace" ? (opts.workspaceId ? { value: opts.workspaceId, evidence: "explicit --workspace-id", confidence: "high" as const } : memberResult?.status === "resolved" ? memberResult.candidate : inferWorkspaceId(target.root, role!, repo.value, existingProject, existingLocal)) : undefined;
  if (mode === "workspace" && !workspace) throw new CliError("Workspace ID is ambiguous for a workspace member. Pass --workspace-id <id>.");
  if (workspace) assertWorkspaceId(workspace.value);
  if (opts.yes && !deps.isInteractive() && ((inferredRepo && repo.confidence !== "high") || (!!workspace && opts.workspaceId === undefined && workspace.confidence !== "high"))) {
    throw new CliError(`Non-interactive configuration cannot approve a medium-confidence inferred identity. Re-run with an explicit --repo-id or --workspace-id. No files were changed.`);
  }
  const desired: ScopeIdentity = { mode, repoId: repo.value, ...(mode === "workspace" ? { workspaceId: workspace!.value, workspaceRole: role! } : {}) };
  if (current && (current.mode !== desired.mode || current.repoId !== desired.repoId || current.workspaceId !== desired.workspaceId || current.workspaceRole !== desired.workspaceRole)) throw new CliError("Changing operating identity after first configuration is not supported. A dedicated migration workflow is required. No files were changed.");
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

function blockLegacyConfiguration(target: TargetRepoContext, ns: NamespaceContext, deps: Deps): boolean {
  const text = readTextIfExists(path.join(target.root, projectPath(ns, "project.yaml")));
  if (text === undefined) return false;
  let project: unknown;
  try { project = parseYaml(text); } catch { return false; }
  if (readNormalizedOperatingIdentity(project)?.source !== "legacy") return false;
  deps.err("Legacy Poimen structural configuration was detected.");
  deps.err("");
  deps.err("The configuration was read for compatibility, but this command will not");
  deps.err("silently migrate it to the current operating model.");
  deps.err("");
  deps.err("An explicit migration workflow is required.");
  deps.err("");
  deps.err("No files were changed.");
  return true;
}
