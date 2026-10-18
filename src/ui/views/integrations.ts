import { emitDataTable } from "../data-table.js";
import type { FrameworkContext } from "../../types/index.js";
import { groupNativeIntegrations } from "./integration-summary.js";

interface IntegrationViewRow {
  id: string;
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
      id: connectionId,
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

interface CollapsedIntegrationRow {
  id: string;
  integration: string;
  capability: string;
  selected: string;
  activation: string;
  access: string;
  agents: string;
  verified: string;
}

function collapsedIntegrationRows(ctx: FrameworkContext, project: any, local: any): CollapsedIntegrationRow[] {
  const detail = integrationRows(ctx, project, local);
  const readiness = new Map(groupNativeIntegrations(detail.map(row => ({
    id: row.id, agent: row.agent, status: row.nativeStatus,
  }))).map(row => [row.id, row]));
  const connections = Object.entries<any>(project?.integrations?.connections ?? {});
  const nameCounts = new Map<string, number>();
  for (const [id, policy] of connections) {
    const name = String(policy.display_name ?? id);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  return connections.map(([id, policy]) => {
    const name = String(policy.display_name ?? id);
    const group = readiness.get(id);
    return {
      id,
      integration: (nameCounts.get(name) ?? 0) > 1 ? `${name} (${id})` : name,
      capability: (policy.capabilities ?? []).join(", ") || "Unknown",
      selected: policy.enabled ? "Yes" : "Disabled",
      activation: policy.activation ?? "on-demand",
      access: Object.entries<string>(policy.permissions ?? {})
        .map(([operation, value]) => `${operation}: ${value}`).join(", ") || "Restrictive",
      agents: group?.agents.map(item => item.agent).join(", ") || "None configured",
      verified: group ? `${group.verified}/${group.total}` : "—",
    };
  });
}

export function renderIntegrationsTable(ctx: FrameworkContext, project: any, local: any, out: (line: string) => void): void {
  const rows = collapsedIntegrationRows(ctx, project, local);
  if (!rows.length) {
    out("No integrations selected.");
    out("Add integrations:  poimen integration add");
    return;
  }
  emitDataTable(rows, [
    { header: "INTEGRATION", value: row => row.integration },
    { header: "CAPABILITY", value: row => row.capability },
    { header: "SELECTED", value: row => row.selected },
    { header: "VERIFIED AGENTS", value: row => row.verified },
  ], out);
  out(`${rows.length} selected integration${rows.length === 1 ? "" : "s"}. Native status is per agent, not a shared project status.`);
  out("Details: poimen integration status <integration-id>");
}

export function renderIntegrationReviewTable(ctx: FrameworkContext, project: any, local: any, out: (line: string) => void): void {
  const rows = collapsedIntegrationRows(ctx, project, local);
  if (!rows.length) {
    out("No integrations selected.");
    return;
  }
  emitDataTable(rows, [
    { header: "INTEGRATION", value: row => row.integration },
    { header: "ACTIVATION", value: row => row.activation },
    { header: "ACCESS", value: row => row.access },
    { header: "AGENTS", value: row => row.agents },
    { header: "VERIFIED AGENTS", value: row => row.verified },
  ], out);
}
