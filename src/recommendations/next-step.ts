import type { FrameworkContext } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { nativeInitCommand } from "../ui/native-handoff.js";

export interface NextStepOption {
  agent: string;
  agentId: string;
  capability: string;
  resolvedModel: string;
  reason: string;
  command: string;
}

export function recommendInitialization(
  ctx: FrameworkContext,
  ns: NamespaceContext,
  project: any,
  local: any,
  repoId?: string,
  capability = "frontier-long-horizon",
): NextStepOption[] {
  return Object.entries<any>(project.ai_agents ?? {}).flatMap(([id, policy]) => {
    if (!policy?.enabled) return [];
    const state = local.agents?.[id] ?? {};
    const mapping = state.model_mapping_verification?.[capability]?.status === "passed"
      ? state.model_mapping?.[capability]
      : undefined;
    const base = nativeInitCommand(ctx, ns, id, repoId ? "registered" : "here");
    if (!base) return [];
    return [{
      agent: String(ctx.adapterCatalog[id]?.product ?? id),
      agentId: id,
      capability,
      resolvedModel: mapping || "Unavailable",
      reason: repoId ? "Full-repo architectural and evidence analysis" : "Initialize the current repo",
      command: `${base.replace("<repo-id>", repoId ?? "<repo-id>")} --scan full`,
    }];
  });
}
