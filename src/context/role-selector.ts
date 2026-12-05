import { FrameworkContext } from "../types/index.js";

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
 * Specialist (`binding: additive`) roles are selected only when explicitly
 * requested by the human — Poimen does not run a generic topic/path
 * role-routing engine. Normal specialist-expertise reasoning (e.g. "does this
 * task need UI/UX or security judgment?") is delegated to the active coding
 * agent's own contextual reasoning and native skill discovery; deterministic
 * security governance remains covered separately by the guardrail kernel and
 * the built-in `security-reviewer` worker, not by this role's activation.
 */
export function selectRoles(
  ctx: FrameworkContext,
  phase: string,
  _topics: string[],
  _changedPaths: string[],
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
    if (explicitRoles.includes(roleId)) {
      selected.push({ role_id: roleId, binding: "additive", phase, selection_reasons: ["explicit-selection"], resolved_at: now });
    }
  }
  return selected;
}

/** Merge a freshly computed role selection into the task manifest (roles.selected). */
export function recordRoleSelection(manifest: any, selection: RoleSelectionEntry[]): any {
  return { ...manifest, roles: { ...(manifest.roles ?? {}), selected: selection } };
}
