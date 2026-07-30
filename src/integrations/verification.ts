import type { Deps, FrameworkContext } from "../types/index.js";

/**
 * Compatibility-only verification for legacy capability bindings.
 *
 * Normal MCP availability is refreshed through adapter-driven discovery. Legacy provider,
 * transport, and connection-reference records are never promoted to available by guessed
 * provider-specific matching.
 */
export function verifyIntegrationBindings(
  _ctx: FrameworkContext,
  local: any,
  _deps: Pick<Deps, "probeVersion">,
  now: string,
  selected?: { capability?: string; agent?: string },
): any {
  const next = structuredClone(local);
  for (const [capabilityId, state] of Object.entries<any>(next.integrations ?? {})) {
    if (selected?.capability && selected.capability !== capabilityId) continue;
    for (const [agentId, binding] of Object.entries<any>(state.bindings ?? {})) {
      if (selected?.agent && selected.agent !== agentId) continue;
      binding.connected = false;
      binding.authenticated = false;
      binding.available = false;
      binding.verification_status = "manual-review-required";
      binding.verified_at = now;
      binding.verification_source = "none";
      binding.verification_evidence =
        "Legacy provider-specific verification was not executed. Refresh adapter-driven MCP discovery and explicitly migrate this binding.";
    }
  }
  return next;
}
