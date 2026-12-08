import type { FrameworkContext } from "../../types/index.js";
import { emitDataTable } from "../data-table.js";
import { modelMappingWarning } from "../../adapters/registry.js";
import { capabilityProfiles, assertModelIdentifier } from "../../models/configuration.js";

/**
 * Machine-local model mappings. Configured values stay visible even before
 * verification, and verification is labeled honestly: mappings are attested
 * by the user, not probed by Poimen, so "Verified (attested)" — never a bare
 * evidence claim.
 */
export interface ModelViewRow {
  agentId: string;
  agent: string;
  capability: string;
  model: string;
  status: string;
}

export function modelRows(ctx: FrameworkContext, project: any, local: any): ModelViewRow[] {
  return Object.entries<any>(project?.ai_agents ?? {}).flatMap(([id, policy]) => {
    if (!policy?.enabled || ctx.adapterCatalog[id]?.release_support !== "beta") return [];
    const agent = String(ctx.adapterCatalog[id]?.product ?? id);
    const state = local?.agents?.[id] ?? {};
    return capabilityProfiles.map(capability => ({
      agentId: id,
      agent,
      capability,
      model: safeModelDisplay(state.model_mapping?.[capability]),
      status: !state.model_mapping?.[capability] ? "Not configured" : state.model_mapping_verification?.[capability]?.status === "passed" && state.model_mapping_verification?.[capability]?.verified_at
        ? "Verified (attested)"
        : state.model_mapping_verification?.[capability]?.status === "failed" ? "Verification failed" : "Pending (unverified)",
    }));
  });
}

export function renderModelsTable(ctx: FrameworkContext, project: any, local: any, out: (line: string) => void): void {
  const rows = modelRows(ctx, project, local);
  if (rows.every((row) => row.status === "Not configured")) {
    out("No model mappings configured.");
    out("Optional: map capability profiles to models with:  poimen model set");
    out("Coding agent = execution/tool environment; model = reasoning engine used by that agent.");
  }
  const columns = [
    { header: "AI CODING AGENT", value: (row: ModelViewRow) => row.agent },
    { header: "CAPABILITY", value: (row: ModelViewRow) => row.capability },
    { header: "MODEL", value: (row: ModelViewRow) => row.model },
    { header: "STATUS", value: (row: ModelViewRow) => row.status },
  ];
  const widths = columns.map(column => Math.max(column.header.length, ...rows.map(row => column.value(row).length)));
  emitDataTable(rows, columns, out, {
    narrowAt: widths.reduce((sum, width) => sum + width, 0) + (columns.length - 1) * 4,
    maxCellWidth: Math.max(...widths),
  });
  for (const [id, policy] of Object.entries<any>(project?.ai_agents ?? {})) {
    if (!policy?.enabled) continue;
    const values = new Set(capabilityProfiles.map(capability => safeModelDisplay(local?.agents?.[id]?.model_mapping?.[capability])));
    for (const value of values) {
      const warning = value === "—" || value === "Invalid configured ID" ? undefined : modelMappingWarning(id, value);
      if (warning) out(warning);
    }
  }
}

export function safeModelDisplay(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value !== "string") return "Invalid configured ID";
  try { assertModelIdentifier(value); return value.trim(); } catch { return "Invalid configured ID"; }
}

const STATUS_CODES: Record<string, string> = {
  "Not configured": "not-configured",
  "Verified (attested)": "verified-attested",
  "Verification failed": "verification-failed",
  "Pending (unverified)": "pending",
};

/** `model list --json` rows. A value that is not a safe model identifier is never echoed. */
export function modelDocument(ctx: FrameworkContext, project: any, local: any) {
  return modelRows(ctx, project, local).map((row) => {
    const invalid = row.model === "Invalid configured ID";
    const model = invalid || row.model === "—" ? null : row.model;
    return {
      agent_id: row.agentId, agent: row.agent, capability: row.capability, model,
      status: invalid ? "invalid-identifier" : STATUS_CODES[row.status] ?? "pending",
      warning: (model ? modelMappingWarning(row.agentId, model) : undefined) ?? null,
    };
  });
}
