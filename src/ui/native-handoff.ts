import type { FrameworkContext } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { renderTokens } from "../framework/paths.js";
import { emitDataTable } from "./data-table.js";

export interface NativeHandoff {
  agent: string;
  command: string;
  status: string;
}

export function nativeWorkspaceKnowledgeCommand(
  ctx: FrameworkContext,
  ns: NamespaceContext,
  agentId: string,
  target: "registered" | "here" = "registered",
): string | undefined {
  const adapter = ctx.adapterCatalog[agentId];
  const template = typeof adapter?.workspace_knowledge_handoff_template === "string"
    ? adapter.workspace_knowledge_handoff_template
    : undefined;
  if (!template) return undefined;
  const skillName = `${ns.skillPrefix}-workspace-knowledge`;
  const targetArgs = target === "registered" ? "repo --id <repo-id>" : "--here";
  return renderTokens(template, ns, `adapter ${agentId} native workspace-knowledge handoff`)
    .replace("<skill-name>", skillName)
    .replace("<target-args>", targetArgs);
}

export function nativeConfigCommand(
  ctx: FrameworkContext,
  ns: NamespaceContext,
  agentId: string,
): string | undefined {
  const invocation = (ctx.adapterCatalog[agentId] as any)?.integration_workflow?.invocation;
  if (typeof invocation !== "string") return undefined;
  return renderTokens(invocation, ns, `adapter ${agentId} native integration handoff`);
}

export function renderNativeHandoff(
  ctx: FrameworkContext,
  ns: NamespaceContext,
  agentIds: readonly string[],
  out: (line: string) => void,
): void {
  const rows: NativeHandoff[] = agentIds.map((id) => {
    const baseCommand = nativeWorkspaceKnowledgeCommand(ctx, ns, id);
    const command = baseCommand ? `${baseCommand} --scan full` : undefined;
    return {
      agent: String(ctx.adapterCatalog[id]?.product ?? id),
      command: command ?? "—",
      status: command ? "Available" : "Unavailable",
    };
  });
  emitDataTable(rows, [
    { header: "AI CODING AGENT", value: (row) => row.agent },
    { header: "COMMAND", value: (row) => row.command },
    { header: "STATUS", value: (row) => row.status },
  ], out, { width: Math.max(process.stdout.columns ?? 0, 140), maxCellWidth: 72 });
}
