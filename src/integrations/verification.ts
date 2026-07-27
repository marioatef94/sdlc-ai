import type { Deps, FrameworkContext } from "../types/index.js";

/** Run only framework-owned, non-mutating native connection inspectors. */
export function verifyIntegrationBindings(
  ctx: FrameworkContext,
  local: any,
  deps: Pick<Deps, "probeVersion">,
  now: string,
  selected?: { capability?: string; agent?: string },
): any {
  const next = structuredClone(local);
  for (const [capabilityId, state] of Object.entries<any>(next.integrations ?? {})) {
    if (selected?.capability && selected.capability !== capabilityId) continue;
    const capability = ctx.integrationCatalog[capabilityId];
    for (const [agentId, binding] of Object.entries<any>(state.bindings ?? {})) {
      if (selected?.agent && selected.agent !== agentId) continue;
      const previous = binding.verification_status;
      const supersedes = previous && previous !== "pending"
        ? ` This latest attempt supersedes the previous "${previous}" current result.`
        : "";
      const runtimeAvailable = next.agents?.[agentId]?.available === true;
      if (!runtimeAvailable) {
        Object.assign(binding, {
          connected: false,
          authenticated: false,
          available: false,
          ...evidence("unavailable", now, "automated",
            `Agent runtime is unavailable; native inspection did not run.${supersedes}`),
        });
        continue;
      }
      if (agentId === "claude-code" && binding.transport === "mcp" && binding.connection_reference) {
        const result = deps.probeVersion("claude", ["mcp", "get", binding.connection_reference]);
        const connected = /(?:status\s*:\s*connected|connected\s*:\s*(?:true|yes)|✓\s*connected)/i.test(result.output);
        const authenticated = /authenticated\s*:\s*(?:true|yes)/i.test(result.output);
        const available = /available\s*:\s*(?:true|yes)/i.test(result.output);
        const providerMatches = new RegExp(`provider\\s*:\\s*${escapeRegex(binding.provider)}(?:\\s|$)`, "i").test(result.output);
        const capabilityMatches = new RegExp(`capability\\s*:\\s*${escapeRegex(capabilityId)}(?:\\s|$)`, "i").test(result.output);
        if (result.ok && connected && authenticated && available && providerMatches && capabilityMatches) {
          Object.assign(binding, {
            connected: true,
            authenticated: true,
            available: true,
            ...evidence(
              "passed",
              now,
              "automated",
              `Native Claude MCP inspection explicitly reported connected, authenticated, available, provider "${binding.provider}", and capability "${capabilityId}".${supersedes}`,
            ),
          });
        } else if (result.ok && connected) {
          Object.assign(binding, {
            connected: true,
            authenticated: false,
            available: false,
            ...evidence(
              "pending",
              now,
              "automated",
              `Native Claude MCP connection was found and reported connected. Authentication, provider identity, capability coverage, and policy permission were not proven.${supersedes}`,
            ),
          });
        } else if (!result.ok) {
          Object.assign(binding, {
            connected: false,
            authenticated: false,
            available: false,
            ...evidence(
              "failed",
              now,
              "automated",
              `Native Claude MCP connection inspection failed.${supersedes}`,
            ),
          });
        } else {
          Object.assign(binding, {
            connected: false,
            authenticated: false,
            available: false,
            ...evidence(
              "pending",
              now,
              "automated",
              `Native Claude MCP inspection returned no trustworthy connected status.${supersedes}`,
            ),
          });
        }
        continue;
      }
      const custom = capability?.custom === true ||
        capability?.providers?.some((provider: any) => provider.id === binding.provider && provider.custom);
      Object.assign(binding, evidence(
        custom ? "manual-review-required" : "pending",
        now,
        "none",
        custom
          ? "Custom integrations cannot supply trusted executable verifiers."
          : `No trusted verifier is defined for ${agentId}/${binding.provider}/${binding.transport}.${supersedes}`,
      ));
    }
  }
  return next;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function evidence(
  verification_status: string,
  verified_at: string | null,
  verification_source: string,
  verification_evidence: string,
) {
  return { verification_status, verified_at, verification_source, verification_evidence };
}
