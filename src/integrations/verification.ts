import type { Deps, FrameworkContext } from "../types/index.js";

/** Run only framework-owned, non-mutating native connection inspectors. */
export function verifyIntegrationBindings(
  ctx: FrameworkContext,
  local: any,
  deps: Pick<Deps, "probeVersion">,
  now: string,
): any {
  const next = structuredClone(local);
  for (const [capabilityId, state] of Object.entries<any>(next.integrations ?? {})) {
    const capability = ctx.integrationCatalog[capabilityId];
    for (const [agentId, binding] of Object.entries<any>(state.bindings ?? {})) {
      if (binding.verification_status === "failed") continue;
      const runtimeAvailable = next.agents?.[agentId]?.available === true;
      if (!runtimeAvailable) {
        Object.assign(binding, evidence("unavailable", null, "none", "Agent runtime is unavailable; native inspection did not run."));
        continue;
      }
      if (agentId === "claude-code" && binding.transport === "mcp" && binding.connection_reference) {
        const result = deps.probeVersion("claude", ["mcp", "get", binding.connection_reference]);
        if (result.ok && /(?:^|\b)(?:connected|available|status\s*:\s*ok)(?:\b|$)|✓/i.test(result.output)) {
          Object.assign(binding, {
            connected: true,
            authenticated: true,
            available: true,
            ...evidence("passed", now, "automated", "verifier: claude:mcp:get"),
          });
        } else if (!result.ok) {
          Object.assign(binding, {
            connected: false,
            authenticated: false,
            available: false,
            ...evidence("failed", now, "automated", "verifier: claude:mcp:get (connection inspection failed)"),
          });
        } else {
          Object.assign(binding, evidence(
            "pending",
            null,
            "none",
            "verifier: claude:mcp:get returned no trusted connected/available status.",
          ));
        }
        continue;
      }
      const custom = capability?.custom === true ||
        capability?.providers?.some((provider: any) => provider.id === binding.provider && provider.custom);
      Object.assign(binding, evidence(
        custom ? "manual-review-required" : "pending",
        null,
        "none",
        custom
          ? "Custom integrations cannot supply trusted executable verifiers."
          : `No trusted verifier is defined for ${agentId}/${binding.provider}/${binding.transport}.`,
      ));
    }
  }
  return next;
}

function evidence(
  verification_status: string,
  verified_at: string | null,
  verification_source: string,
  verification_evidence: string,
) {
  return { verification_status, verified_at, verification_source, verification_evidence };
}
