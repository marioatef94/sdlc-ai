export type CapabilityReadinessStatus = "pending" | "configured" | "verified" | "unavailable" | "unsupported";

export interface CapabilityRequest { capability: string; operations: string[]; reason: string; explicitConnection?: string }
export interface CapabilityConnection {
  provider: string; display_name: string; enabled: boolean; activation: "on-demand" | "manual-only" | "disabled";
  capabilities: string[]; allowed_agents: string[];
  permissions: Record<string, "allowed" | "approval-required" | "prohibited">;
  fallback?: { type: string; description: string } | null;
  source_rules?: Array<{ pattern: string; capability?: string }>;
}
export interface CapabilityPreference { default_connection?: string; agents?: Record<string, { connection: string }> }
export interface CapabilityProjectModel { integrations?: { connections?: Record<string, CapabilityConnection>; capability_preferences?: Record<string, CapabilityPreference> } }
export interface CapabilityReadinessRecord { status: CapabilityReadinessStatus; verified_at?: string | null; evidence?: string | null }
export interface CapabilityLocalModel { integration_readiness?: Record<string, { agents?: Record<string, CapabilityReadinessRecord & { capabilities?: Record<string, CapabilityReadinessRecord> }> }> }
export interface CapabilityDiscoveryInput {
  phase: string; commandInput?: string; taskText?: string; artifactText?: string; approvedPlanText?: string; riskSignals?: string[];
  capabilityCatalog?: Record<string, { phase_affinity?: Record<string, "high" | "contextual"> }>;
  workItemKeyPattern?: string;
}
export interface CapabilityResolutionInput {
  request: CapabilityRequest; agentId: string; project: CapabilityProjectModel; local: CapabilityLocalModel; source?: string;
  taskOverrides?: Record<string, string>; taskPreferences?: Record<string, string>;
}
export type CapabilityResolution =
  | { status: "resolved"; capability: string; connection: string; provider: string; agent: string; precedence: string; approval_required: string[] }
  | { status: "ambiguous"; capability: string; eligible_connections: string[]; reason: string }
  | { status: "fallback"; capability: string; connection?: string; fallback: { type: string; description: string }; reason: string }
  | { status: "unavailable"; capability: string; reason: string };

const URL_SIGNALS = [
  { capability: "issue-tracker", operation: "read-work-item", pattern: /https?:\/\/[^\s]+\/(?:issues?|browse|workitems?)\//i, reason: "task input contains a work-item URL" },
  { capability: "design", operation: "read-design", pattern: /https?:\/\/(?:www\.)?figma\.com\//i, reason: "task context contains a design reference" },
  { capability: "source-control", operation: "read-repository", pattern: /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org)\//i, reason: "task context contains a source-control URL" },
];
const TASK_SIGNALS: Record<string, { operation: string; pattern: RegExp; reason: string }> = {
  "browser-testing": { operation: "run-test", pattern: /\b(frontend|ui|user interface|browser|page|screen|visual|responsive)\b/i, reason: "task signals require browser-facing verification" },
  design: { operation: "read-design", pattern: /\b(design|figma|pixel|visual|mockup)\b/i, reason: "task signals require design evidence" },
  cloud: { operation: "read-evidence", pattern: /\b(aws|azure|gcp|lambda|cloud|runtime|infrastructure)\b/i, reason: "task signals require cloud evidence" },
  observability: { operation: "read-logs", pattern: /\b(logs?|metrics?|traces?|incident|observability)\b/i, reason: "task signals require observability evidence" },
  "documentation-knowledge": { operation: "read-document", pattern: /\b(documentation|docs?|knowledge base|confluence|notion)\b/i, reason: "task signals require documentation knowledge" },
  "source-control": { operation: "read-repository", pattern: /\b(source control|repository|pull request|merge request|git history|commit checks?)\b/i, reason: "task signals require source-control evidence" },
};
const DEFAULT_WORK_ITEM_KEY = "[A-Z][A-Z0-9]{1,15}-[1-9][0-9]{0,9}";
const TECHNICAL_ACRONYM_PREFIXES = new Set(["AES", "HTTP", "ISO", "RFC", "SHA", "UTF"]);

/** Discovery combines catalog-owned phase affinity with task, artifact, plan, and risk signals. */
export function discoverCapabilityRequests(input: CapabilityDiscoveryInput): CapabilityRequest[] {
  const taskText = [input.commandInput, input.taskText, input.artifactText, input.approvedPlanText].filter(Boolean).join("\n");
  const combined = [taskText, ...(input.riskSignals ?? [])].filter(Boolean).join("\n");
  const requests = new Map<string, CapabilityRequest>();
  if (containsWorkItemKey(taskText, input.workItemKeyPattern)) addRequest(requests, "issue-tracker", "read-work-item", "task input contains a work-item key");
  for (const signal of URL_SIGNALS) if (signal.pattern.test(taskText)) addRequest(requests, signal.capability, signal.operation, signal.reason);
  for (const [capability, metadata] of Object.entries(input.capabilityCatalog ?? {})) {
    if (!metadata.phase_affinity?.[input.phase]) continue;
    const signal = TASK_SIGNALS[capability];
    if (signal?.pattern.test(combined)) addRequest(requests, capability, signal.operation, signal.reason);
  }
  return [...requests.values()];
}

/** Resolve WHAT logical connection should satisfy a request. The agent owns HOW it is accessed. */
export function resolveCapability(input: CapabilityResolutionInput): CapabilityResolution {
  const { request, agentId } = input;
  const connections = input.project.integrations?.connections ?? {};
  const preference = input.project.integrations?.capability_preferences?.[request.capability];
  const candidates = [
    { id: request.explicitConnection ?? matchSourceRule(connections, request.capability, input.source), precedence: "explicit-source", manualAllowed: true },
    { id: input.taskOverrides?.[request.capability], precedence: "task-override", manualAllowed: true },
    { id: input.taskPreferences?.[request.capability] ?? preference?.agents?.[agentId]?.connection, precedence: "agent-preference", manualAllowed: false },
    { id: preference?.default_connection, precedence: "project-preference", manualAllowed: false },
  ];
  for (const candidate of candidates) {
    if (!candidate.id) continue;
    const connection = connections[candidate.id];
    const reason = ineligibilityReason(candidate.id, connection, request, agentId, input.local, candidate.manualAllowed);
    if (reason) return { status: "unavailable", capability: request.capability, reason };
    return resolved(request.capability, candidate.id, connection!, agentId, candidate.precedence, request.operations);
  }
  const eligible = Object.entries(connections).filter(([id, value]) => !ineligibilityReason(id, value, request, agentId, input.local, false));
  if (eligible.length === 1) return resolved(request.capability, eligible[0]![0], eligible[0]![1], agentId, "single-eligible-ready", request.operations);
  if (eligible.length > 1) return { status: "ambiguous", capability: request.capability, eligible_connections: eligible.map(([id]) => id).sort(), reason: "Multiple ready connections remain after explicit and configured preferences." };
  const fallback = Object.entries(connections).find(([, value]) => value.enabled && value.activation !== "disabled" && value.capabilities.includes(request.capability) && value.allowed_agents.includes(agentId) && value.fallback);
  if (fallback?.[1].fallback) return { status: "fallback", capability: request.capability, fallback: fallback[1].fallback, reason: "No enabled, allowed, permission-compatible, verified connection is available for the active agent." };
  return { status: "unavailable", capability: request.capability, reason: "No enabled, allowed, permission-compatible, verified connection is available for the active agent." };
}

export interface PhaseCapabilityContext {
  phase: string; agent: string; frozen_at: string; requests: CapabilityRequest[];
  resolution: Record<string, { connection: string; provider: string; agent: string }>;
  usage: Array<{ capability: string; connection: string; phase: string; executed: true; evidence_ref: string }>;
}
export function freezePhaseCapabilityContext(phase: string, agent: string, requests: CapabilityRequest[], resolutions: CapabilityResolution[], frozenAt: string): PhaseCapabilityContext {
  return deepFreeze({ phase, agent, frozen_at: frozenAt, requests: structuredClone(requests), resolution: Object.fromEntries(
    resolutions.filter((item): item is Extract<CapabilityResolution, { status: "resolved" }> => item.status === "resolved")
      .map((item) => [item.capability, { connection: item.connection, provider: item.provider, agent: item.agent }]),
  ), usage: [] });
}
export function recordCapabilityUsage(context: PhaseCapabilityContext, input: { capability: string; connection: string; evidence_ref: string; executed: boolean }): PhaseCapabilityContext {
  if (!input.executed || !input.evidence_ref.trim()) throw new Error("Capability usage requires executed evidence.");
  const selected = context.resolution[input.capability];
  if (!selected || selected.connection !== input.connection) throw new Error("Capability usage must match the frozen phase resolution.");
  return deepFreeze({ ...structuredClone(context), usage: [...context.usage, { capability: input.capability, connection: input.connection, phase: context.phase, executed: true as const, evidence_ref: input.evidence_ref }] });
}

function addRequest(target: Map<string, CapabilityRequest>, capability: string, operation: string, reason: string): void {
  const existing = target.get(capability);
  if (existing) { if (!existing.operations.includes(operation)) existing.operations.push(operation); return; }
  target.set(capability, { capability, operations: [operation], reason });
}
const sourceRuleCache = new Map<string, RegExp | null>();
function matchSourceRule(connections: Record<string, CapabilityConnection>, capability: string, source?: string): string | undefined {
  if (!source) return undefined;
  return Object.entries(connections).find(([, connection]) => connection.source_rules?.some((rule) => {
    if (rule.capability && rule.capability !== capability) return false;
    const pattern = compileSourceRule(rule.pattern);
    return pattern?.test(source) ?? false;
  }))?.[0];
}
function compileSourceRule(pattern: string): RegExp | null {
  if (sourceRuleCache.has(pattern)) return sourceRuleCache.get(pattern)!;
  if (!pattern || pattern.length > 256) { sourceRuleCache.set(pattern, null); return null; }
  try { const value = new RegExp(`^(?:${pattern})$`); sourceRuleCache.set(pattern, value); return value; }
  catch { sourceRuleCache.set(pattern, null); return null; }
}
function compileWorkItemKey(configured?: string): RegExp {
  const source = configured?.trim() || DEFAULT_WORK_ITEM_KEY;
  if (source.length > 128) return new RegExp(`\\b(?:${DEFAULT_WORK_ITEM_KEY})\\b`);
  try { return new RegExp(`\\b(?:${source})\\b`); } catch { return new RegExp(`\\b(?:${DEFAULT_WORK_ITEM_KEY})\\b`); }
}
function containsWorkItemKey(text: string, configured?: string): boolean {
  if (configured?.trim()) return compileWorkItemKey(configured).test(text);
  const matches = text.matchAll(new RegExp(`\\b(${DEFAULT_WORK_ITEM_KEY})\\b`, "g"));
  for (const match of matches) {
    const prefix = match[1]!.slice(0, match[1]!.lastIndexOf("-"));
    if (!TECHNICAL_ACRONYM_PREFIXES.has(prefix)) return true;
  }
  return false;
}
function ineligibilityReason(id: string, connection: CapabilityConnection | undefined, request: CapabilityRequest, agentId: string, local: CapabilityLocalModel, manualAllowed: boolean): string | undefined {
  if (!connection) return `Requested connection "${id}" is not defined.`;
  if (!connection.capabilities.includes(request.capability)) return `Requested connection "${id}" is ineligible: capability-not-advertised (${request.capability}).`;
  if (!connection.enabled || connection.activation === "disabled") return `Requested connection "${id}" is ineligible: disabled.`;
  if (connection.activation === "manual-only" && !manualAllowed) return `Requested connection "${id}" is ineligible: manual-only requires an explicit source or task override.`;
  if (!connection.allowed_agents.includes(agentId)) return `Requested connection "${id}" is ineligible: not-allowed-for-agent (${agentId}).`;
  const prohibited = request.operations.filter((operation) => connection.permissions[operation] === "prohibited");
  if (prohibited.length) return `Requested connection "${id}" is ineligible: prohibited operation(s): ${prohibited.join(", ")}.`;
  const readiness = effectiveReadiness(local, id, agentId, request.capability);
  if (readiness !== "verified") {
    const label = readiness === "unavailable" ? "readiness-unavailable" : readiness === "unsupported" ? "readiness-unsupported" : "readiness-pending";
    return `Requested connection "${id}" is ineligible: ${label}.`;
  }
  return undefined;
}
/** A per-capability readiness record (D-078) replaces the connection-level status for that capability only. */
export function effectiveReadiness(local: CapabilityLocalModel, connectionId: string, agentId: string, capability: string): CapabilityReadinessStatus {
  const agent = local.integration_readiness?.[connectionId]?.agents?.[agentId];
  return agent?.capabilities?.[capability]?.status ?? agent?.status ?? "pending";
}
function resolved(capability: string, id: string, connection: CapabilityConnection, agent: string, precedence: string, operations: string[]): CapabilityResolution {
  return { status: "resolved", capability, connection: id, provider: connection.provider, agent, precedence, approval_required: operations.filter((operation) => connection.permissions[operation] === "approval-required") };
}
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}
