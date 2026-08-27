import type { FrameworkContext } from "../../types/index.js";
import { emitDataTable } from "../data-table.js";

/**
 * Machine-local model mappings. Configured values stay visible even before
 * verification, and verification is labeled honestly: mappings are attested
 * by the user, not probed by Poimen, so "Verified (attested)" — never a bare
 * evidence claim.
 */
interface ModelViewRow {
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
    const mappings = Object.entries<string>(state.model_mapping ?? {});
    if (mappings.length === 0) {
      return [{ agent, capability: "—", model: "—", status: "Not configured" }];
    }
    return mappings.map(([capability, model]) => ({
      agent,
      capability,
      model,
      status: state.model_mapping_verification?.[capability]?.status === "passed"
        ? "Verified (attested)"
        : "Pending",
    }));
  });
}

export function renderModelsTable(ctx: FrameworkContext, project: any, local: any, out: (line: string) => void): void {
  const rows = modelRows(ctx, project, local);
  if (rows.every((row) => row.status === "Not configured")) {
    out("No model mappings configured.");
    out("Optional: map capability profiles to models with:  poimen model set");
    out("Coding agent = execution/tool environment; model = reasoning engine used by that agent.");
    return;
  }
  emitDataTable(rows, [
    { header: "AI CODING AGENT", value: (row) => row.agent },
    { header: "CAPABILITY", value: (row) => row.capability },
    { header: "MODEL", value: (row) => row.model },
    { header: "STATUS", value: (row) => row.status },
  ], out);
}
