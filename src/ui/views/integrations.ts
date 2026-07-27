import { emitDataTable } from "../data-table.js";

/**
 * Integration state view. The seven-state internal model is summarized into
 * two orthogonal columns: POLICY (the tracked capability policy) and
 * CONNECTION (the machine-local binding verification evidence).
 */
interface IntegrationViewRow {
  capability: string;
  provider: string;
  agent: string;
  policy: string;
  connection: string;
}

function connectionLabel(status: unknown): string {
  if (status === "passed" || status === "verified") return "Verified";
  if (status === "failed") return "Failed";
  return "Pending";
}

export function integrationRows(project: any, local: any): IntegrationViewRow[] {
  return Object.entries<any>(project?.capabilities ?? {}).flatMap(([capability, policy]) => {
    const runtime = local?.integrations?.[capability] ?? {};
    const bindings = Object.entries<any>(runtime.bindings ?? {});
    const policyLabel = policy.enabled ? "Enabled" : "Disabled";
    if (bindings.length === 0) {
      return [{
        capability,
        provider: (policy.providers ?? [policy.provider]).filter(Boolean).join(", ") || "—",
        agent: (policy.allowed_agents ?? policy.agents ?? []).join(", ") || "—",
        policy: policyLabel,
        connection: "Not bound",
      }];
    }
    return bindings.map(([agent, binding]) => ({
      capability,
      provider: String(binding.provider ?? "—"),
      agent,
      policy: policyLabel,
      connection: connectionLabel(binding.verification_status),
    }));
  });
}

export function renderIntegrationsTable(project: any, local: any, out: (line: string) => void): void {
  const rows = integrationRows(project, local);
  if (rows.length === 0) {
    out("No integrations configured.");
    out("Add integrations:  poimen config --integration");
    return;
  }
  emitDataTable(rows, [
    { header: "CAPABILITY", value: (row) => row.capability },
    { header: "PROVIDER", value: (row) => row.provider },
    { header: "AGENT", value: (row) => row.agent },
    { header: "POLICY", value: (row) => row.policy },
    { header: "CONNECTION", value: (row) => row.connection },
  ], out);
}
