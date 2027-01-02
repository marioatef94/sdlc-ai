import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { Deps, FrameworkContext } from "../types/index.js";
import { CliError } from "../types/index.js";
import { loadFramework } from "../config/framework-loader.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { readNormalizedOperatingIdentity } from "../config/scope.js";
import { withProjectIntegrationCatalog } from "../integrations/project-catalog.js";
import { emitDataTable } from "../ui/data-table.js";
import { emitJson } from "../ui/json-output.js";
import { repoTypeLabel } from "../ui/views/repos.js";
import { nativeConfigCommand } from "../ui/native-handoff.js";
import { isPlausibleBranchName } from "../workspace/repo-registration.js";
import { backfillLegacyIntegrationConnections, serializeProjectConfig } from "../config/project-config.js";
import { serializeLocalConfig } from "../config/local-config.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { validateProjectMembership } from "../validation/semantic-validator.js";
import { planProfileSnapshot } from "../materialization/runtime-snapshot.js";
import { applyPlanWithValidation } from "../materialization/executor.js";
import { validateLocalMembership } from "../validation/semantic-validator.js";
import { loadAdapterDescriptor } from "../config/framework-loader.js";
import { detectAdapterRuntime } from "./config-command.js";
import { capabilityProfiles, assertModelIdentifier, setLocalModelMapping, removeLocalModelMapping, type CapabilityProfile } from "../models/configuration.js";
import { renderModelsTable, modelDocument } from "../ui/views/models.js";
import { modelMappingWarning } from "../adapters/registry.js";
import { effectiveModelConfig, readGlobalModels, writeGlobalModels } from "../models/global-mappings.js";
import { recommendProfiles } from "../discovery/profile-detection.js";
import { runtimePath } from "../framework/paths.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { deriveIntegrationStatus } from "../integrations/status-view.js";
import { assertConnectionId } from "../integrations/configuration.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

function readState(cwd: string): { ctx: FrameworkContext; project: any; local: any; ns: any } {
  const root = path.resolve(cwd);
  const result = discoverNamespace(root);
  if (result.status !== "configured") {
    throw new CliError("Poimen is not configured here. Run this command from a configured workspace control repo.");
  }
  const ns = result.ns;
  const rawProject = readBoundedYaml(path.join(root, projectPath(ns, "project.yaml"))) as any;
  const localFile = path.join(root, localPath(ns, "config.yaml"));
  const local = fs.existsSync(localFile) ? readBoundedYaml(localFile) as any : {};
  const ctx = withProjectIntegrationCatalog(loadFramework(), root, ns);
  const project = backfillLegacyIntegrationConnections(rawProject, ctx);
  return { ctx, project, local, ns };
}

export function runRepoListCommand(cwd: string, deps: Pick<Deps, "out">, json = false): number {
  const { project, local } = readState(cwd);
  const identity = readNormalizedOperatingIdentity(project);
  if (identity?.mode !== "workspace" || identity.workspaceRole !== "root") {
    throw new CliError("poimen repo list requires a workspace control repo. Run it from the workspace root registry.");
  }
  const repos = project.workspace?.repos ?? [];
  if (json) {
    emitJson(deps.out, { repositories: repos.map((repo: any) => {
      const binding = local.repo_connections?.[repo.id]?.path;
      return {
        id: repo.id, display_name: repo.display_name ?? repo.id,
        repo_type: repo.classification?.repo_type ?? (typeof repo.classification === "string" ? repo.classification : "unspecified"),
        enabled: repo.enabled !== false,
        knowledge_placement: repo.knowledge?.placement_policy ?? "target-repo",
        base_branch: repo.base_branch ?? project.source_control?.default_base_branch ?? "master",
        initialization_status: repo.knowledge?.initialization_status ?? "registered",
        bound: Boolean(binding), path: binding ?? null,
      };
    }) });
    return 0;
  }
  if (!repos.length) {
    deps.out("No repos registered.");
    deps.out("Add one:  poimen repo add");
    return 0;
  }
  emitDataTable<any>(repos.map((repo: any) => {
    const binding = local.repo_connections?.[repo.id]?.path;
    return {
      id: repo.id, name: repo.display_name ?? repo.id,
      type: repoTypeLabel(repo.classification?.repo_type),
      enabled: repo.enabled === false ? "Disabled" : "Enabled",
      placement: repo.knowledge?.placement_policy ?? "target-repo",
      base: repo.base_branch ?? project.source_control?.default_base_branch ?? "master",
      initialized: repo.knowledge?.initialization_status ?? "registered",
      binding: binding ? "Available" : "Missing",
      path: binding ?? "—",
    };
  }), [
    { header: "REPO ID", value: (row) => row.id },
    { header: "NAME", value: (row) => row.name },
    { header: "TYPE", value: (row) => row.type },
    { header: "BASE", value: (row) => row.base },
    { header: "PLACEMENT", value: (row) => row.placement },
    { header: "BINDING", value: (row) => row.binding === "Available" ? `Available: ${row.path}` : "Missing" },
    { header: "STATUS", value: (row) => `${row.enabled}; ${row.initialized}` },
  ], deps.out);
  deps.out(`${repos.length} registered repo${repos.length === 1 ? "" : "s"}.`);
  return 0;
}

export async function runRepoUpdateCommand(
  cwd: string,
  repoId: string,
  baseBranch: string,
  opts: { dryRun: boolean; yes: boolean },
  deps: Pick<Deps, "out" | "confirm">,
): Promise<number> {
  const root = path.resolve(cwd);
  const { ctx, project, ns } = readState(root);
  const identity = readNormalizedOperatingIdentity(project);
  if (identity?.mode !== "workspace" || identity.workspaceRole !== "root") {
    throw new CliError("poimen repo update requires a workspace control repo.");
  }
  const normalizedBase = baseBranch.trim();
  if (!isPlausibleBranchName(normalizedBase)) throw new CliError(`Invalid base branch "${baseBranch}".`);
  const candidate = structuredClone(project);
  const repo = candidate.workspace?.repos?.find((entry: any) => entry.id === repoId);
  if (!repo) throw new CliError(`Repo "${repoId}" is not registered.`);
  repo.base_branch = normalizedBase;
  new SchemaValidator(ctx).assertValid("project.schema.json", candidate, projectPath(ns, "project.yaml"));
  validateProjectMembership(ctx, candidate);
  const rel = projectPath(ns, "project.yaml");
  const current = readBoundedText(path.join(root, rel), MAX_REPOSITORY_TEXT_BYTES, "resource-commands.ts input");
  const desiredContent = serializeProjectConfig(candidate);
  if (current === desiredContent) {
    deps.out(`Repo "${repoId}" already uses base branch "${normalizedBase}".`);
    return 0;
  }
  deps.out(`Repo base branch: ${repoId} -> ${normalizedBase}`);
  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (!opts.yes && !await deps.confirm("Save this repo base-branch change? [y/N]")) {
    deps.out("Configuration cancelled. No files were changed.");
    return 1;
  }
  applyPlanWithValidation({ root }, { entries: [{
    path: rel, action: "UPDATE", owner: "core", reason: `repo ${repoId} base branch`, desiredContent,
  }] }, () => {
    const persisted = readBoundedYaml(path.join(root, rel));
    new SchemaValidator(ctx).assertValid("project.schema.json", persisted, rel);
    validateProjectMembership(ctx, persisted);
  });
  deps.out(`Updated ${repoId}. Branch creation remains local and occurs only during Requirements.`);
  return 0;
}

export function runIntegrationListCommand(cwd: string, filter: string | undefined, deps: Pick<Deps, "out">): number {
  const { ctx, project, local } = readState(cwd);
  const query = filter?.trim().toLocaleLowerCase("en-US") ?? "";
  const selected = new Set(Object.keys(project.integrations?.connections ?? {}));
  const rows = Object.entries<any>(ctx.integrationProviders)
    .filter(([id, entry]) => !query || [
      id, entry.display_name, entry.purpose, ...(entry.capabilities ?? []),
    ].filter(Boolean).join(" ").toLocaleLowerCase("en-US").includes(query))
    .map(([id, entry]) => ({
      id, name: entry.display_name ?? id, purpose: entry.purpose ?? "—",
      capabilities: (entry.capabilities ?? []).join(", "),
      selected: selected.has(id) ? "Yes" : "No",
      nativeStatus: selected.has(id)
        ? [...new Set(Object.values<any>(local.integration_readiness?.[id]?.agents ?? {})
          .map((state) => state.status ?? "pending"))].join(", ") || "pending"
        : "Not selected",
    }));
  if (!rows.length) {
    deps.out("No integrations matched the catalog filter.");
    deps.out("Try another filter or run:  poimen integration list");
    return 0;
  }
  emitDataTable<any>(rows, [
    { header: "INTEGRATION", value: (row) => `${row.name} (${row.id})` },
    { header: "CAPABILITY", value: (row) => row.capabilities },
    { header: "SELECTED", value: (row) => row.selected },
    { header: "NATIVE STATUS", value: (row) => row.nativeStatus },
  ], deps.out);
  deps.out(`${rows.length} catalog integration${rows.length === 1 ? "" : "s"}.`);
  return 0;
}

export function runIntegrationStatusCommand(cwd: string, id: string | undefined, deps: Pick<Deps, "out">): number {
  const { ctx, project, local, ns } = readState(cwd);
  const selected = Object.keys(project.integrations?.connections ?? {});
  if (id && !selected.includes(id)) throw new CliError(`Integration "${id}" is not selected in this project.`);
  const ids = id ? [id] : selected;
  if (!ids.length) {
    deps.out("No integrations selected. Add one:  poimen integration add");
    return 0;
  }
  const rows = ids.flatMap((integrationId) => {
    const policy = project.integrations.connections[integrationId];
    return (policy.allowed_agents ?? []).map((agent: string) => {
      const binding = local.integration_readiness?.[integrationId]?.agents?.[agent];
      const status = binding?.status ?? "pending";
      const stale = binding?.verified_at && Date.now() - Date.parse(binding.verified_at) > 30 * 86400000;
      return {
        integration: ctx.integrationProviders[integrationId]?.display_name ?? integrationId,
        agent, selected: "Yes", native: stale ? `${status} (stale)` : status,
        next: status === "verified" && !stale
          ? "—"
          : nativeConfigCommand(ctx, ns, agent) ?? `${ns.skillPrefix}-config`,
      };
    });
  });
  emitDataTable<any>(rows, [
    { header: "INTEGRATION", value: (row) => row.integration },
    { header: "AGENT", value: (row) => row.agent },
    { header: "SELECTED", value: (row) => row.selected },
    { header: "NATIVE CONFIGURATION", value: (row) => row.native },
    { header: "NEXT ACTION", value: (row) => row.next },
  ], deps.out);
  deps.out("Status is read from non-secret agent-written local state; no native discovery was executed.");
  return 0;
}

/**
 * Detailed, derived 8-dimension status breakdown (D-047). This is a separate
 * command path from runIntegrationStatusCommand's single-fact dashboard row —
 * per D-018, the dashboard/list view keeps one collapsed status fact and never
 * grows a compound cell. Only the capability-level binding model (populated by
 * composeIntegrationConfiguration/composeIntegrationBinding) carries the fields
 * this view derives from; a provider configured only through the basic
 * provider-intent flow (composeProviderIntentSelection) has no capability
 * binding yet, and that gap is reported honestly rather than guessed.
 */
export function runIntegrationDetailStatusCommand(cwd: string, providerId: string | undefined, deps: Pick<Deps, "out">): number {
  const { ctx, project, local } = readState(cwd);
  if (!providerId) {
    deps.out("Detailed status requires a specific integration id:  poimen integration status <integration-id> --detail");
    return 1;
  }
  const capabilities = Object.entries<any>(project.capabilities ?? {})
    .filter(([, policy]) => (policy.providers ?? []).includes(providerId));
  if (!capabilities.length) {
    deps.out(`No capability-level binding configuration exists yet for "${providerId}".`);
    deps.out("This integration may only be configured via the basic catalog provider-intent flow");
    deps.out("(poimen integration add), which does not populate per-dimension binding state.");
    deps.out("Detailed status requires advanced capability/binding configuration.");
    return 0;
  }
  const rows = capabilities.flatMap(([capabilityId, policy]) =>
    (policy.allowed_agents ?? []).map((agentId: string) => {
      const dims = deriveIntegrationStatus(ctx, project, local, capabilityId, agentId);
      return { capability: capabilityId, agent: agentId, ...dims };
    }));
  if (!rows.length) {
    deps.out(`Integration "${providerId}" has no allowed agents configured for any bound capability.`);
    return 0;
  }
  emitDataTable<any>(rows, [
    { header: "CAPABILITY", value: (row) => row.capability },
    { header: "AGENT", value: (row) => row.agent },
    { header: "DESIRED STATE", value: (row) => row.desired_state },
    { header: "BINDING", value: (row) => row.binding_installation },
    { header: "CONNECTIVITY", value: (row) => row.connectivity },
    { header: "AUTHENTICATION", value: (row) => row.authentication },
    { header: "TRUST", value: (row) => row.trust },
    { header: "INVENTORY", value: (row) => row.inventory },
    { header: "CONFORMANCE", value: (row) => row.conformance },
    { header: "RUNTIME", value: (row) => row.runtime },
  ], deps.out);
  deps.out("Each column is one independently derived fact; overall readiness is not stored, only computed.");
  return 0;
}

export type ConfigurationFindingStatus = "valid" | "warning" | "pending" | "unavailable" | "invalid";
export interface ConfigurationFinding { status: ConfigurationFindingStatus; code: string; message: string; }

export function validateConfigurationState(cwd: string): { status: ConfigurationFindingStatus; findings: ConfigurationFinding[] } {
  const root = path.resolve(cwd);
  const findings: ConfigurationFinding[] = [];
  let state: ReturnType<typeof readState>;
  try { state = readState(root); }
  catch (error) { return { status: "invalid", findings: [{ status: "invalid", code: "configuration", message: String(error instanceof Error ? error.message : error) }] }; }
  const { ctx, project, local, ns } = state;
  try { new SchemaValidator(ctx).assertValid("project.schema.json", project, projectPath(ns, "project.yaml")); validateProjectMembership(ctx, project); findings.push({ status: "valid", code: "tracked", message: "Tracked configuration is structurally and semantically valid." }); }
  catch (error) { findings.push({ status: "invalid", code: "tracked", message: String(error instanceof Error ? error.message : error) }); }
  try { new SchemaValidator(ctx).assertValid("local-config.schema.json", local, localPath(ns, "config.yaml")); validateLocalMembership(ctx, local); findings.push({ status: "valid", code: "local", message: "Machine-local configuration is structurally and semantically valid." }); }
  catch (error) { findings.push({ status: "invalid", code: "local", message: String(error instanceof Error ? error.message : error) }); }
  for (const [id, policy] of Object.entries<any>(project.ai_agents ?? {})) {
    if (!policy?.enabled) continue;
    const runtime = local.agents?.[id];
    if (!runtime) findings.push({ status: "invalid", code: `agent:${id}`, message: `Enabled agent "${id}" has no machine-local state.` });
    else if (!runtime.available) findings.push({ status: "unavailable", code: `agent:${id}`, message: `Enabled agent "${id}" is not locally available.` });
    else if (runtime.verification_status !== "passed") findings.push({ status: "pending", code: `agent:${id}`, message: `Enabled agent "${id}" has not been verified.` });
  }
  const identity = readNormalizedOperatingIdentity(project);
  if (identity?.mode === "workspace" && identity.workspaceRole === "root") {
    const registered = new Set((project.workspace?.repos ?? []).map((repo: any) => repo.id));
    for (const repo of project.workspace?.repos ?? []) {
      const configured = local.repo_connections?.[repo.id]?.path;
      if (!configured) findings.push({ status: "pending", code: `repo:${repo.id}`, message: `Registered repository "${repo.id}" has no local binding.` });
      else if (!fs.existsSync(path.resolve(root, configured))) findings.push({ status: "unavailable", code: `repo:${repo.id}`, message: `Local binding for "${repo.id}" is unavailable.` });
    }
    for (const id of Object.keys(local.repo_connections ?? {})) if (!registered.has(id)) findings.push({ status: "warning", code: `repo:${id}`, message: `Local binding "${id}" is orphaned.` });
  }
  for (const [id, connection] of Object.entries<any>(project.integrations?.connections ?? {})) {
    if ((connection.capabilities ?? []).length === 0) {
      findings.push({ status: "pending", code: `integration:${id}:classification`, message: `Integration "${id}" requires human capability classification.` });
    }
    for (const agent of connection.allowed_agents ?? []) {
      const readiness = local.integration_readiness?.[id]?.agents?.[agent];
      if (!readiness) findings.push({ status: "pending", code: `integration:${id}:${agent}`, message: `Integration "${id}" has no native readiness record for "${agent}".` });
      else if (readiness.status === "unavailable" || readiness.status === "unsupported") findings.push({ status: "unavailable", code: `integration:${id}:${agent}`, message: `Integration "${id}" is ${readiness.status} for "${agent}".` });
      else if (readiness.status !== "verified") findings.push({ status: "pending", code: `integration:${id}:${agent}`, message: `Integration "${id}" remains ${readiness.status} for "${agent}".` });
    }
  }
  const rank: Record<ConfigurationFindingStatus, number> = { valid: 0, warning: 1, pending: 2, unavailable: 3, invalid: 4 };
  const status = findings.reduce<ConfigurationFindingStatus>((current, finding) => rank[finding.status] > rank[current] ? finding.status : current, "valid");
  return { status, findings: findings.sort((a, b) => a.code.localeCompare(b.code) || a.status.localeCompare(b.status)) };
}

export function runConfigValidateCommand(cwd: string, json: boolean, deps: Pick<Deps, "out">): number {
  const result = validateConfigurationState(cwd);
  if (json) deps.out(JSON.stringify(result, null, 2));
  else {
    deps.out(`Configuration validation: ${result.status.toUpperCase()}`);
    for (const finding of result.findings) deps.out(`${finding.status.toUpperCase().padEnd(11)} ${finding.message}`);
  }
  return result.status === "invalid" ? 1 : 0;
}

function validateDocuments(ctx: FrameworkContext, ns: any, project: any, local: any): void {
  new SchemaValidator(ctx).assertValid("project.schema.json", project, projectPath(ns, "project.yaml"));
  new SchemaValidator(ctx).assertValid("local-config.schema.json", local, localPath(ns, "config.yaml"));
  validateProjectMembership(ctx, project); validateLocalMembership(ctx, local);
}

async function applyResourceMutation(cwd: string, label: string, nextProject: any, nextLocal: any, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">, enableProfile?: string): Promise<number> {
  const root = path.resolve(cwd); const { ctx, project, local, ns } = readState(root);
  validateDocuments(ctx, ns, nextProject, nextLocal);
  const projectRel = projectPath(ns, "project.yaml"); const localRel = localPath(ns, "config.yaml");
  const projectContent = serializeProjectConfig(nextProject); const localContent = serializeLocalConfig(nextLocal);
  const entries: any[] = [];
  if (serializeProjectConfig(project) !== projectContent) entries.push({ path: projectRel, action: "UPDATE", owner: "core", reason: label, desiredContent: projectContent });
  if (serializeLocalConfig(local) !== localContent) entries.push({ path: localRel, action: "UPDATE", owner: "core", reason: label, desiredContent: localContent });
  if (enableProfile) {
    // Install missing files even when the profile was already enabled. Leave local edits for upgrade.
    entries.push(...planProfileSnapshot(ctx, { root }, ns, enableProfile).filter(entry => entry.action === "CREATE"));
  }
  if (!entries.length) { deps.out(`${label}: already in the requested state.`); return 0; }
  deps.out(`${label}`); for (const entry of entries) deps.out(`  ${entry.path} (${entry.owner})`);
  if (opts.dryRun) { deps.out("Dry run: no files were changed."); return 0; }
  if (!opts.yes && !await deps.confirm("Apply this reviewed configuration change? [y/N]")) { deps.out("Cancelled. No files were changed."); return 1; }
  const written = applyPlanWithValidation({ root }, { entries }, () => {
    const persistedProject = readBoundedYaml(path.join(root, projectRel));
    const persistedLocal = readBoundedYaml(path.join(root, localRel));
    validateDocuments(ctx, ns, persistedProject, persistedLocal);
  });
  deps.out(`Applied ${written} file change${written === 1 ? "" : "s"}; persisted state validated.`); return 0;
}

export function runAgentListCommand(cwd: string, deps: Pick<Deps, "out">, json = false): number {
  if (!json) return runAgentStatusCommand(cwd, undefined, deps);
  const { ctx, project, local } = readState(cwd);
  emitJson(deps.out, { agents: Object.entries<any>(ctx.adapterCatalog).filter(([, spec]) => spec?.release_support === "beta").map(([id, spec]) => ({
    id, product: spec.product ?? id, release_support: spec.release_support,
    enabled: Boolean(project.ai_agents?.[id]?.enabled),
    specification_status: spec.specification_status ?? "unknown",
    materializer_status: spec.materializer_status ?? "unknown",
    available: Boolean(local.agents?.[id]?.available),
    verification_status: local.agents?.[id]?.verification_status ?? "pending",
  })) });
  return 0;
}
export function runAgentStatusCommand(cwd: string, agentId: string | undefined, deps: Pick<Deps, "out">): number {
  const { ctx, project, local } = readState(cwd); const publicIds = Object.keys(ctx.adapterCatalog).filter((id) => ctx.adapterCatalog[id]?.release_support === "beta"); const ids = agentId ? [agentId] : publicIds;
  if (agentId && !publicIds.includes(agentId)) throw new CliError(`AI coding agent "${agentId}" is not supported by this public beta.`);
  emitDataTable(ids.map((id) => { const spec: any = ctx.adapterCatalog[id]; const runtime = local.agents?.[id]; return { id, product: spec.product ?? id, release: spec.release_support ?? "undeclared", enabled: project.ai_agents?.[id]?.enabled ? "Yes" : "No", specification: spec.specification_status ?? "unknown", materialization: spec.materializer_status ?? "unknown", availability: runtime?.available ? "Available" : "Unavailable", verification: runtime?.verification_status ?? "pending" }; }), [
    { header: "AGENT", value: (r) => `${r.product} (${r.id})` }, { header: "RELEASE", value: (r) => r.release }, { header: "ENABLED", value: (r) => r.enabled }, { header: "SPEC", value: (r) => r.specification }, { header: "MATERIALIZATION", value: (r) => r.materialization }, { header: "RUNTIME", value: (r) => r.availability }, { header: "VERIFICATION", value: (r) => r.verification },
  ], deps.out); return 0;
}
export async function runAgentVerifyCommand(cwd: string, agentId: string | undefined, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm" | "now" | "probeVersion">): Promise<number> {
  const root = path.resolve(cwd); const { ctx, project, local, ns } = readState(root); const ids = agentId ? [agentId] : Object.entries<any>(project.ai_agents ?? {}).filter(([,v]) => v.enabled).map(([id]) => id);
  if (ids.some((id) => ctx.adapterCatalog[id]?.release_support !== "beta")) throw new CliError("Agent verification is available only for agents supported by this public beta.");
  if (!ids.length) { deps.out("No enabled coding agents."); return 0; }
  const candidate = structuredClone(local);
  for (const id of ids) { if (!project.ai_agents?.[id]?.enabled) throw new CliError(`AI coding agent "${id}" is not enabled.`); const detection = detectAdapterRuntime(loadAdapterDescriptor(ctx, id), deps as Deps); candidate.agents[id] = { ...(candidate.agents?.[id] ?? {}), installed: detection.installed, available: detection.available, verification_status: detection.verificationStatus, verified_at: detection.verificationStatus === "passed" ? deps.now() : null, ...(detection.version ? { version: detection.version } : {}), model_mapping: candidate.agents?.[id]?.model_mapping ?? {} }; }
  validateDocuments(ctx, ns, project, candidate); const rel = localPath(ns, "config.yaml"); const desiredContent = serializeLocalConfig(candidate); const current = readBoundedText(path.join(root, rel), MAX_REPOSITORY_TEXT_BYTES, "resource-commands.ts input");
  if (current !== desiredContent) {
    deps.out(`Agent verification will update ${rel} with non-secret runtime evidence.`);
    if (opts.dryRun) { deps.out("Dry run: no files were changed."); return 0; }
    if (!opts.yes && !await deps.confirm("Persist this reviewed agent verification result? [y/N]")) { deps.out("Cancelled. No files were changed."); return 1; }
    applyPlanWithValidation({ root }, { entries: [{ path: rel, action: "UPDATE", owner: "core", reason: "agent runtime verification", desiredContent }] }, () => validateDocuments(ctx, ns, project, readBoundedYaml(path.join(root, rel))));
  }
  return runAgentStatusCommand(root, agentId, deps);
}
export async function runAgentRemoveCommand(cwd: string, agentId: string, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">): Promise<number> {
  const { project, local } = readState(cwd); if (!project.ai_agents?.[agentId]) throw new CliError(`AI coding agent "${agentId}" is not enabled.`);
  for (const [id, value] of Object.entries<any>(project.integrations?.connections ?? {})) if ((value.allowed_agents ?? []).includes(agentId)) throw new CliError(`Agent "${agentId}" is referenced by integration "${id}". Remove or reconfigure that intent first.`);
  const nextProject = structuredClone(project); const nextLocal = structuredClone(local); delete nextProject.ai_agents[agentId]; delete nextLocal.agents?.[agentId];
  deps.out("Agent-native integration configuration, credentials, and user-owned settings will not be removed. Adapter-owned files require a separate ownership review.");
  return applyResourceMutation(cwd, `Remove Poimen coding-agent selection: ${agentId}`, nextProject, nextLocal, opts, deps);
}

export async function runRepoStateCommand(cwd: string, repoId: string, enabled: boolean, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">): Promise<number> { const { project, local } = readState(cwd); const next = structuredClone(project); const repo = next.workspace?.repos?.find((r: any) => r.id === repoId); if (!repo) throw new CliError(`Repo "${repoId}" is not registered.`); if (enabled) { const binding = local.repo_connections?.[repoId]?.path; if (!binding || !fs.existsSync(path.resolve(cwd, binding))) throw new CliError(`Repo "${repoId}" cannot be enabled until its local binding is available.`); } repo.enabled = enabled; return applyResourceMutation(cwd, `${enabled ? "Enable" : "Disable"} registered workspace repository: ${repoId}`, next, local, opts, deps); }
export async function runRepoRemoveCommand(cwd: string, repoId: string, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">): Promise<number> { const { project, local } = readState(cwd); const repo = project.workspace?.repos?.find((r: any) => r.id === repoId); if (!repo) throw new CliError(`Repo "${repoId}" is not registered.`); const nextProject = structuredClone(project); const nextLocal = structuredClone(local); nextProject.workspace.repos = nextProject.workspace.repos.filter((r: any) => r.id !== repoId); delete nextLocal.repo_connections?.[repoId]; deps.out(`Repository: ${repo.display_name ?? repoId} (${repoId})`); deps.out("Removes only Poimen's tracked registration and machine-local binding. The source repository, Git history, branches, files, and knowledge are never changed."); return applyResourceMutation(cwd, `Remove registered workspace repository: ${repoId}`, nextProject, nextLocal, opts, deps); }
export async function runRepoEditCommand(cwd: string, repoId: string, values: { displayName?: string; repoType?: string; baseBranch?: string; placement?: string; path?: string; dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">): Promise<number> { const { project, local } = readState(cwd); const nextProject = structuredClone(project); const nextLocal = structuredClone(local); const repo = nextProject.workspace?.repos?.find((r: any) => r.id === repoId); if (!repo) throw new CliError(`Repo "${repoId}" is not registered.`); if (values.displayName !== undefined) repo.display_name = values.displayName.trim(); if (values.repoType !== undefined) { repo.classification ??= { source: "human", status: "confirmed" }; if (typeof repo.classification === "string") repo.classification = { repo_type: values.repoType, source: "human", status: "confirmed" }; else repo.classification.repo_type = values.repoType; } if (values.baseBranch !== undefined) { if (!isPlausibleBranchName(values.baseBranch)) throw new CliError(`Invalid base branch "${values.baseBranch}".`); repo.base_branch = values.baseBranch; } if (values.placement !== undefined) { if (!["target-repo", "reference-only"].includes(values.placement)) throw new CliError(`Invalid knowledge placement "${values.placement}".`); repo.knowledge ??= { initialization_status: "registered" }; repo.knowledge.placement_policy = values.placement; } if (values.path !== undefined) { const resolved = path.resolve(cwd, values.path); if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) throw new CliError(`Local binding path is unavailable: ${values.path}`); nextLocal.repo_connections ??= {}; nextLocal.repo_connections[repoId] = { path: resolved }; } return applyResourceMutation(cwd, `Update registered workspace repository: ${repoId}`, nextProject, nextLocal, values, deps); }

export async function runIntegrationStateCommand(cwd: string, id: string, enabled: boolean, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">): Promise<number> { const { project, local } = readState(cwd); if (!project.integrations?.connections?.[id]) throw new CliError(`Integration "${id}" is not selected.`); const next = structuredClone(project); next.integrations.connections[id].enabled = enabled; next.integrations.connections[id].activation = enabled ? "on-demand" : "disabled"; return applyResourceMutation(cwd, `${enabled ? "Enable" : "Disable"} Poimen integration intent: ${id}`, next, local, opts, deps); }
export async function runIntegrationAddCommand(
  cwd: string,
  providerId: string,
  opts: { connectionId?: string; displayName?: string; dryRun: boolean; yes: boolean },
  deps: Pick<Deps, "out" | "confirm">,
): Promise<number> {
  const { ctx, project, local } = readState(cwd);
  const provider: any = ctx.integrationProviders[providerId];
  if (!provider) throw new CliError(`Unknown integration "${providerId}".`);
  const existingForProvider = Object.entries<any>(project.integrations?.connections ?? {}).filter(([, value]) => value.provider === providerId);
  const connectionId = opts.connectionId ?? (existingForProvider.length === 0 ? providerId : "");
  if (!connectionId) throw new CliError(`Provider "${providerId}" already has a connection. Supply a distinct --connection-id.`);
  assertConnectionId(connectionId);
  if (project.integrations?.connections?.[connectionId]) throw new CliError(`Connection id "${connectionId}" already exists; choose a distinct id.`);
  const agents = Object.entries<any>(project.ai_agents ?? {}).filter(([agentId, value]) => value.enabled && ctx.adapterCatalog[agentId]?.release_support === "beta").map(([agentId]) => agentId);
  if (!agents.length) throw new CliError("At least one beta-supported coding agent must be enabled before adding integration intent.");
  const nextProject = structuredClone(project); const nextLocal = structuredClone(local);
  nextProject.integrations ??= { connections: {}, capability_preferences: {} };
  nextProject.integrations.connections ??= {}; nextProject.integrations.capability_preferences ??= {};
  nextProject.integrations.connections[connectionId] = {
    provider: providerId, display_name: opts.displayName?.trim() || provider.display_name || connectionId,
    enabled: true, capabilities: [...(provider.capabilities ?? [])], activation: "on-demand", allowed_agents: agents,
    classification: "optional", classification_source: provider.custom ? "none" : "poimen-catalog",
    configuration_owner: "agent-native", permissions: provider.default_permissions, fallback: provider.default_fallback ?? null,
  };
  nextLocal.integration_readiness ??= {}; nextLocal.integration_readiness[connectionId] = { agents: {} };
  for (const agentId of agents) nextLocal.integration_readiness[connectionId].agents[agentId] = { status: "pending", verified_at: null, evidence: null };
  return applyResourceMutation(cwd, `Add Poimen connection intent: ${connectionId} (${providerId}; agent-native readiness remains pending)`, nextProject, nextLocal, opts, deps);
}
export async function runIntegrationRemoveCommand(cwd: string, id: string, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">): Promise<number> {
  const { project, local } = readState(cwd);
  if (!project.integrations?.connections?.[id]) throw new CliError(`Integration "${id}" is not selected.`);
  const nextProject = structuredClone(project); const nextLocal = structuredClone(local);
  delete nextProject.integrations.connections[id]; delete nextLocal.integration_readiness?.[id];
  for (const [capability, preference] of Object.entries<any>(nextProject.integrations.capability_preferences ?? {})) {
    if (preference.default_connection === id) delete preference.default_connection;
    for (const [agent, selected] of Object.entries<any>(preference.agents ?? {})) if (selected.connection === id) delete preference.agents[agent];
    if (preference.agents && Object.keys(preference.agents).length === 0) delete preference.agents;
    if (Object.keys(preference).length === 0) delete nextProject.integrations.capability_preferences[capability];
  }
  deps.out("This removes only Poimen intent and readiness. Agent-native configuration and provider authentication are unchanged.");
  return applyResourceMutation(cwd, `Remove Poimen integration intent: ${id}`, nextProject, nextLocal, opts, deps);
}

export function runModelListCommand(cwd: string, deps: Pick<Deps, "out">, json = false): number {
  const { ctx, project, local } = readState(cwd);
  const effective = effectiveModelConfig(local, readGlobalModels());
  if (json) emitJson(deps.out, { mappings: modelDocument(ctx, project, effective) });
  else renderModelsTable(ctx, project, effective, deps.out);
  return 0;
}
export async function runModelSetCommand(cwd: string, agent: string, capability: string, model: string, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">): Promise<number> { const { ctx, project, local } = readState(cwd); if (ctx.adapterCatalog[agent]?.release_support !== "beta") throw new CliError(`AI coding agent "${agent}" is not supported by this public beta.`); if (!project.ai_agents?.[agent]?.enabled) throw new CliError(`AI coding agent "${agent}" is not enabled.`); if (!(capabilityProfiles as readonly string[]).includes(capability)) throw new CliError(`Unknown capability "${capability}".`); if (!model.trim()) throw new CliError("Model identifier is required."); assertModelIdentifier(model); const next = structuredClone(local); setLocalModelMapping(next, { agent, capability: capability as CapabilityProfile, model, verified: false }, ""); const warning = modelMappingWarning(agent, model); if (warning) deps.out(warning); return applyResourceMutation(cwd, `Set machine-local model mapping: ${agent}/${capability} -> ${model.trim()} (availability not inferred)`, project, next, opts, deps); }
/**
 * Non-interactive machine-global model default (D-091): stored in POIMEN_HOME, never enables an agent,
 * always recorded as pending evidence. Project mappings still take precedence.
 */
export async function runModelSetGlobalCommand(agent: string, capability: string, model: string, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const ctx = loadFramework();
  if (ctx.adapterCatalog[agent]?.release_support !== "beta") throw new CliError(`AI coding agent "${agent}" is not supported by this public beta.`);
  if (!(capabilityProfiles as readonly string[]).includes(capability)) throw new CliError(`Unknown capability "${capability}".`);
  if (!model.trim()) throw new CliError("Model identifier is required.");
  assertModelIdentifier(model);
  deps.out(`Set machine-global model default: ${agent}/${capability} -> ${model.trim()} (availability not inferred; project mappings override)`);
  const warning = modelMappingWarning(agent, model);
  if (warning) deps.out(warning);
  if (opts.dryRun) { deps.out("Dry run: no files were changed."); return 0; }
  if (!opts.yes && !await deps.confirm("Save this global model default?")) { deps.out("Cancelled. No files were changed."); return 1; }
  const doc = readGlobalModels(env);
  const entry = doc.agents[agent] ?? { model_mapping: {}, model_mapping_verification: {} };
  entry.model_mapping[capability] = model.trim();
  entry.model_mapping_verification[capability] = { status: "pending", verified_at: null };
  doc.agents[agent] = entry;
  writeGlobalModels(doc, env);
  deps.out("Applied 1 global model default; availability remains unverified.");
  return 0;
}
export async function runModelRemoveCommand(cwd: string, agent: string, capability: string | undefined, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">): Promise<number> { const { ctx, project, local } = readState(cwd); if (ctx.adapterCatalog[agent]?.release_support !== "beta") throw new CliError(`AI coding agent "${agent}" is not supported by this public beta.`); if (!project.ai_agents?.[agent]?.enabled) throw new CliError(`AI coding agent "${agent}" is not enabled.`); const next = structuredClone(local); if (capability) { if (!(capabilityProfiles as readonly string[]).includes(capability)) throw new CliError(`Unknown capability "${capability}".`); removeLocalModelMapping(next, agent, capability); } else { removeLocalModelMapping(next, agent); } const code = await applyResourceMutation(cwd, `Remove machine-local model mapping: ${agent}/${capability ?? "all"}`, project, next, opts, deps); if (code === 0 && !opts.dryRun) deps.out("Resulting state: zero mappings use native inheritance; remaining partial mappings block missing required capabilities."); return code; }

export function runProfileListCommand(cwd: string, deps: Pick<Deps, "out">): number { const { ctx, project } = readState(cwd); const enabled = new Set(project.profiles?.enabled ?? []); emitDataTable(Object.entries<any>(ctx.profileCatalog).map(([id, profile]) => ({ id, source: profile.custom ? "custom" : "built-in", enabled: enabled.has(id) ? "Yes" : "No", status: profile.status ?? "unknown" })), [{ header: "PROFILE", value: r => r.id }, { header: "SOURCE", value: r => r.source }, { header: "ENABLED", value: r => r.enabled }, { header: "CATALOG STATUS", value: r => r.status }], deps.out); deps.out("Profile guidance is advisory; catalog presence does not imply mechanical enforcement."); return 0; }
export function runProfileRecommendCommand(cwd: string, deps: Pick<Deps, "out">): number { const root = path.resolve(cwd); const { ctx } = readState(root); let packageJson: any; try { packageJson = JSON.parse(readTextIfExists(path.join(root, "package.json")) ?? "null"); } catch { packageJson = undefined; } const depsMap = { ...(packageJson?.dependencies ?? {}), ...(packageJson?.devDependencies ?? {}) }; const recs = recommendProfiles(ctx, { facts: [], packageJson, hasTsconfig: fs.existsSync(path.join(root, "tsconfig.json")), hasCdkJson: fs.existsSync(path.join(root, "cdk.json")), hasAwsCdkDependency: Object.keys(depsMap).some(id => id === "aws-cdk-lib" || id.startsWith("@aws-cdk/")), sourceDirs: [], testSignals: [], infraSignals: [], docsSignals: [], ciSignals: [], hasGit: fs.existsSync(path.join(root, ".git")), entryPoints: [] }); if (!recs.length) deps.out("No technology profile recommendation is supported by the inspected root metadata."); else for (const rec of recs) deps.out(`${rec.profileId}: ${rec.matchedHints.join("; ")}`); deps.out("Recommendations are read-only and never enable a profile."); return 0; }
export async function runProfileStateCommand(cwd: string, id: string, enabled: boolean, opts: { dryRun: boolean; yes: boolean }, deps: Pick<Deps, "out" | "confirm">): Promise<number> { const { ctx, project, local } = readState(cwd); if (!ctx.profileCatalog[id]) throw new CliError(`Unknown technology profile "${id}".`); const next = structuredClone(project); const values = new Set<string>(next.profiles?.enabled ?? []); enabled ? values.add(id) : values.delete(id); next.profiles = { enabled: [...values].sort() }; return applyResourceMutation(cwd, `${enabled ? "Enable" : "Disable"} technology profile: ${id}`, next, local, opts, deps, enabled ? id : undefined); }
