import * as fs from "node:fs";
import * as path from "node:path";
import type { FrameworkContext } from "../types/index.js";
import { effectiveReadiness } from "../integrations/capability-resolution.js";
import { deriveIntegrationStatus } from "../integrations/status-view.js";
import type { RoutingStatus } from "./status.js";

/**
 * Read-only routing views for profiles, guardrails, and integrations. Each asset
 * keeps its own semantics and authority; these functions only DESCRIBE existing
 * configuration and never change it.
 */

/** Profiles inform the engineering phases; they are not lifecycle selectors. */
export const PROFILE_APPLICABLE_PHASES = ["analysis", "plan", "implementation", "testing", "review"] as const;

export interface ProfileRoutingRow {
  id: string;
  status: RoutingStatus;
  evidence: string;
  detectedWhen: string[];
  detected: string[];
  phases: string[];
  activation: string;
}

export function profileRoutingRows(ctx: FrameworkContext, project: any, recommended: ReadonlyArray<{ profileId: string; matchedHints: string[] }>): ProfileRoutingRow[] {
  const enabled = new Set<string>(project?.profiles?.enabled ?? []);
  const rows = Object.entries<any>(ctx.profileCatalog).map(([id, profile]) => {
    const match = recommended.find((rec) => rec.profileId === id);
    const isEnabled = enabled.has(id);
    return {
      id,
      status: (isEnabled ? "Configured" : "Unconfigured") as RoutingStatus,
      evidence: isEnabled ? "Existing project activation (profiles.enabled)" : match ? "Technology detected; not enabled" : "Not enabled",
      detectedWhen: profile.detection_hints ?? [],
      detected: match?.matchedHints ?? [],
      phases: [...PROFILE_APPLICABLE_PHASES],
      activation: isEnabled
        ? "Active for this project (human-enabled)"
        : match ? "Recommended — enable to activate (detection never auto-enables)" : "Inactive",
    };
  });
  for (const id of enabled) {
    if (!ctx.profileCatalog[id]) rows.push({ id, status: "Invalid", evidence: "Enabled profile is missing from the catalog", detectedWhen: [], detected: [], phases: [], activation: "Inactive" });
  }
  return rows;
}

export interface GuardrailRoutingRow {
  id: string;
  title: string;
  scope: string;
  applies: string;
  status: string;
  rules: string[];
  minimumEnforcement: string[];
  recommendedEnforcement: string[];
  actualEnforcement: string;
}

const ACTUAL_ENFORCEMENT = "Not verified by Poimen (lives in agent permissions, hooks, and CI)";

/**
 * Guardrails are always active where they apply. Routing exposes them for
 * explanation only: there is no route action that disables or weakens a rule.
 * Precedence: the most restrictive applicable guardrail wins.
 */
export function guardrailRoutingRows(ctx: FrameworkContext, project: any, root: string, projectDir: string): GuardrailRoutingRow[] {
  const rows: GuardrailRoutingRow[] = [];
  for (const entry of ctx.guardrailCatalog.index) {
    const category = ctx.guardrailCatalog.categories.get(entry.id);
    if (!category) continue;
    const rules = category.rules.filter((rule) => rule.status === "active" || rule.status === undefined);
    rows.push({
      id: entry.id,
      title: entry.title,
      scope: entry.kernel ? "Universal (kernel)" : "Universal (category)",
      applies: entry.kernel ? "Every phase, always" : "Phases selected by guardrails/selection.md",
      status: "Active",
      rules: category.rules.map((rule) => rule.id),
      minimumEnforcement: [...new Set(rules.flatMap((rule) => rule.minimum_enforcement ?? []))].sort(),
      recommendedEnforcement: [...new Set(rules.flatMap((rule) => rule.recommended_enforcement ?? []))].sort(),
      actualEnforcement: ACTUAL_ENFORCEMENT,
    });
  }
  for (const id of project?.profiles?.enabled ?? []) {
    if (!ctx.profileCatalog[id]) continue;
    rows.push({ id: `profile:${id}`, title: `${id} profile guardrails`, scope: "Profile", applies: "Phases where the profile applies", status: "Active", rules: [], minimumEnforcement: [], recommendedEnforcement: [], actualEnforcement: ACTUAL_ENFORCEMENT });
  }
  if (fs.existsSync(path.join(root, projectDir, "guardrails.md"))) {
    rows.push({ id: "project", title: "Project guardrails", scope: "Project", applies: "Every phase in this project", status: "Active", rules: [], minimumEnforcement: [], recommendedEnforcement: [], actualEnforcement: ACTUAL_ENFORCEMENT });
  }
  return rows;
}

export interface IntegrationRoutingRow {
  id: string;
  provider: string;
  capabilities: string[];
  activation: string;
  phases: string[];
  configured: boolean;
  enabled: boolean;
  allowedAgents: string[];
  readiness: Record<string, string>;
  /** Connected/authenticated/verified dimensions, only where a capability binding records them. */
  bindingStates: Record<string, string>;
  invocation: string;
  status: RoutingStatus;
  evidence: string;
}

export function integrationRoutingRows(ctx: FrameworkContext, project: any, local: any): IntegrationRoutingRow[] {
  return Object.entries<any>(project?.integrations?.connections ?? {}).map(([id, connection]) => {
    const capabilities: string[] = connection.capabilities ?? [];
    const phases = [...new Set(capabilities.flatMap((capability) => Object.keys(ctx.integrationCatalog[capability]?.phase_affinity ?? {})))];
    const readiness: Record<string, string> = {};
    for (const agent of connection.allowed_agents ?? []) {
      readiness[agent] = capabilities.map((capability) => `${capability}: ${effectiveReadiness(local ?? {}, id, agent, capability)}`).join(", ");
    }
    const bindingStates: Record<string, string> = {};
    for (const capability of capabilities) {
      if (!project?.capabilities?.[capability]) continue;
      for (const agent of connection.allowed_agents ?? []) {
        if (!local?.integrations?.[capability]?.bindings?.[agent]) continue;
        const dims = deriveIntegrationStatus(ctx, project, local, capability, agent);
        bindingStates[`${capability}/${agent}`] = `connected: ${dims.connectivity}; authenticated: ${dims.authentication}; verified: ${dims.conformance}; runtime: ${dims.runtime}`;
      }
    }
    const unknownCapabilities = capabilities.filter((capability) => !ctx.integrationCatalog[capability]);
    return {
      id,
      provider: connection.provider ?? id,
      capabilities,
      activation: connection.activation ?? "on-demand",
      phases: phases.length ? phases : ["On demand in any active phase"],
      configured: true,
      enabled: connection.enabled !== false && connection.activation !== "disabled",
      allowedAgents: connection.allowed_agents ?? [],
      readiness,
      bindingStates,
      invocation: "Not recorded here (usage requires execution evidence)",
      status: (unknownCapabilities.length ? "Invalid" : "Configured") as RoutingStatus,
      evidence: unknownCapabilities.length ? `Unknown capability: ${unknownCapabilities.join(", ")}` : "Existing project activation rules",
    };
  });
}
