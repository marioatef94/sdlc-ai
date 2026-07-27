import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { FrameworkContext, Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { CliError } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath } from "../framework/paths.js";
import { serializeProjectConfig } from "../config/project-config.js";
import { serializeLocalConfig } from "../config/local-config.js";
import { readTextIfExists } from "../utils/filesystem.js";

export type ActivationPolicy = "on-demand" | "manual-only" | "disabled";
export type ProjectRequirement = "required" | "optional";
export type VerificationStatus = "pending" | "passed" | "failed" | "unavailable" | "manual-review-required";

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
      throw new CliError(`Unknown permission operation "${operation}" for "${capability}". No files were changed.`);
    }
  }
  for (const operation of required) {
    if (!(operation in (proposed ?? {}))) {
      throw new CliError(`Required permission "${operation}" is missing for "${capability}". No files were changed.`);
    }
    const baseline = defaults[operation] as keyof typeof PERMISSION_RANK;
    const value = proposed[operation] as keyof typeof PERMISSION_RANK;
    if (!(value in PERMISSION_RANK)) {
      throw new CliError(`Invalid permission "${value}" for "${operation}". No files were changed.`);
    }
    if (PERMISSION_RANK[value] < PERMISSION_RANK[baseline]) {
      throw new CliError(
        `Permission "${operation}" cannot be weakened from "${baseline}" to "${value}". No files were changed.`,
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
    throw new CliError(`Integration "${capability}" is not configured. No files were changed.`);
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
  if (!policy || !catalog) throw new CliError(`Integration "${raw.capability}" is not configured. No files were changed.`);
  const enabledAgents = new Set(Object.entries<any>(nextProject.ai_agents ?? {})
    .filter(([, value]) => value?.enabled).map(([id]) => id));
  const agents = [...new Set(raw.agents)];
  if (!agents.length || agents.some((agent) => !enabledAgents.has(agent))) {
    throw new CliError(`Integration "${raw.capability}" must allow enabled AI coding agents only. No files were changed.`);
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
  if (!policy) throw new CliError(`Integration "${capability}" is not configured. No files were changed.`);
  if (!(policy.allowed_agents ?? []).includes(agent) || !project.ai_agents?.[agent]?.enabled) {
    throw new CliError(`Agent "${agent}" is not enabled and allowed for "${capability}". No files were changed.`);
  }
  local.integrations ??= {};
  local.integrations[capability] ??= { bindings: {} };
  local.integrations[capability].bindings ??= {};
  if (action === "unbind") {
    delete local.integrations[capability].bindings[agent];
  } else {
    if (!binding) throw new CliError("Binding details are required. No files were changed.");
    const provider = ctx.integrationCatalog[capability]?.providers.find((entry: any) => entry.id === binding.provider);
    if (!provider || !(policy.providers ?? []).includes(binding.provider)) {
      throw new CliError(`Provider "${binding.provider}" is not configured for "${capability}". No files were changed.`);
    }
    if (!compatibleTransports(provider, agent).includes(binding.transport)) {
      throw new CliError(
        `Binding "${agent}/${capability}/${binding.provider}/${binding.transport}" is not a verified compatible combination. No files were changed.`,
      );
    }
    const reference = binding.connectionReference?.trim() || null;
    if (reference && looksSecret(reference)) {
      throw new CliError("Connection reference looks like credential material. Store only a non-secret native connection name. No files were changed.");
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
    if (!catalog) throw new CliError(`Unknown integration capability "${capability}". No files were changed.`);
    const defaultProviderEntry = catalog.providers.find((entry: any) => entry.id === provider);
    if (!defaultProviderEntry) {
      throw new CliError(`Provider "${provider}" does not support capability "${capability}". No files were changed.`);
    }
    const selectedProviders = [...new Set(
      raw.providers?.length
        ? raw.providers
        : raw.bindings?.length
          ? raw.bindings.map((binding) => binding.provider)
          : [provider],
    )];
    if (!selectedProviders.length || selectedProviders.some((id) => !catalog.providers.some((entry: any) => entry.id === id))) {
      throw new CliError(`Integration "${capability}" references an unsupported provider. No files were changed.`);
    }
    if (!["on-demand", "manual-only", "disabled"].includes(raw.activation)) {
      throw new CliError(`Invalid activation policy "${raw.activation}". No files were changed.`);
    }
    if (!["required", "optional"].includes(raw.classification)) {
      throw new CliError(`Invalid project requirement "${raw.classification}". No files were changed.`);
    }
    const agents = [...new Set(raw.agents)];
    if (!agents.length || agents.some((id) => !enabledAgents.has(id))) {
      throw new CliError(`Integration "${capability}" must reference one or more enabled AI coding agents. No files were changed.`);
    }
    const permissions = Object.keys(raw.permissions ?? {}).length
      ? raw.permissions
      : structuredClone(catalog.default_permissions ?? {});
    if (Object.keys(permissions).length === 0) {
      throw new CliError(`Integration "${capability}" has no trusted permission defaults. No files were changed.`);
    }
    assertPermissionNonWeakening(capability, catalog, permissions);
    const fallback = normalizeFallback(raw.fallback, catalog.default_fallback);
    if (raw.classification === "required" && !fallback) {
      throw new CliError(`Required integration "${capability}" needs a valid fallback policy. No files were changed.`);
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
        throw new CliError(`Binding agent "${binding.agent}" is not allowed for "${capability}". No files were changed.`);
      }
      if (!selectedProviders.includes(binding.provider)) {
        throw new CliError(`Binding provider "${binding.provider}" is not selected for "${capability}". No files were changed.`);
      }
      const bindingProviderEntry = catalog.providers.find((entry: any) => entry.id === binding.provider)!;
      if (!(bindingProviderEntry.supported_transports ?? []).includes(binding.transport)) {
        throw new CliError(`Transport "${binding.transport}" is not supported by provider "${binding.provider}". No files were changed.`);
      }
      if (!compatibleTransports(bindingProviderEntry, binding.agent).includes(binding.transport)) {
        throw new CliError(
          `Binding "${binding.agent}/${capability}/${binding.provider}/${binding.transport}" is not a verified compatible combination. No files were changed.`,
        );
      }
      const reference = binding.connectionReference?.trim() || null;
      if (reference && looksSecret(reference)) {
        throw new CliError("Connection reference looks like credential material. Store only a non-secret native connection name. No files were changed.");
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
  if (!text) throw new CliError(`Configuration plan is missing ${relPath}. No files were changed.`);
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
