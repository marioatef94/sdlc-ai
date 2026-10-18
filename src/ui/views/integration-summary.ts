import { emitDataTable } from "../data-table.js";

/** Shared presentation only: one project integration, many agent-local facts. */
export interface NativeIntegrationRow {
  id: string;
  agent: string;
  status: string;
}

export interface NativeIntegrationGroup {
  id: string;
  agents: Array<{ agent: string; status: string }>;
  verified: number;
  total: number;
}

export function nativeStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    verified: "Verified",
    pending: "Pending",
    "not-configured": "Not configured",
    unavailable: "Unavailable",
    unsupported: "Unsupported",
    failed: "Failed",
    stale: "Stale",
  };
  return labels[status] ?? status.split("-").map(part => part ? part[0]!.toUpperCase() + part.slice(1) : part).join(" ");
}

/** Do not infer a global native status: retain the source agent status for each entry. */
export function groupNativeIntegrations(rows: readonly NativeIntegrationRow[]): NativeIntegrationGroup[] {
  const map = new Map<string, Map<string, string>>();
  for (const row of rows) {
    const agents = map.get(row.id) ?? new Map<string, string>();
    agents.set(row.agent, row.status);
    map.set(row.id, agents);
  }
  return [...map].sort(([a], [b]) => a.localeCompare(b)).map(([id, statuses]) => {
    const agents = [...statuses].sort(([a], [b]) => a.localeCompare(b))
      .map(([agent, status]) => ({ agent, status }));
    return { id, agents, total: agents.length, verified: agents.filter(item => item.status === "verified").length };
  });
}

/** Compact matrix when readable; otherwise exactly one row per integration. */
export function renderNativeIntegrationSummary(
  rows: readonly NativeIntegrationRow[],
  out: (line: string) => void,
  options: { width?: number } = {},
): void {
  const groups = groupNativeIntegrations(rows);
  if (!groups.length) return;
  const agents = [...new Set(rows.map(item => item.agent))].sort((a, b) => a.localeCompare(b));
  const width = options.width ?? process.stdout.columns ?? 80;
  const matrix = agents.length <= 3 && width >= Math.max(88, 20 + agents.reduce((sum, agent) => sum + Math.max(14, agent.length), 0));
  out("NATIVE INTEGRATIONS");
  if (matrix) {
    emitDataTable(groups, [
      { header: "INTEGRATION", value: row => row.id },
      ...agents.map(agent => ({ header: agent.toUpperCase(), value: (row: NativeIntegrationGroup) =>
        row.agents.some(item => item.agent === agent)
          ? nativeStatusLabel(row.agents.find(item => item.agent === agent)!.status)
          : "—" })),
    ], out, { width });
  } else {
    emitDataTable(groups, [
      { header: "INTEGRATION", value: row => row.id },
      { header: "VERIFIED AGENTS", value: row => `${row.verified}/${row.total}` },
    ], out, { width });
  }
  const allVerified = groups.filter(group => group.verified === group.total).length;
  out(`${allVerified}/${groups.length} integrations verified for all applicable agents.`);
  out("Native readiness is agent-specific and machine-local; no live verification was performed.");
  out("Details: poimen integration status <integration-id>");
}
