import { randomUUID } from "node:crypto";
import { assertModelIdentifier, capabilityProfiles, type CapabilityProfile } from "./configuration.js";

export const phaseCapabilities: Record<string, CapabilityProfile> = {
  requirements: "balanced-engineering", analysis: "balanced-engineering", clarification: "balanced-engineering",
  plan: "deep-reasoning", tasks: "balanced-engineering", implementation: "balanced-engineering",
  testing: "balanced-engineering", reviewer: "deep-reasoning",
};
export function canonicalPhase(phase: string): string {
  return ({ ai_review: "reviewer", review: "reviewer", "ai-review": "reviewer", "readiness-validation": "plan", readiness_validation: "plan" } as Record<string, string>)[phase] ?? phase;
}
export interface RoutingRequest {
  agent: string; phase: string; worker?: string; capability?: CapabilityProfile;
  signals?: { architectural?: boolean; crossRepository?: boolean; highRisk?: boolean; criticalRisk?: boolean; complexity?: boolean; uncertainty?: boolean; repeatedFailure?: boolean; escalationAccepted?: boolean };
}
export interface RoutingDecision {
  invocation_id: string; agent: string; phase: string; worker: string | null;
  capability: CapabilityProfile; reason: string; mapping_source: string;
  status: "configured" | "compatibility" | "blocked"; requested_model: string | null;
  verification: "attested" | "pending" | "failed" | "unmapped";
  escalation_recommendation: CapabilityProfile | null; diagnostics: string[];
}
/** Deterministic policy; no provider choice, account discovery, or execution claim. */
export function resolveRouting(request: RoutingRequest, project: any, local: any, workers: Record<string, any>): RoutingDecision {
  const phase = canonicalPhase(request.phase);
  const worker = request.worker ? workers[request.worker] : undefined;
  const defaultCapability = request.worker && request.worker !== "lifecycle-phase-executor" ? worker?.default_capability : phaseCapabilities[phase];
  const capability = request.capability ?? defaultCapability;
  if (!capabilityProfiles.includes(capability)) throw new Error("Unknown routing capability or phase.");
  const decision: RoutingDecision = {
    invocation_id: randomUUID(), agent: request.agent, phase, worker: request.worker ?? null,
    capability, reason: request.worker ? "worker-catalog" : "phase-policy", mapping_source: `agents.${request.agent}.model_mapping`,
    status: "blocked", requested_model: null, verification: "unmapped", escalation_recommendation: null, diagnostics: [],
  };
  const block = (reason: string) => { decision.diagnostics.push(reason); return decision; };
  if (!project.ai_agents?.[request.agent]?.enabled) return block("Active coding agent is not enabled; configure this agent. Cross-agent fallback is prohibited.");
  const agent = local.agents?.[request.agent];
  if (!agent?.installed || !agent.available || agent.verification_status === "failed") return block("Active coding agent is unavailable; verify its installation.");
  if (request.worker && (!worker || !worker.allowed_phases?.includes(phase) || worker.activation?.[phase]?.mode === "not-permitted")) return block("Worker is not permitted in this phase.");
  const s = request.signals;
  const desired = s?.criticalRisk || s?.repeatedFailure || s?.complexity || s?.uncertainty ? "frontier-long-horizon"
    : s?.architectural || s?.crossRepository || s?.highRisk ? "deep-reasoning" : null;
  const currentRank = capabilityProfiles.indexOf(decision.capability);
  if (desired && capabilityProfiles.indexOf(desired) < currentRank) {
    decision.escalation_recommendation = capabilityProfiles[currentRank - 1] ?? null;
    decision.reason += s?.criticalRisk ? "+critical-risk" : s?.repeatedFailure ? "+repeated-failure" : s?.complexity ? "+complexity" : s?.uncertainty ? "+uncertainty" : s?.architectural ? "+architecture" : s?.crossRepository ? "+cross-repository" : "+high-risk";
  }
  if (s?.escalationAccepted && decision.escalation_recommendation) {
    const rank = (c: CapabilityProfile) => capabilityProfiles.indexOf(c);
    if (rank(decision.escalation_recommendation) < rank(decision.capability)) {
      decision.capability = decision.escalation_recommendation;
      decision.reason += "+accepted-escalation";
    }
  }
  const mapping = agent.model_mapping ?? {};
  if (!Object.keys(mapping).length) {
    decision.status = "compatibility";
    decision.diagnostics.push("No model mappings: native inheritance remains active. Configure capability mappings with poimen model set for enforced routing.");
    return decision;
  }
  const model = mapping[decision.capability];
  if (typeof model !== "string" || !model.trim()) return block(`Missing ${decision.capability} mapping; configure and verify it before dispatch.`);
  try { assertModelIdentifier(model); } catch { return block("Invalid or credential-shaped model identifier; correct local configuration before dispatch."); }
  decision.requested_model = model.trim();
  const evidence = agent.model_mapping_verification?.[decision.capability];
  decision.verification = evidence?.status === "passed" && evidence.verified_at ? "attested" : evidence?.status === "failed" ? "failed" : "pending";
  if (decision.verification !== "attested") return block("Mapping availability is unverified or failed; verify it through the focused model configuration journey. No fallback occurred.");
  decision.status = "configured";
  return decision;
}

/** Observation must come from host metadata, never from the prompt or requested value. */
export function finishRouting(decision: RoutingDecision, observation: { model?: string; provider?: string; evidenceReference?: string; failure?: string; artifactsValidated: boolean }) {
  const status = observation.failure ? "failed" : !observation.artifactsValidated ? "blocked"
    : decision.status === "compatibility" ? "inherited"
    : !observation.model || !observation.provider || !observation.evidenceReference ? "unverified"
    : observation.model !== decision.requested_model ? "mismatch" : "verified";
  return { ...decision, observed_model: observation.model ?? null, observed_provider: observation.provider ?? null,
    completion_status: status, evidence_reference: observation.evidenceReference ?? null, native_failure: observation.failure ?? null,
    may_finalize: status === "verified" || (decision.status === "compatibility" && status === "inherited"),
    recovery: status === "verified" || status === "inherited" ? null : "Preserve completed work and keep the owning phase pending. Obtain trustworthy same-adapter execution evidence before PASS or further dispatch; never retry automatically." };
}

