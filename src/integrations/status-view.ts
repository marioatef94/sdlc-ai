import type { FrameworkContext } from "../types/index.js";
import { computeBindingFingerprint } from "./binding-resolver.js";
import { looksSecret } from "./configuration.js";

/**
 * Derived (never stored, never thrown) classification of one capability/agent
 * binding across the eight status dimensions requested for `poimen integration
 * status <id>`. This reads the same project/local fields resolveIntegrationBinding
 * already reads — it must never fork that logic, only classify it for display.
 */
export interface IntegrationStatusDimensions {
  desired_state: "enabled" | "disabled" | "not-selected";
  binding_installation: "bound" | "unbound" | "unsupported-transport";
  connectivity: "connected" | "not-connected" | "unknown";
  authentication: "authenticated" | "not-authenticated" | "unknown";
  trust: "trusted-catalog" | "custom-manual-review-required" | "unclassified";
  inventory: "declared" | "undeclared";
  conformance: "verified" | "stale-fingerprint" | "not-verified";
  runtime: "pending" | "passed" | "unavailable";
}

const VERIFIED = new Set(["verified", "passed"]);

export function deriveIntegrationStatus(
  ctx: FrameworkContext,
  project: any,
  local: any,
  capability: string,
  agentId: string,
): IntegrationStatusDimensions {
  const policy = project?.capabilities?.[capability];
  const binding = local?.integrations?.[capability]?.bindings?.[agentId];

  const desired_state: IntegrationStatusDimensions["desired_state"] = !policy?.configured
    ? "not-selected"
    : policy.enabled === true && policy.activation !== "disabled"
      ? "enabled"
      : "disabled";

  const catalogProvider = binding?.provider
    ? ctx.integrationCatalog[capability]?.providers?.find((entry: any) => entry.id === binding.provider)
    : undefined;
  const transportSupported = binding?.provider && catalogProvider
    ? Boolean((catalogProvider.supported_bindings?.[agentId] ?? []).includes(binding.transport))
    : undefined;

  const binding_installation: IntegrationStatusDimensions["binding_installation"] = !binding
    ? "unbound"
    : transportSupported === false
      ? "unsupported-transport"
      : "bound";

  const referenceLooksSafe = !binding?.connection_reference || !looksSecret(String(binding.connection_reference));
  const connectivity: IntegrationStatusDimensions["connectivity"] = !binding
    ? "unknown"
    : binding.connected === true && referenceLooksSafe
      ? "connected"
      : "not-connected";

  const authentication: IntegrationStatusDimensions["authentication"] = !binding
    ? "unknown"
    : binding.authenticated === true
      ? "authenticated"
      : "not-authenticated";

  const trust: IntegrationStatusDimensions["trust"] = catalogProvider
    ? "trusted-catalog"
    : (policy?.custom || binding?.provider)
      ? "custom-manual-review-required"
      : "unclassified";

  const inventory: IntegrationStatusDimensions["inventory"] = binding?.tool_mapping
    ? "declared"
    : "undeclared";

  let conformance: IntegrationStatusDimensions["conformance"] = "not-verified";
  if (binding?.tool_mapping && binding.connection_reference) {
    const expected = computeBindingFingerprint({
      integrationId: capability,
      capability,
      agentId,
      provider: binding.provider,
      transport: binding.transport,
      connectionRef: binding.connection_reference,
      toolMapping: binding.tool_mapping as Record<string, string[]>,
    });
    conformance = binding.binding_fingerprint === expected
      ? "verified"
      : binding.binding_fingerprint
        ? "stale-fingerprint"
        : "not-verified";
  }

  const runtime: IntegrationStatusDimensions["runtime"] = !binding
    ? "unavailable"
    : binding.available === true && binding.connected === true && VERIFIED.has(String(binding.verification_status))
      ? "passed"
      : "pending";

  return { desired_state, binding_installation, connectivity, authentication, trust, inventory, conformance, runtime };
}
