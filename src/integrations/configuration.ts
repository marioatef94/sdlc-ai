import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { AgentMcpDiscoveryReport, FrameworkContext, LogicalMcpConnection, Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { CliError } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath } from "../framework/paths.js";
import { serializeProjectConfig } from "../config/project-config.js";
import { serializeLocalConfig } from "../config/local-config.js";
import { readTextIfExists } from "../utils/filesystem.js";

export type ActivationPolicy = "on-demand" | "manual-only" | "disabled";
export type ProjectRequirement = "required" | "optional";
export type VerificationStatus = "pending" | "configured" | "verified" | "passed" | "failed" | "unavailable" | "unsupported" | "manual-review-required";

export interface IntegrationBindingInput {
  agent: string;
  provider: string;
  transport: string;
  connectionReference?: string | null;
}

export interface IntegrationConfigurationInput {
  capability: string;
  provider: string;
  providers?: string[];
  agents: string[];
  enabled: boolean;
  activation: ActivationPolicy;
  classification: ProjectRequirement;
  permissions: Record<string, "allowed" | "approval-required" | "prohibited">;
  bindings?: IntegrationBindingInput[];
  connectionReference?: string | null;
  fallback?: string | { type: string; description: string } | null;
  /** Legacy injected-prompt fields are accepted but never treated as evidence. */
  connected?: boolean;
  authenticated?: boolean;
  available?: boolean;
  verified?: boolean;
}

export interface IntegrationComposition {
  plan: Plan;
  project: any;
  local: any;
  configured: IntegrationConfigurationInput[];
  pending_manual_classification?: string[];
}

export interface IntegrationPolicyEditInput {
  capability: string;
  enabled: boolean;
  activation: ActivationPolicy;
  classification: ProjectRequirement;
  agents: string[];
  permissions: Record<string, "allowed" | "approval-required" | "prohibited">;
  fallback: string | { type: string; description: string } | null;
}

const PERMISSION_RANK = { allowed: 0, "approval-required": 1, prohibited: 2 } as const;

export interface LegacyIntegrationMigrationPreview {
  required: boolean;
  connections: LogicalMcpConnection[];
  pending_manual_classification: string[];
}

export interface ProviderIntentInput {
  provider: string;
  connectionId: string;
  displayName: string;
}

export function composeProviderIntentSelection(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  providerInputs: readonly (string | ProviderIntentInput)[],
  agents: readonly string[],
): IntegrationComposition {
  const project = structuredClone(effectiveDocument(target, plan, projectPath(ns, "project.yaml")));
  const local = structuredClone(effectiveDocument(target, plan, localPath(ns, "config.yaml")));
  const enabledAgents = new Set(Object.entries<any>(project.ai_agents ?? {})
    .filter(([, state]) => state?.enabled).map(([id]) => id));
  const allowedAgents = [...new Set(agents)];
  if (!allowedAgents.length || allowedAgents.some((agent) => !enabledAgents.has(agent))) {
    throw new CliError("Integration intent must reference one or more enabled AI coding agents.");
  }
  project.integrations ??= { connections: {}, capability_preferences: {} };
  project.integrations.connections ??= {};
  project.integrations.capability_preferences ??= {};
  local.integration_readiness ??= {};

  const normalized = providerInputs.map((value) => typeof value === "string"
    ? { provider: value, connectionId: value, displayName: ctx.integrationProviders[value]?.display_name ?? value }
    : value);
  const seenIds = new Set<string>();
  for (const input of normalized) {
    const providerId = input.provider;
    const connectionId = input.connectionId;
    assertConnectionId(connectionId);
    if (seenIds.has(connectionId)) throw new CliError(`Connection id "${connectionId}" was selected more than once.`);
    seenIds.add(connectionId);
    const provider = ctx.integrationProviders[providerId];
    if (!provider) throw new CliError(`Unknown integration provider "${providerId}".`);
    const existing = project.integrations.connections[connectionId];
    if (existing && existing.provider !== providerId) throw new CliError(`Connection id "${connectionId}" already belongs to provider "${existing.provider}".`);
    project.integrations.connections[connectionId] = {
      provider: providerId,
      display_name: input.displayName.trim() || provider.display_name,
      enabled: existing?.enabled ?? true,
      capabilities: [...new Set([...(existing?.capabilities ?? []), ...provider.capabilities])],
      activation: existing?.activation ?? "on-demand",
      allowed_agents: existing?.allowed_agents?.length ? existing.allowed_agents : allowedAgents,
      classification: existing?.classification ?? "optional",
      classification_source: existing?.classification_source ?? (provider.custom ? "none" : "poimen-catalog"),
      configuration_owner: "agent-native",
      permissions: preserveStricterPermissions(existing?.permissions, provider.default_permissions ?? {
        "read-external": "approval-required",
        "write-external": "prohibited",
      }),
      fallback: existing?.fallback ?? provider.default_fallback ?? null,
    };
    local.integration_readiness[connectionId] ??= { agents: {} };
    local.integration_readiness[connectionId].agents ??= {};
    for (const agent of project.integrations.connections[connectionId].allowed_agents) {
      local.integration_readiness[connectionId].agents[agent] ??= {
        status: "pending", verified_at: null, evidence: null,
      };
    }
  }
  return compositionFromDocuments(target, ns, plan, project, local, "record provider integration intent and pending readiness");
}

export function composeProviderIntentAction(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  providerId: string,
  action: "disable" | "remove",
): IntegrationComposition {
  const project = structuredClone(effectiveDocument(target, plan, projectPath(ns, "project.yaml")));
  const local = structuredClone(effectiveDocument(target, plan, localPath(ns, "config.yaml")));
  const connection = project.integrations?.connections?.[providerId];
  if (!connection) throw new CliError(`Integration "${providerId}" is not selected for this project.`);
  if (action === "disable") {
    connection.enabled = false;
    connection.activation = "disabled";
  } else {
    delete project.integrations.connections[providerId];
    if (local.integration_readiness) delete local.integration_readiness[providerId];
    pruneConnectionPreferences(project.integrations.capability_preferences ?? {}, providerId);
  }
  return compositionFromDocuments(target, ns, plan, project, local, `${action} Poimen provider intent only`);
}

/**
 * Explicitly translates legacy discovery observations into conservative,
 * non-secret readiness. The legacy block remains intact as migration evidence;
 * only a later, separately approved cleanup may remove it.
 */
export function composeLegacyMcpReadinessMigration(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
): IntegrationComposition {
  const project = structuredClone(effectiveDocument(target, plan, projectPath(ns, "project.yaml")));
  const local = structuredClone(effectiveDocument(target, plan, localPath(ns, "config.yaml")));
  const legacyAgents = local.mcp_discovery?.agents ?? {};
  if (!Object.keys(legacyAgents).length) {
    throw new CliError("No legacy MCP discovery state is available to migrate.");
  }
  local.integration_readiness ??= {};
  let matched = 0;
  for (const [providerId, intent] of Object.entries<any>(project.integrations?.connections ?? {})) {
    local.integration_readiness[providerId] ??= { agents: {} };
    for (const agentId of intent.allowed_agents ?? []) {
      const records = Object.values<any>(legacyAgents[agentId] ?? {});
      const record = records.find((candidate) =>
        candidate.logical_connection_id === providerId ||
        candidate.native_id === providerId ||
        String(candidate.display_name ?? "").toLocaleLowerCase("en-US").includes(providerId));
      if (!record) continue;
      matched += 1;
      const status = record.status === "unsupported-by-agent"
        ? "unsupported"
        : record.status === "unavailable" || record.status === "discovery-failed"
          ? "unavailable"
          : record.status === "available" || record.status === "pending-authentication"
            ? "configured"
            : "pending";
      local.integration_readiness[providerId].agents[agentId] = {
        status,
        verified_at: null,
        evidence: `Migrated from legacy status "${record.status}"; agent-native re-check required.`,
      };
    }
  }
  if (!matched) {
    throw new CliError("Legacy MCP discovery state does not match any selected provider intent.");
  }
  return compositionFromDocuments(
    target, ns, plan, project, local,
    "migrate legacy MCP discovery to conservative readiness while preserving source evidence",
  );
}

export function composeDiscoveredMcpSelection(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  discovered: readonly LogicalMcpConnection[],
  selectedConnectionIds: readonly string[],
  reports: readonly AgentMcpDiscoveryReport[] = [],
): IntegrationComposition {
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const nextProject = structuredClone(effectiveDocument(target, plan, projectRel));
  const nextLocal = structuredClone(effectiveDocument(target, plan, localRel));
  const selected = new Set(selectedConnectionIds);
  const availableIds = new Set(discovered.map((entry) => entry.connection_id));
  for (const id of selected) {
    if (!availableIds.has(id)) throw new CliError(`Discovered MCP connection "${id}" is unavailable for selection.`);
  }

  nextProject.integrations ??= { connections: {}, capability_preferences: {} };
  nextProject.integrations.connections ??= {};
  nextProject.integrations.capability_preferences ??= {};
  const pendingManualClassification: string[] = [];
  for (const connection of discovered) {
    if (!selected.has(connection.connection_id)) continue;
    const existing = nextProject.integrations.connections[connection.connection_id];
    const capabilities = connection.capabilities ?? (connection.classification !== "unclassified" ? [connection.classification] : []);
    if (!connection.provider || capabilities.length === 0 || connection.classification_source === "none") {
      pendingManualClassification.push(connection.connection_id);
      continue;
    }
    nextProject.integrations.connections[connection.connection_id] = {
      provider: existing?.provider ?? connection.provider,
      display_name: connection.display_name,
      enabled: existing?.enabled ?? true,
      capabilities: [...new Set([...(existing?.capabilities ?? []), ...capabilities])],
      activation: stricterActivation(existing?.activation, connection.activation),
      allowed_agents: connection.agents,
      classification: existing?.classification ?? connection.classification,
      classification_source: existing?.classification_source ?? connection.classification_source,
      permissions: preserveStricterPermissions(existing?.permissions, connection.permissions),
    };
  }

  nextLocal.integration_readiness ??= {};
  for (const connection of discovered) {
    if (!selected.has(connection.connection_id)) continue;
    if (pendingManualClassification.includes(connection.connection_id)) continue;
    nextLocal.integration_readiness[connection.connection_id] ??= { agents: {} };
    for (const agent of connection.agents) {
      const native = connection.native_connections.find((entry) => entry.agent_id === agent);
      const report = reports.find((entry) => entry.agent_id === agent);
      const configured = native?.status === "available" || native?.status === "pending-authentication";
      nextLocal.integration_readiness[connection.connection_id].agents[agent] = {
        status: configured ? "configured" : native?.status === "unsupported-by-agent" || report?.status === "unsupported-by-agent" ? "unsupported" : native?.status === "unavailable" || report?.status === "discovery-failed" ? "unavailable" : "pending",
        verified_at: null,
        evidence: native?.evidence ?? report?.evidence ?? null,
      };
    }
  }
  return {
    ...compositionFromDocuments(target, ns, plan, nextProject, nextLocal, "classify discovered legacy connections into canonical project intent and conservative readiness"),
    pending_manual_classification: pendingManualClassification,
  };
}

/** @deprecated Legacy MCP-shaped duplicate retained only for compatibility tests/readers. */
export function composeMcpProjectAction(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  connectionId: string,
  action: "disable" | "remove",
): IntegrationComposition {
  const project = structuredClone(effectiveDocument(target, plan, projectPath(ns, "project.yaml")));
  const local = structuredClone(effectiveDocument(target, plan, localPath(ns, "config.yaml")));
  const connection = project.integrations?.connections?.[connectionId];
  if (!connection) throw new CliError(`MCP connection "${connectionId}" is not selected for this project.`);
  if (action === "disable") {
    connection.enabled = false;
    connection.activation = "disabled";
  } else {
    delete project.integrations.connections[connectionId];
    for (const records of Object.values<any>(local.mcp_discovery?.agents ?? {})) {
      for (const record of Object.values<any>(records)) {
        if (record.logical_connection_id === connectionId) delete record.logical_connection_id;
      }
    }
  }
  return compositionFromDocuments(target, ns, plan, project, local, `${action} Poimen project use only`);
}

/** @deprecated Legacy MCP-shaped duplicate retained only for compatibility tests/readers. */
export function composeMcpPolicyEdit(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  connectionId: string,
  edit: {
    enabled: boolean;
    activation: ActivationPolicy;
    allowed_agents: string[];
    permissions: Record<string, "allowed" | "approval-required" | "prohibited">;
  },
): IntegrationComposition {
  const project = structuredClone(effectiveDocument(target, plan, projectPath(ns, "project.yaml")));
  const local = structuredClone(effectiveDocument(target, plan, localPath(ns, "config.yaml")));
  const connection = project.integrations?.connections?.[connectionId];
  if (!connection) throw new CliError(`MCP connection "${connectionId}" is not selected for this project.`);
  connection.enabled = edit.enabled;
  connection.activation = edit.enabled ? edit.activation : "disabled";
  connection.allowed_agents = [...new Set(edit.allowed_agents)];
  connection.permissions = preserveStricterPermissions(connection.permissions, edit.permissions);
  return compositionFromDocuments(target, ns, plan, project, local, "edit Poimen MCP project policy");
}

export function previewLegacyIntegrationMigration(
  ctx: FrameworkContext,
  project: any,
  local: any,
): LegacyIntegrationMigrationPreview {
  const connections: LogicalMcpConnection[] = [];
  const pending: string[] = [];
  for (const [capabilityId, policy] of Object.entries<any>(project?.capabilities ?? {})) {
    const bindings = Object.entries<any>(local?.integrations?.[capabilityId]?.bindings ?? {});
    if (bindings.length === 0) {
      pending.push(capabilityId);
      connections.push({
        connection_id: capabilityId,
        provider: undefined,
        display_name: capabilityId,
        capabilities: [capabilityId],
        agents: [...new Set<string>((policy.allowed_agents ?? policy.agents ?? []) as string[])],
        native_connections: [],
        classification: "unclassified",
        classification_source: "none",
        activation: "manual-only",
        permissions: preserveStricterPermissions(
          policy.permissions,
          { "read-external": "approval-required", "write-external": "prohibited" },
        ),
      });
    }
    for (const [agentId, binding] of bindings) {
      const nativeId = String(binding.connection_reference ?? binding.provider ?? capabilityId);
      const catalog = ctx.integrationCatalog[capabilityId];
      const known = !!catalog?.providers.some((provider: any) => provider.id === binding.provider);
      if (!known) pending.push(`${capabilityId}/${agentId}`);
      connections.push({
        connection_id: nativeId.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
        provider: known ? binding.provider : undefined,
        display_name: String(binding.connection_reference ?? binding.provider ?? capabilityId),
        capabilities: [capabilityId],
        agents: [agentId],
        native_connections: [],
        classification: known ? capabilityId : "unclassified",
        classification_source: known ? "poimen-catalog" : "none",
        activation: policy.activation === "manual-only" ? "manual-only" : known ? "on-demand" : "manual-only",
        permissions: preserveStricterPermissions(policy.permissions, known
          ? catalog!.default_permissions
          : { "read-external": "approval-required", "write-external": "prohibited" }),
      });
    }
  }
  return { required: connections.length > 0 || pending.length > 0, connections, pending_manual_classification: [...new Set(pending)] };
}

export function composeLegacyIntegrationMigration(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  connections: readonly LogicalMcpConnection[],
): IntegrationComposition {
  const selected = [...new Set(connections.map((entry) => entry.connection_id))];
  const staged = composeDiscoveredMcpSelection(target, ns, plan, connections, selected);
  const project = structuredClone(effectiveDocument(target, staged.plan, projectPath(ns, "project.yaml")));
  const local = structuredClone(effectiveDocument(target, staged.plan, localPath(ns, "config.yaml")));
  // Legacy source records remain intact as migration evidence. New writes target only
  // integrations.connections/capability_preferences and integration_readiness; removal
  // requires a separate, explicitly approved cleanup after validation.
  return {
    ...compositionFromDocuments(
    target,
    ns,
    staged.plan,
    project,
    local,
    "apply confirmed legacy integration migration",
    ),
    pending_manual_classification: staged.pending_manual_classification ?? [],
  };
}

function stricterActivation(existing: string | undefined, proposed: "on-demand" | "manual-only"): "on-demand" | "manual-only" | "disabled" {
  if (existing === "disabled") return "disabled";
  if (existing === "manual-only" || proposed === "manual-only") return "manual-only";
  return "on-demand";
}

export function assertConnectionId(id: string): void {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new CliError(`Invalid connection id "${id}". Use lowercase letters, digits, and hyphens; start with a letter.`);
}

function pruneConnectionPreferences(preferences: Record<string, any>, connectionId: string): void {
  for (const [capability, preference] of Object.entries<any>(preferences)) {
    if (preference.default_connection === connectionId) delete preference.default_connection;
    for (const [agent, selected] of Object.entries<any>(preference.agents ?? {})) {
      if (selected?.connection === connectionId) delete preference.agents[agent];
    }
    if (preference.agents && Object.keys(preference.agents).length === 0) delete preference.agents;
    if (Object.keys(preference).length === 0) delete preferences[capability];
  }
}

function preserveStricterPermissions(
  existing: Record<string, keyof typeof PERMISSION_RANK> | undefined,
  proposed: Record<string, keyof typeof PERMISSION_RANK>,
): Record<string, keyof typeof PERMISSION_RANK> {
  const result = { ...proposed };
  for (const [operation, value] of Object.entries(existing ?? {})) {
    const baseline = result[operation];
    if (!baseline || PERMISSION_RANK[value] >= PERMISSION_RANK[baseline]) result[operation] = value;
  }
  return result;
}

export function compatibleTransports(provider: any, agent: string): string[] {
  const declared = provider?.supported_bindings?.[agent];
  if (!Array.isArray(declared)) return [];
  return declared.filter((transport: string) => provider.supported_transports?.includes(transport));
}

export function assertPermissionNonWeakening(capability: string, trusted: any, proposed: any): void {
  const defaults = trusted?.default_permissions ?? {};
  const required = Object.keys(defaults);
  for (const operation of Object.keys(proposed ?? {})) {
    if (!(operation in defaults)) {
      throw new CliError(`Unknown permission operation "${operation}" for "${capability}".`);
    }
  }
  for (const operation of required) {
    if (!(operation in (proposed ?? {}))) {
      throw new CliError(`Required permission "${operation}" is missing for "${capability}".`);
    }
    const baseline = defaults[operation] as keyof typeof PERMISSION_RANK;
    const value = proposed[operation] as keyof typeof PERMISSION_RANK;
    if (!(value in PERMISSION_RANK)) {
      throw new CliError(`Invalid permission "${value}" for "${operation}".`);
    }
    if (PERMISSION_RANK[value] < PERMISSION_RANK[baseline]) {
      throw new CliError(
        `Permission "${operation}" cannot be weakened from "${baseline}" to "${value}".`,
      );
    }
  }
}

export function composeIntegrationPolicyAction(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  capability: string,
  action: "disable" | "remove",
): IntegrationComposition {
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const nextProject = structuredClone(effectiveDocument(target, plan, projectRel));
  const nextLocal = structuredClone(effectiveDocument(target, plan, localRel));
  if (!nextProject.capabilities?.[capability]) {
    throw new CliError(`Integration "${capability}" is not configured.`);
  }
  if (action === "disable") {
    nextProject.capabilities[capability].enabled = false;
    nextProject.capabilities[capability].activation = "disabled";
  } else {
    delete nextProject.capabilities[capability];
    if (nextLocal.integrations) delete nextLocal.integrations[capability];
  }
  return {
    plan: {
      entries: plan.entries.map((entry) => entry.path === projectRel
        ? updatedEntry(target, entry, serializeProjectConfig(nextProject), `${action} Poimen integration policy`)
        : entry.path === localRel
          ? updatedEntry(target, entry, serializeLocalConfig(nextLocal), `${action} Poimen-owned local bindings`)
          : entry),
    },
    project: nextProject,
    local: nextLocal,
    configured: [],
  };
}

export function composeIntegrationPolicyEdit(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  raw: IntegrationPolicyEditInput,
): IntegrationComposition {
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const nextProject = structuredClone(effectiveDocument(target, plan, projectRel));
  const nextLocal = structuredClone(effectiveDocument(target, plan, localRel));
  const policy = nextProject.capabilities?.[raw.capability];
  const catalog = ctx.integrationCatalog[raw.capability];
  if (!policy || !catalog) throw new CliError(`Integration "${raw.capability}" is not configured.`);
  const enabledAgents = new Set(Object.entries<any>(nextProject.ai_agents ?? {})
    .filter(([, value]) => value?.enabled).map(([id]) => id));
  const agents = [...new Set(raw.agents)];
  if (!agents.length || agents.some((agent) => !enabledAgents.has(agent))) {
    throw new CliError(`Integration "${raw.capability}" must allow enabled AI coding agents only.`);
  }
  assertPermissionNonWeakening(raw.capability, catalog, raw.permissions);
  policy.enabled = raw.enabled;
  policy.activation = raw.enabled ? raw.activation : "disabled";
  policy.project_requirement = raw.classification;
  policy.allowed_agents = agents;
  policy.permissions = structuredClone(raw.permissions);
  policy.fallback = normalizeFallback(raw.fallback, catalog.default_fallback);
  const bindings = nextLocal.integrations?.[raw.capability]?.bindings;
  if (bindings) {
    for (const agent of Object.keys(bindings)) if (!agents.includes(agent)) delete bindings[agent];
  }
  return compositionFromDocuments(target, ns, plan, nextProject, nextLocal, "edit integration policy");
}

export function composeIntegrationBinding(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  capability: string,
  agent: string,
  action: "bind" | "change" | "unbind",
  binding?: Omit<IntegrationBindingInput, "agent">,
): IntegrationComposition {
  const project = structuredClone(effectiveDocument(target, plan, projectPath(ns, "project.yaml")));
  const local = structuredClone(effectiveDocument(target, plan, localPath(ns, "config.yaml")));
  const policy = project.capabilities?.[capability];
  if (!policy) throw new CliError(`Integration "${capability}" is not configured.`);
  if (!(policy.allowed_agents ?? []).includes(agent) || !project.ai_agents?.[agent]?.enabled) {
    throw new CliError(`Agent "${agent}" is not enabled and allowed for "${capability}".`);
  }
  local.integrations ??= {};
  local.integrations[capability] ??= { bindings: {} };
  local.integrations[capability].bindings ??= {};
  if (action === "unbind") {
    delete local.integrations[capability].bindings[agent];
  } else {
    if (!binding) throw new CliError("Binding details are required.");
    const provider = ctx.integrationCatalog[capability]?.providers.find((entry: any) => entry.id === binding.provider);
    if (!provider || !(policy.providers ?? []).includes(binding.provider)) {
      throw new CliError(`Provider "${binding.provider}" is not configured for "${capability}".`);
    }
    if (!compatibleTransports(provider, agent).includes(binding.transport)) {
      throw new CliError(
        `Binding "${agent}/${capability}/${binding.provider}/${binding.transport}" is not a verified compatible combination.`,
      );
    }
    const reference = binding.connectionReference?.trim() || null;
    if (reference && looksSecret(reference)) {
      throw new CliError("Connection reference looks like credential material. Store only a non-secret native connection name.");
    }
    local.integrations[capability].bindings[agent] = pendingBinding(binding.provider, binding.transport, reference);
  }
  return compositionFromDocuments(target, ns, plan, project, local, `${action} one Poimen-owned agent binding`);
}

export function composeIntegrationVerification(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  nextLocal: any,
): IntegrationComposition {
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const project = effectiveDocument(target, plan, projectRel);
  return {
    plan: {
      entries: plan.entries.map((entry) => entry.path === localRel
        ? updatedEntry(target, entry, serializeLocalConfig(nextLocal), "evidence-based native connection verification")
        : entry),
    },
    project,
    local: nextLocal,
    configured: [],
  };
}

export function composeIntegrationConfiguration(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  inputs: readonly IntegrationConfigurationInput[],
  now: string,
): IntegrationComposition {
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const project = effectiveDocument(target, plan, projectRel);
  const local = effectiveDocument(target, plan, localRel);
  const nextProject = structuredClone(project);
  const nextLocal = structuredClone(local);
  nextProject.capabilities ??= {};
  nextLocal.integrations ??= {};
  const enabledAgents = new Set(Object.entries<any>(nextProject.ai_agents ?? {})
    .filter(([, state]) => state?.enabled).map(([id]) => id));

  for (const raw of inputs) {
    const capability = raw.capability.trim();
    const provider = raw.provider.trim();
    const catalog = ctx.integrationCatalog[capability];
    if (!catalog) throw new CliError(`Unknown integration capability "${capability}".`);
    const defaultProviderEntry = catalog.providers.find((entry: any) => entry.id === provider);
    if (!defaultProviderEntry) {
      throw new CliError(`Provider "${provider}" does not support capability "${capability}".`);
    }
    const selectedProviders = [...new Set(
      raw.providers?.length
        ? raw.providers
        : raw.bindings?.length
          ? raw.bindings.map((binding) => binding.provider)
          : [provider],
    )];
    if (!selectedProviders.length || selectedProviders.some((id) => !catalog.providers.some((entry: any) => entry.id === id))) {
      throw new CliError(`Integration "${capability}" references an unsupported provider.`);
    }
    if (!["on-demand", "manual-only", "disabled"].includes(raw.activation)) {
      throw new CliError(`Invalid activation policy "${raw.activation}".`);
    }
    if (!["required", "optional"].includes(raw.classification)) {
      throw new CliError(`Invalid project requirement "${raw.classification}".`);
    }
    const agents = [...new Set(raw.agents)];
    if (!agents.length || agents.some((id) => !enabledAgents.has(id))) {
      throw new CliError(`Integration "${capability}" must reference one or more enabled AI coding agents.`);
    }
    const permissions = Object.keys(raw.permissions ?? {}).length
      ? raw.permissions
      : structuredClone(catalog.default_permissions ?? {});
    if (Object.keys(permissions).length === 0) {
      throw new CliError(`Integration "${capability}" has no trusted permission defaults.`);
    }
    assertPermissionNonWeakening(capability, catalog, permissions);
    const fallback = normalizeFallback(raw.fallback, catalog.default_fallback);
    if (raw.classification === "required" && !fallback) {
      throw new CliError(`Required integration "${capability}" needs a valid fallback policy.`);
    }

    nextProject.capabilities[capability] = {
      configured: true,
      enabled: raw.enabled,
      activation: raw.enabled ? raw.activation : "disabled",
      project_requirement: raw.classification,
      providers: selectedProviders,
      allowed_agents: agents,
      permissions,
      fallback,
    };

    const existingState = reconcileLegacyState(
      capability,
      nextLocal.integrations[capability],
      nextProject.capabilities[capability],
    );
    const requestedBindings = raw.bindings ?? agents.map((agent) => ({
      agent,
      provider,
      transport: compatibleTransports(defaultProviderEntry, agent)[0] ?? "unavailable",
      connectionReference: raw.connectionReference,
    }));
    const bindings: Record<string, any> = { ...(existingState.bindings ?? {}) };
    for (const binding of requestedBindings) {
      if (!agents.includes(binding.agent)) {
        throw new CliError(`Binding agent "${binding.agent}" is not allowed for "${capability}".`);
      }
      if (!selectedProviders.includes(binding.provider)) {
        throw new CliError(`Binding provider "${binding.provider}" is not selected for "${capability}".`);
      }
      const bindingProviderEntry = catalog.providers.find((entry: any) => entry.id === binding.provider)!;
      if (!(bindingProviderEntry.supported_transports ?? []).includes(binding.transport)) {
        throw new CliError(`Transport "${binding.transport}" is not supported by provider "${binding.provider}".`);
      }
      if (!compatibleTransports(bindingProviderEntry, binding.agent).includes(binding.transport)) {
        throw new CliError(
          `Binding "${binding.agent}/${capability}/${binding.provider}/${binding.transport}" is not a verified compatible combination.`,
        );
      }
      const reference = binding.connectionReference?.trim() || null;
      if (reference && looksSecret(reference)) {
        throw new CliError("Connection reference looks like credential material. Store only a non-secret native connection name.");
      }
      const previous = bindings[binding.agent];
      const sameConnection = previous?.provider === binding.provider &&
        previous?.transport === binding.transport &&
        previous?.connection_reference === reference;
      bindings[binding.agent] = sameConnection ? previous : pendingBinding(binding.provider, binding.transport, reference);
    }
    for (const agent of Object.keys(bindings)) {
      if (!agents.includes(agent)) delete bindings[agent];
    }
    nextLocal.integrations[capability] = { bindings };
  }

  return {
    plan: {
      entries: plan.entries.map((entry) => entry.path === projectRel
        ? updatedEntry(target, entry, serializeProjectConfig(nextProject), "portable integration capability policy")
        : entry.path === localRel
          ? updatedEntry(target, entry, serializeLocalConfig(nextLocal), "per-agent non-secret integration bindings")
          : entry),
    },
    project: nextProject,
    local: nextLocal,
    configured: [...inputs],
  };
}

function pendingBinding(provider: string, transport: string, reference: string | null): any {
  return {
    provider,
    transport,
    connection_reference: reference,
    connected: false,
    authenticated: false,
    available: false,
    verification_status: "pending",
    verified_at: null,
    verification_source: "none",
    verification_evidence: null,
  };
}

function reconcileLegacyState(capability: string, state: any, policy: any): any {
  if (!state || state.bindings) return state ?? { bindings: {} };
  const hasLegacyState = ["connected", "authenticated", "available", "verified", "connection_reference"]
    .some((key) => key in state);
  if (!hasLegacyState) return { bindings: {} };
  const agents = policy.allowed_agents ?? policy.agents ?? [];
  if (agents.length !== 1) {
    throw new CliError(
      `Legacy integration state for "${capability}" is ambiguous across ${agents.length} agents. ` +
      "Bind each agent explicitly; no files were changed.",
    );
  }
  const provider = policy.providers?.[0] ?? policy.provider;
  return {
    bindings: {
      [agents[0]]: {
        provider,
        transport: "native-integration",
        connection_reference: state.connection_reference ?? null,
        connected: state.connected === true,
        authenticated: state.authenticated === true,
        available: state.available === true,
        verification_status: state.verified === true ? "manual-review-required" : "pending",
        verified_at: null,
        verification_source: "legacy-reconciled",
        verification_evidence: state.verified === true
          ? `Legacy record reported verified${state.verified_at ? ` at ${state.verified_at}` : ""}; trusted re-verification is required.`
          : "Migrated from an unambiguous single-agent legacy record.",
      },
    },
  };
}

function normalizeFallback(value: IntegrationConfigurationInput["fallback"], trustedDefault: any): any {
  if (typeof value === "string") {
    const description = value.trim();
    return description ? { type: "custom", description } : structuredClone(trustedDefault ?? null);
  }
  if (value && typeof value.type === "string" && typeof value.description === "string" &&
      value.type.trim() && value.description.trim()) {
    return { type: value.type.trim(), description: value.description.trim() };
  }
  return structuredClone(trustedDefault ?? null);
}

function effectiveDocument(target: TargetRepoContext, plan: Plan, relPath: string): any {
  const entry = plan.entries.find((candidate) => candidate.path === relPath);
  const text = entry?.desiredContent ?? readTextIfExists(path.join(target.root, relPath));
  if (!text) throw new CliError(`Configuration plan is missing ${relPath}.`);
  return parseYaml(text);
}

function updatedEntry(target: TargetRepoContext, original: PlanEntry, desiredContent: string, reason: string): PlanEntry {
  const current = readTextIfExists(path.join(target.root, original.path));
  const action = current === undefined ? "CREATE" : current === desiredContent ? "NO_CHANGE" : "UPDATE";
  return { ...original, action, reason, ...(action === "NO_CHANGE" ? { desiredContent: undefined } : { desiredContent }) };
}

function compositionFromDocuments(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  project: any,
  local: any,
  reason: string,
): IntegrationComposition {
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  return {
    plan: { entries: plan.entries.map((entry) => entry.path === projectRel
      ? updatedEntry(target, entry, serializeProjectConfig(project), reason)
      : entry.path === localRel
        ? updatedEntry(target, entry, serializeLocalConfig(local), reason)
        : entry) },
    project,
    local,
    configured: [],
  };
}

export function looksSecret(value: string): boolean {
  return /(?:token|password|secret|api[_-]?key)\s*[:=]|(?:ghp|github_pat|sk-|xox[baprs])-?[A-Za-z0-9_-]{8,}/i.test(value);
}
