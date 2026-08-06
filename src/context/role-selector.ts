import { FrameworkContext } from "../types/index.js";
import { matchTriggers } from "./trigger-matcher.js";

export interface RoleSelectionEntry {
  role_id: string;
  binding: "required" | "additive";
  phase: string;
  selection_reasons: string[];
  resolved_at: string;
}

/**
 * Deterministic role selection for one phase (framework/roles/catalog.yaml).
 * Core (`binding: required`) roles bound to this phase are always selected.
 * Specialist (`binding: additive`) roles are selected only when a declared
 * `activation_conditions` entry matches — reusing the same topic/path trigger
 * matching already used for context-document selection
 * (src/context/trigger-matcher.ts) — or when explicitly selected by the
 * human. No role outside these two cases is ever selected; nothing loads
 * every role into every phase.
 */
export function selectRoles(
  ctx: FrameworkContext,
  phase: string,
  topics: string[],
  changedPaths: string[],
  explicitRoles: string[],
  now: string,
): RoleSelectionEntry[] {
  const selected: RoleSelectionEntry[] = [];
  for (const [roleId, role] of Object.entries(ctx.roleCatalog)) {
    if (!role.applicable_workflows.includes(phase)) continue;
    if (role.binding === "required") {
      selected.push({ role_id: roleId, binding: "required", phase, selection_reasons: ["core:required-for-phase"], resolved_at: now });
      continue;
    }
    const topicTriggers = role.activation_conditions.filter((c) => c.kind === "topic-trigger").map((c) => c.value);
    const pathTriggers = role.activation_conditions.filter((c) => c.kind === "path-trigger").map((c) => c.value);
    const explicitValues = new Set(role.activation_conditions.filter((c) => c.kind === "explicit-selection").map((c) => c.value));
    const reasons = matchTriggers({ topics, changedPaths, topicTriggers, pathTriggers });
    if (explicitRoles.includes(roleId) && (explicitValues.has(roleId) || explicitValues.size === 0)) {
      reasons.push("explicit-selection");
    }
    if (reasons.length) selected.push({ role_id: roleId, binding: "additive", phase, selection_reasons: reasons, resolved_at: now });
  }
  return selected;
}

/** Merge a freshly computed role selection into the task manifest (roles.selected). */
export function recordRoleSelection(manifest: any, selection: RoleSelectionEntry[]): any {
  return { ...manifest, roles: { ...(manifest.roles ?? {}), selected: selection } };
}
