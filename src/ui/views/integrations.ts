import { emitDataTable } from "../data-table.js";
import type { FrameworkContext } from "../../types/index.js";

interface IntegrationViewRow {
  integration: string;
  capability: string;
  selected: string;
  nativeStatus: string;
  agent: string;
  activation: string;
  access: string;
}

export function integrationRows(ctx: FrameworkContext, project: any, local: any): IntegrationViewRow[] {
  return Object.entries<any>(project?.integrations?.connections ?? {}).flatMap(([connectionId, policy]) => {
    const agents = (policy.allowed_agents ?? []).filter((agent: string) => ctx.adapterCatalog[agent]?.release_support === "beta");
    if (!agents.length) return [];
    return agents.map((agent: string) => ({
      integration: policy.display_name ?? connectionId,
      capability: (policy.capabilities ?? []).join(", ") || "Unknown",
      selected: policy.enabled ? "Yes" : "Disabled",
      nativeStatus: local?.integration_readiness?.[connectionId]?.agents?.[agent]?.status ?? "pending",
      agent,
      activation: policy.activation ?? "on-demand",
      access: Object.entries<string>(policy.permissions ?? {})
        .map(([operation, value]) => `${operation}: ${value}`).join(", ") || "Restrictive",
    }));
  });
}

export function renderIntegrationsTable(ctx: FrameworkContext, project: any, local: any, out: (line: string) => void): void {
  const rows = integrationRows(ctx, project, local);
  if (!rows.length) {
    out("No integrations selected.");
    out("Add integrations:  poimen integration add");
    return;
  }
  emitDataTable(rows, [
    { header: "INTEGRATION", value: (row) => row.integration },
    { header: "CAPABILITY", value: (row) => row.capability },
    { header: "SELECTED", value: (row) => row.selected },
    { header: "NATIVE STATUS", value: (row) => row.nativeStatus },
  ], out);
  const total = Object.keys(project?.integrations?.connections ?? {}).length;
  out(`${total} integration${total === 1 ? "" : "s"}.`);
}

export function renderIntegrationReviewTable(ctx: FrameworkContext, project: any, local: any, out: (line: string) => void): void {
  const rows = integrationRows(ctx, project, local);
  emitDataTable(rows, [
    { header: "INTEGRATION", value: (row) => row.integration },
    { header: "ACTIVATION", value: (row) => row.activation },
    { header: "ACCESS", value: (row) => row.access },
    { header: "AGENTS", value: (row) => row.agent },
    { header: "STATUS", value: (row) => row.nativeStatus },
  ], out);
}
