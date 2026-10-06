import { CliError } from "../types/index.js";
import { capabilityProfiles, type CapabilityProfile } from "../models/configuration.js";
import type { RouteAvailability, RoutingStatus } from "./status.js";

/**
 * Prioritized, provider-neutral model routes per capability profile.
 *
 * Storage is machine-local (`{{paths.local}}/config.yaml → model_routing`) because
 * concrete model identifiers are runtime state, never committed policy (see
 * governance/model-routing.md). Array order IS the priority: index 0 is priority 1.
 *
 * Backward compatibility: a workspace without `model_routing` keeps using its legacy
 * `agents.<id>.model_mapping` entries. They are DERIVED into priority routes in memory
 * (status "Migrated") and are only persisted when a human saves a routing change, so an
 * upgrade, a `poimen route` inspection, or a re-run never mutates configuration.
 */

export interface ModelRouteVerification {
  status: "pending" | "passed" | "failed";
  verified_at: string | null;
}

export interface ModelRoute {
  agent: string;
  model: string;
  /** "migrated" = imported from a legacy mapping and not yet confirmed by the user. */
  origin: "user" | "migrated";
  verification?: ModelRouteVerification;
}

export type CapabilityRoutes = Partial<Record<CapabilityProfile, ModelRoute[]>>;

export interface EffectiveModelRouting {
  /** "routing" = persisted routes; "legacy" = derived from model_mapping; "none" = nothing configured. */
  source: "routing" | "legacy" | "none";
  capabilities: CapabilityRoutes;
}

/** Objective, non-subjective reasons a higher-priority route may be skipped. */
export const OBJECTIVE_FALLBACK_REASONS = [
  "agent-unavailable",
  "model-unavailable",
  "provider-error",
  "unsupported-configuration",
  "policy-restriction",
] as const;
export type ObjectiveFallbackReason = typeof OBJECTIVE_FALLBACK_REASONS[number];

export const CAPABILITY_LABELS: Record<CapabilityProfile, { title: string; summary: string }> = {
  "frontier-long-horizon": { title: "Frontier Long Horizon", summary: "Largest, highest-risk, long-running or system-wide work." },
  "deep-reasoning": { title: "Deep Reasoning", summary: "Architecture, hard debugging, planning, adversarial review." },
  "balanced-engineering": { title: "Balanced Engineering", summary: "Normal day-to-day implementation, analysis, and testing." },
  "fast-bounded-worker": { title: "Fast Bounded Worker", summary: "Small, mechanical, well-bounded tasks." },
};

export function isCapability(value: string): value is CapabilityProfile {
  return (capabilityProfiles as readonly string[]).includes(value);
}

function agentOrder(project: any, local: any): string[] {
  const ids = [...Object.keys(project?.ai_agents ?? {}), ...Object.keys(local?.agents ?? {})];
  return [...new Set(ids)];
}

/** Legacy mappings become priority routes in configured-agent order (first agent = priority 1). */
export function legacyModelRoutes(project: any, local: any): CapabilityRoutes {
  const routes: CapabilityRoutes = {};
  for (const agent of agentOrder(project, local)) {
    const state = local?.agents?.[agent];
    for (const [capability, model] of Object.entries<any>(state?.model_mapping ?? {})) {
      if (!isCapability(capability) || typeof model !== "string") continue;
      const verification = state?.model_mapping_verification?.[capability];
      (routes[capability] ??= []).push({
        agent, model, origin: "migrated",
        ...(verification ? { verification: { status: verification.status, verified_at: verification.verified_at ?? null } } : {}),
      });
    }
  }
  return routes;
}

export function effectiveModelRouting(project: any, local: any): EffectiveModelRouting {
  const persisted = local?.model_routing?.capabilities;
  if (persisted && typeof persisted === "object") {
    const capabilities: CapabilityRoutes = {};
    for (const [capability, list] of Object.entries<any>(persisted)) {
      if (Array.isArray(list)) (capabilities as any)[capability] = list.map((route: any) => ({ ...route }));
    }
    return { source: "routing", capabilities };
  }
  const legacy = legacyModelRoutes(project, local);
  return { source: Object.keys(legacy).length ? "legacy" : "none", capabilities: legacy };
}

export interface RouteDescription {
  status: RoutingStatus;
  evidence: string;
  availability: RouteAvailability;
  availabilityReason: string;
}

/** Configuration status, its evidence, and objective availability — never collapsed. */
export function describeModelRoute(capability: string, route: ModelRoute, project: any, local: any): RouteDescription {
  const enabled = Boolean(project?.ai_agents?.[route.agent]?.enabled);
  const runtime = local?.agents?.[route.agent]?.available;
  const availability: RouteAvailability = !enabled ? "Unavailable" : runtime === true ? "Available" : runtime === false ? "Unavailable" : "Unknown";
  const availabilityReason = !enabled
    ? "Agent is not configured in Poimen (poimen agent add)"
    : runtime === true ? "Agent CLI detected on this machine"
      : runtime === false ? "Agent CLI not detected on this machine (poimen agent verify)" : "Agent runtime not checked";
  if (!isCapability(capability) || typeof route.model !== "string" || !route.model.trim() || typeof route.agent !== "string" || !route.agent) {
    return { status: "Invalid", evidence: "Route is missing an agent/model or names an unknown capability", availability, availabilityReason };
  }
  if (route.verification?.status === "passed") {
    return { status: "Verified", evidence: "User-attested local verification (Poimen does not probe models)", availability, availabilityReason };
  }
  if (route.origin === "migrated") return { status: "Migrated", evidence: "Existing machine-local model mapping", availability, availabilityReason };
  return { status: "Configured", evidence: route.verification?.status === "failed" ? "User configuration; last verification failed" : "User configuration", availability, availabilityReason };
}

/** Capability summary row: Ready only when at least one route can be used now. */
export function capabilitySummary(capability: CapabilityProfile, routing: EffectiveModelRouting, project: any, local: any): { routes: number; status: string } {
  const list = routing.capabilities[capability] ?? [];
  if (!list.length) return { routes: 0, status: "Missing" };
  const described = list.map((route) => describeModelRoute(capability, route, project, local));
  if (described.every((entry) => entry.status === "Invalid")) return { routes: list.length, status: "Invalid" };
  if (described.some((entry) => entry.status !== "Invalid" && entry.availability !== "Unavailable")) {
    return { routes: list.length, status: described.some((entry) => entry.status === "Migrated") ? "Migrated" : "Ready" };
  }
  return { routes: list.length, status: "Needs attention" };
}

// ---------------------------------------------------------------- pure mutations

function cloneRoutes(routes: CapabilityRoutes): CapabilityRoutes {
  return structuredClone(routes);
}

function requireCapability(capability: string): CapabilityProfile {
  if (!isCapability(capability)) throw new CliError(`Unknown capability "${capability}". Valid: ${capabilityProfiles.join(", ")}.`);
  return capability;
}

function requirePriority(list: readonly unknown[], priority: number, allowAppend = false): number {
  const max = allowAppend ? list.length + 1 : list.length;
  if (!Number.isInteger(priority) || priority < 1 || priority > max) throw new CliError(`Priority must be between 1 and ${max}.`);
  return priority - 1;
}

export function addModelRoute(routes: CapabilityRoutes, capability: string, route: { agent: string; model: string; verified?: boolean }, enabledAgents: readonly string[], priority?: number, now?: string): CapabilityRoutes {
  const cap = requireCapability(capability);
  if (!enabledAgents.includes(route.agent)) throw new CliError(`AI coding agent "${route.agent}" is not configured in Poimen. Configured: ${enabledAgents.join(", ") || "none"}.`);
  const model = route.model.trim();
  if (!model) throw new CliError("Model identifier is required.");
  const next = cloneRoutes(routes);
  const list = next[cap] ??= [];
  if (list.some((entry) => entry.agent === route.agent && entry.model === model)) throw new CliError(`${route.agent} → ${model} is already routed for ${cap}.`);
  const index = priority === undefined ? list.length : requirePriority(list, priority, true);
  list.splice(index, 0, { agent: route.agent, model, origin: "user", verification: { status: route.verified ? "passed" : "pending", verified_at: route.verified ? now ?? null : null } });
  return next;
}

export function moveModelRoute(routes: CapabilityRoutes, capability: string, from: number, to: number): CapabilityRoutes {
  const cap = requireCapability(capability);
  const next = cloneRoutes(routes);
  const list = next[cap] ?? [];
  const source = requirePriority(list, from);
  const target = requirePriority(list, to);
  const [moved] = list.splice(source, 1);
  list.splice(target, 0, { ...moved!, origin: "user" });
  next[cap] = list;
  return next;
}

export function editModelRoute(routes: CapabilityRoutes, capability: string, priority: number, change: { agent?: string; model?: string; verified?: boolean }, enabledAgents: readonly string[], now?: string): CapabilityRoutes {
  const cap = requireCapability(capability);
  const next = cloneRoutes(routes);
  const list = next[cap] ?? [];
  const index = requirePriority(list, priority);
  const current = list[index]!;
  const agent = change.agent ?? current.agent;
  if (change.agent !== undefined && !enabledAgents.includes(agent)) throw new CliError(`AI coding agent "${agent}" is not configured in Poimen.`);
  const model = (change.model ?? current.model).trim();
  if (!model) throw new CliError("Model identifier is required.");
  const identityChanged = agent !== current.agent || model !== current.model;
  const verified = change.verified ?? (identityChanged ? false : current.verification?.status === "passed");
  list[index] = { agent, model, origin: "user", verification: { status: verified ? "passed" : "pending", verified_at: verified ? (identityChanged || current.verification?.status !== "passed" ? now ?? null : current.verification?.verified_at ?? null) : null } };
  return next;
}

export function removeModelRoute(routes: CapabilityRoutes, capability: string, priority: number): CapabilityRoutes {
  const cap = requireCapability(capability);
  const next = cloneRoutes(routes);
  const list = next[cap] ?? [];
  list.splice(requirePriority(list, priority), 1);
  if (list.length) next[cap] = list; else delete next[cap];
  return next;
}

/**
 * Scripted single-mapping change (`model set`): replace the agent's highest-priority
 * route for the capability, or append a new lowest-priority route.
 */
export function upsertAgentRoute(routes: CapabilityRoutes, capability: string, agent: string, model: string, verified = false, now?: string): CapabilityRoutes {
  const cap = requireCapability(capability);
  const index = (routes[cap] ?? []).findIndex((route) => route.agent === agent);
  return index >= 0
    ? editModelRoute(routes, cap, index + 1, { model, verified }, [agent], now)
    : addModelRoute(routes, cap, { agent, model, verified }, [agent], undefined, now);
}

/**
 * Keep persisted routes authoritative when a legacy write path changes mappings.
 * Workspaces that never confirmed routing keep the exact legacy write behavior.
 */
export function syncPersistedRoutes(project: any, local: any, next: any, change: (routes: CapabilityRoutes) => CapabilityRoutes): any {
  if (!local?.model_routing) return next;
  return withModelRoutes(next, change(effectiveModelRouting(project, local).capabilities));
}

/** Mark every migrated route as confirmed by the user (Review migration → Accept). */
export function confirmMigratedRoutes(routes: CapabilityRoutes): CapabilityRoutes {
  const next = cloneRoutes(routes);
  for (const list of Object.values(next)) for (const route of list ?? []) route.origin = "user";
  return next;
}

/**
 * Persist routes into a local-config document. Legacy `model_mapping` stays a
 * consistent projection (each agent's highest-priority route per capability) so
 * existing readers keep working; routes of agents without a local entry are kept
 * in `model_routing` only and are never deleted.
 */
export function withModelRoutes(local: any, routes: CapabilityRoutes): any {
  const next = structuredClone(local ?? {});
  const capabilities: Record<string, ModelRoute[]> = {};
  for (const capability of capabilityProfiles) {
    const list = routes[capability];
    if (list?.length) capabilities[capability] = list.map((route) => ({
      agent: route.agent, model: route.model, origin: route.origin,
      ...(route.verification ? { verification: { status: route.verification.status, verified_at: route.verification.verified_at } } : {}),
    }));
  }
  next.model_routing = { capabilities };
  for (const [agent, state] of Object.entries<any>(next.agents ?? {})) {
    const mapping: Record<string, string> = {};
    const verification: Record<string, ModelRouteVerification> = {};
    for (const capability of capabilityProfiles) {
      const first = capabilities[capability]?.find((route) => route.agent === agent);
      if (!first) continue;
      mapping[capability] = first.model;
      if (first.verification) verification[capability] = first.verification;
    }
    state.model_mapping = mapping;
    if (Object.keys(verification).length) state.model_mapping_verification = verification;
    else delete state.model_mapping_verification;
  }
  return next;
}

// ---------------------------------------------------------------- objective fallback

export interface RouteFailure {
  agent: string;
  model?: string;
  reason: string;
}

export interface ModelRouteSelection {
  capability: CapabilityProfile;
  selected?: { priority: number; route: ModelRoute };
  fallbacks: Array<{ priority: number; route: ModelRoute }>;
  skipped: Array<{ priority: number; route: ModelRoute; reason: ObjectiveFallbackReason; detail: string }>;
}

/**
 * Select the first usable route. A route is skipped ONLY for an objective runtime or
 * configuration reason. Output quality is never a fallback reason: a poor answer is
 * handled by escalation and review, not by silently switching models.
 */
export function selectModelRoute(capability: string, routes: CapabilityRoutes, project: any, local: any, failures: readonly RouteFailure[] = []): ModelRouteSelection {
  const cap = requireCapability(capability);
  for (const failure of failures) {
    if (!(OBJECTIVE_FALLBACK_REASONS as readonly string[]).includes(failure.reason)) {
      throw new CliError(`"${failure.reason}" is not an objective fallback reason. Output quality is handled by escalation and review, never by silent model fallback. Valid: ${OBJECTIVE_FALLBACK_REASONS.join(", ")}.`);
    }
  }
  const result: ModelRouteSelection = { capability: cap, fallbacks: [], skipped: [] };
  for (const [index, route] of (routes[cap] ?? []).entries()) {
    const priority = index + 1;
    const description = describeModelRoute(cap, route, project, local);
    const failure = failures.find((item) => item.agent === route.agent && (item.model === undefined || item.model === route.model));
    let skip: { reason: ObjectiveFallbackReason; detail: string } | undefined;
    if (description.status === "Invalid") skip = { reason: "unsupported-configuration", detail: description.evidence };
    else if (description.availability === "Unavailable") skip = { reason: "agent-unavailable", detail: description.availabilityReason };
    else if (failure) skip = { reason: failure.reason as ObjectiveFallbackReason, detail: "reported for this route" };
    if (skip) { result.skipped.push({ priority, route, ...skip }); continue; }
    if (!result.selected) result.selected = { priority, route };
    else result.fallbacks.push({ priority, route });
  }
  return result;
}

/** Models already configured for an agent; Poimen never ships a permanent provider model list. */
export function knownModelsForAgent(agent: string, routing: EffectiveModelRouting, local: any): string[] {
  const models = new Set<string>();
  for (const list of Object.values(routing.capabilities)) for (const route of list ?? []) if (route.agent === agent) models.add(route.model);
  for (const model of Object.values<any>(local?.agents?.[agent]?.model_mapping ?? {})) if (typeof model === "string") models.add(model);
  return [...models].sort();
}
