import { CliError, type FrameworkContext } from "../types/index.js";
import type { CapabilityProfile } from "../models/configuration.js";
import { selectRoles } from "../context/role-selector.js";
import { DELIVERY_PHASES as LIFECYCLE_PHASES } from "../lifecycle/selection.js";
import { mappingMatch, SKILL_ACTIVATION_LABELS, type SkillMapping } from "../skills/mapping.js";
import { discoverCapabilityRequests, resolveCapability } from "../integrations/capability-resolution.js";
import { CAPABILITY_LABELS, effectiveModelRouting, selectModelRoute, type ModelRouteSelection, type RouteFailure } from "./model-routes.js";
import { PROFILE_APPLICABLE_PHASES } from "./assets.js";

/**
 * The one neutral routing resolver. Given a routing context INSIDE an already
 * active lifecycle phase, it explains which role, model capability and routes,
 * profiles, skills, guardrails, and integrations apply — and why.
 *
 * It is read-only and never decides which lifecycle phases run: the human-selected
 * Manual/Auto/Custom workflow selection remains authoritative, and a phase outside
 * that selection is refused rather than introduced.
 */

export const ROUTABLE_PHASES = [...LIFECYCLE_PHASES, "readiness-validation"] as const;
export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface RoutingContext {
  phase: string;
  /** Phases selected for the task (full or custom). Undefined = no task selection supplied. */
  selectedPhases?: readonly string[];
  taskId?: string;
  risk?: RiskLevel;
  topics?: string[];
  paths?: string[];
  technology?: string[];
  taskText?: string;
  explicitSkills?: string[];
  explicitRoles?: string[];
  /** Active coding agent used to resolve integration eligibility. */
  agent?: string;
  /** Objective runtime/configuration failures already observed for routes. */
  failures?: RouteFailure[];
}

export interface RoutingDecision { id: string; detail?: string; reason: string }

export interface ResolvedRouting {
  context: Required<Pick<RoutingContext, "phase">> & Omit<RoutingContext, "phase">;
  roles: RoutingDecision[];
  model: {
    capability?: CapabilityProfile;
    reason: string;
    source: "routing" | "legacy" | "none";
    selection?: ModelRouteSelection;
  };
  profiles: RoutingDecision[];
  skills: RoutingDecision[];
  guardrails: RoutingDecision[];
  integrations: RoutingDecision[];
  notes: string[];
}

export interface InstalledSkillRef { id: string; scope: "global" | "project"; active: boolean }

export interface ResolverInputs {
  ctx: FrameworkContext;
  project: any;
  local: any;
  mappings: readonly SkillMapping[];
  installedSkills: readonly InstalledSkillRef[];
  projectGuardrails: boolean;
  now: string;
}

const PHASE_DEFAULT: Record<string, CapabilityProfile | undefined> = {
  requirements: "balanced-engineering", analysis: "balanced-engineering", clarification: "balanced-engineering",
  plan: "deep-reasoning", "readiness-validation": "deep-reasoning", tasks: "balanced-engineering",
  implementation: "balanced-engineering", testing: "balanced-engineering", ai_review: "deep-reasoning",
  human_review: undefined,
};

/** Lifecycle phase id → workflow/catalog vocabulary used by roles, skills, and integrations. */
const WORKFLOW_ID: Record<string, string> = { ai_review: "reviewer", "readiness-validation": "plan", human_review: "approve" };
const SKILL_PHASE: Record<string, string> = { ai_review: "reviewer" };
const CATALOG_PHASE: Record<string, string> = { ai_review: "review" };

const SECURITY_SIGNAL = /\b(security|auth(entication|orization)?|secrets?|credentials?|payments?|pii)\b/i;

export function capabilityForPhase(phase: string, risk: RiskLevel | undefined): { capability?: CapabilityProfile; reason: string } {
  const base = PHASE_DEFAULT[phase];
  const label = phase.replace("_", " ");
  if (!base) return { reason: `${label} is a human decision; no model is routed` };
  if (risk === "critical" && (base === "deep-reasoning")) return { capability: "frontier-long-horizon", reason: `${label} at critical risk escalates ${base} → frontier-long-horizon` };
  if ((risk === "high" || risk === "critical") && base === "balanced-engineering") return { capability: "deep-reasoning", reason: `${label} at ${risk} risk escalates balanced-engineering → deep-reasoning` };
  return { capability: base, reason: `${label} phase resolves to ${base} (phase default)` };
}

export function resolveRouting(context: RoutingContext, inputs: ResolverInputs): ResolvedRouting {
  const phase = context.phase;
  if (!(ROUTABLE_PHASES as readonly string[]).includes(phase)) throw new CliError(`Unknown lifecycle phase "${phase}". Valid: ${ROUTABLE_PHASES.join(", ")}.`);
  if (context.selectedPhases) {
    const gate = phase === "readiness-validation" ? "plan" : phase;
    if (!context.selectedPhases.includes(gate)) {
      throw new CliError(`Phase "${phase}" is not part of this task's selected lifecycle (${context.selectedPhases.join(", ")}). Routing resolves only inside a selected phase and never adds one.`);
    }
  }
  const topics = (context.topics ?? []).map((topic) => topic.trim().toLowerCase()).filter(Boolean);
  const paths = context.paths ?? [];
  const { ctx, project, local } = inputs;
  const notes: string[] = [];

  const roles = selectRoles(ctx, WORKFLOW_ID[phase] ?? phase, topics, paths, context.explicitRoles ?? [], inputs.now)
    .map((entry) => ({ id: entry.role_id, reason: entry.binding === "required" ? "core role required for this phase" : "explicitly selected" }));

  const capability = capabilityForPhase(phase, context.risk);
  const routing = effectiveModelRouting(project, local);
  const model: ResolvedRouting["model"] = { capability: capability.capability, reason: capability.reason, source: routing.source };
  if (capability.capability) {
    model.selection = selectModelRoute(capability.capability, routing.capabilities, project, local, context.failures ?? []);
    if (!model.selection.selected) notes.push(`No usable ${CAPABILITY_LABELS[capability.capability].title} route; the coding agent's native model selection applies.`);
  }

  const profilePhase = CATALOG_PHASE[phase] ?? phase;
  const technology = (context.technology ?? []).map((value) => value.toLowerCase());
  const profiles: RoutingDecision[] = (project?.profiles?.enabled ?? [])
    .filter((id: string) => ctx.profileCatalog[id] && (PROFILE_APPLICABLE_PHASES as readonly string[]).includes(profilePhase))
    .map((id: string) => {
      const matched = technology.filter((tech) => id.split("-").includes(tech));
      return { id, reason: matched.length ? `enabled for this project; technology ${matched.join(", ")} matches` : "enabled for this project" };
    });

  // Skills may match on topic, technology, or an applicable profile, as well as phase and paths.
  const skillContext = [...new Set([...topics, ...technology.map((value) => value.replace(/[^a-z0-9]+/g, "-")), ...profiles.map((profile) => profile.id), ...(context.risk ? [`risk-${context.risk}`] : [])])];
  const active = new Map(inputs.installedSkills.filter((skill) => skill.active).map((skill) => [`${skill.scope}:${skill.id}`, skill]));
  const skills: RoutingDecision[] = [];
  const seen = new Set<string>();
  for (const id of context.explicitSkills ?? []) {
    const installed = inputs.installedSkills.find((skill) => skill.id === id && skill.active);
    if (!installed) { notes.push(`Explicit skill "${id}" is not installed or is disabled.`); continue; }
    seen.add(id);
    skills.push({ id, detail: "Explicit", reason: "explicit user invocation" });
  }
  for (const mapping of inputs.mappings) {
    if (seen.has(mapping.skill_id) || !active.has(`${mapping.scope}:${mapping.skill_id}`)) continue;
    const reason = mappingMatch(mapping, SKILL_PHASE[phase] ?? phase, skillContext, paths);
    if (!reason) continue;
    seen.add(mapping.skill_id);
    skills.push({ id: mapping.skill_id, detail: SKILL_ACTIVATION_LABELS[mapping.policy], reason: `${reason}${mapping.phases.length ? "" : " (lifecycle-independent)"}` });
  }

  const guardrails: RoutingDecision[] = [{ id: "core", detail: "Core Guardrail Kernel", reason: "always applies" }];
  for (const profile of profiles) guardrails.push({ id: `profile:${profile.id}`, detail: `${profile.id} profile guardrails`, reason: "profile applies" });
  if (inputs.projectGuardrails) guardrails.push({ id: "project", detail: "Project guardrails", reason: "project guardrails.md present" });
  if (context.risk === "high" || context.risk === "critical" || topics.some((topic) => SECURITY_SIGNAL.test(topic)) || SECURITY_SIGNAL.test(context.taskText ?? "")) {
    guardrails.push({ id: "integrations-and-security", detail: "Integrations and Security", reason: context.risk === "high" || context.risk === "critical" ? `${context.risk}-risk task` : "security-sensitive context" });
  }
  notes.push("Guardrail precedence: the most restrictive applicable guardrail wins; routing never weakens one.");

  const integrations: RoutingDecision[] = [];
  const connections = project?.integrations?.connections ?? {};
  const requests = discoverCapabilityRequests({
    phase: CATALOG_PHASE[phase] ?? phase,
    taskText: [context.taskText, ...topics].filter(Boolean).join("\n"),
    riskSignals: context.risk ? [context.risk] : [],
    capabilityCatalog: ctx.integrationCatalog as any,
  });
  const agent = context.agent ?? Object.keys(project?.ai_agents ?? {}).find((id) => project.ai_agents[id]?.enabled);
  const resolvedConnections = new Map<string, string>();
  for (const request of requests) {
    if (!agent) break;
    const resolution = resolveCapability({ request, agentId: agent, project, local: local ?? {} });
    if (resolution.status === "resolved") resolvedConnections.set(resolution.connection, `${request.reason} → ${request.capability}`);
    else notes.push(`${request.capability}: ${resolution.status} — ${resolution.reason}`);
  }
  for (const [id, connection] of Object.entries<any>(connections)) {
    const enabled = connection.enabled !== false && connection.activation !== "disabled";
    if (!enabled) continue;
    const activation = connection.activation === "manual-only" ? "Manual only" : "On demand";
    integrations.push({ id, detail: `${connection.display_name ?? id}: ${activation}`, reason: resolvedConnections.get(id) ?? "available on demand; no task signal requested it" });
  }

  return { context: { ...context, phase }, roles, model, profiles, skills, guardrails, integrations, notes };
}

export function renderResolvedRouting(result: ResolvedRouting, agentLabel: (id: string) => string, out: (line: string) => void): void {
  const ctx = result.context;
  if (ctx.taskId) out(`Task: ${ctx.taskId}`);
  out(`Phase: ${ctx.phase}`);
  if (ctx.risk) out(`Risk: ${ctx.risk}`);
  if (ctx.technology?.length) out(`Technology: ${ctx.technology.join(" + ")}`);
  out("");
  out("Resolved Routing");
  out("");
  out("Role");
  for (const role of result.roles) out(`→ ${role.id}`);
  if (!result.roles.length) out("→ none");
  out("");
  out("Model");
  const selection = result.model.selection;
  if (!result.model.capability) out(`→ none (${result.model.reason})`);
  else if (selection?.selected) {
    out(`→ ${agentLabel(selection.selected.route.agent)} / ${selection.selected.route.model}`);
    out(`  Capability: ${CAPABILITY_LABELS[result.model.capability].title}`);
  } else out(`→ agent-native model selection (no usable ${result.model.capability} route)`);
  if (selection?.fallbacks.length) {
    out("");
    out("Fallbacks (objective runtime/configuration failures only)");
    for (const entry of selection.fallbacks) out(`→ ${agentLabel(entry.route.agent)} / ${entry.route.model}`);
  }
  const sections: Array<[string, RoutingDecision[]]> = [["Profiles", result.profiles], ["Skills", result.skills], ["Guardrails", result.guardrails], ["Integrations", result.integrations]];
  for (const [title, entries] of sections) {
    out("");
    out(title);
    if (!entries.length) out("→ none");
    for (const entry of entries) out(`→ ${title === "Guardrails" || title === "Integrations" ? entry.detail ?? entry.id : entry.id}${title === "Skills" && entry.detail ? ` (${entry.detail})` : ""}`);
  }
  out("");
  out("Why");
  out(`model → ${result.model.reason}`);
  if (selection?.selected) out(`${selection.selected.route.model} → priority ${selection.selected.priority} usable route for ${result.model.capability}${result.model.source === "legacy" ? " (migrated from existing mapping)" : ""}`);
  for (const skipped of selection?.skipped ?? []) out(`${skipped.route.agent} / ${skipped.route.model} skipped → ${skipped.reason}: ${skipped.detail}`);
  for (const entry of [...result.roles, ...result.profiles, ...result.skills, ...result.guardrails, ...result.integrations]) out(`${entry.id} → ${entry.reason}`);
  for (const note of result.notes) out(`Note: ${note}`);
}
