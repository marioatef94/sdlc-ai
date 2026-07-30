import { emitDataTable } from "../data-table.js";

interface IntegrationViewRow {
  connection: string;
  classification: string;
  agent: string;
  policy: string;
  availability: string;
}

function legacyConnectionLabel(status: unknown): string {
  if (status === "passed" || status === "verified") return "Verified (legacy)";
  if (status === "failed") return "Failed (legacy)";
  return "Pending (legacy)";
}

export function integrationRows(project: any, local: any): IntegrationViewRow[] {
  const selected = Object.entries<any>(project?.integrations?.connections ?? {});
  if (selected.length) {
    return selected.flatMap(([connectionId, policy]) => {
      const agents = policy.allowed_agents?.length ? policy.allowed_agents : ["—"];
      return agents.map((agent: string) => {
        const native = Object.values<any>(local?.mcp_discovery?.agents?.[agent] ?? {})
          .find((entry: any) => entry.logical_connection_id === connectionId);
        return {
          connection: policy.display_name ?? connectionId,
          classification: policy.classification ?? "unclassified",
          agent,
          policy: policy.enabled ? policy.activation : "Disabled",
          availability: native?.status ?? "Not discovered",
        };
      });
    });
  }

  // Explicit compatibility view: legacy records remain readable but are never
  // presented as discovered or available without native evidence.
  return Object.entries<any>(project?.capabilities ?? {}).flatMap(([capability, policy]) => {
    const bindings = Object.entries<any>(local?.integrations?.[capability]?.bindings ?? {});
    if (bindings.length === 0) {
      return [{
        connection: capability,
        classification: (policy.providers ?? [policy.provider]).filter(Boolean).join(", ") || "—",
        agent: (policy.allowed_agents ?? policy.agents ?? []).join(", ") || "—",
        policy: policy.enabled ? "Enabled" : "Disabled",
        availability: "Legacy / not discovered",
      }];
    }
    return bindings.map(([agent, binding]) => ({
      connection: capability,
      classification: String(binding.provider ?? "—"),
      agent,
      policy: policy.enabled ? "Enabled" : "Disabled",
      availability: legacyConnectionLabel(binding.verification_status),
    }));
  });
}

export function renderIntegrationsTable(project: any, local: any, out: (line: string) => void): void {
  const rows = integrationRows(project, local);
  if (rows.length === 0) {
    out("No MCP integrations selected for this project.");
    out("Discover and select MCPs:  poimen config --integration");
    return;
  }
  emitDataTable(rows, [
    { header: "MCP", value: (row) => row.connection },
    { header: "CLASSIFICATION", value: (row) => row.classification },
    { header: "AGENT", value: (row) => row.agent },
    { header: "POLICY", value: (row) => row.policy },
    { header: "AVAILABILITY", value: (row) => row.availability },
  ], out);
}
