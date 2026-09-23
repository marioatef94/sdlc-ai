import type { FrameworkContext } from "../../types/index.js";
import type { NamespaceContext } from "../../framework/namespace.js";
import { emitDataTable } from "../data-table.js";
import { createTerminalPresentation } from "../terminal.js";
import { nativeWorkspaceKnowledgeCommand } from "../native-handoff.js";

/**
 * The one recommended-next-action block after configuration completes.
 * Model cells come from the actual machine-local mappings — a verified
 * (user-attested) mapping shows its model ID; anything else is reported
 * honestly as pending or not configured.
 */
interface NextStepRow {
  agent: string;
  command: string;
}

export interface NextStepOptions {
  /** "registered" recommends `repo --id …`; "here" recommends `--here`. */
  target?: "registered" | "here";
  repoId?: string;
}

export function renderNextStep(
  ctx: FrameworkContext,
  ns: NamespaceContext,
  project: any,
  local: any,
  out: (line: string) => void,
  options: NextStepOptions = {},
): void {
  const terminal = createTerminalPresentation();
  const target = options.target ?? (options.repoId ? "registered" : "here");
  const rows: NextStepRow[] = Object.entries<any>(project?.ai_agents ?? {}).flatMap(([id, policy]) => {
    if (!policy?.enabled || ctx.adapterCatalog[id]?.release_support !== "beta") return [];
    const base = nativeWorkspaceKnowledgeCommand(ctx, ns, id, target);
    if (!base) return [];
    return [{
      agent: String(ctx.adapterCatalog[id]?.product ?? id),
      command: `${base.replace("<repo-id>", options.repoId ?? "<repo-id>")} --scan full`,
    }];
  });
  out("Repo knowledge has not been initialized.");
  out("");
  out(terminal.heading("nextAction"));
  out("Establish repo knowledge from an enabled AI coding agent:");
  out("");
  emitDataTable(rows, [
    { header: "AI CODING AGENT", value: (row) => row.agent },
    { header: "COMMAND", value: (row) => row.command },
  ], out, { width: Math.max(process.stdout.columns ?? 0, 120), maxCellWidth: 72 });
  out("");
  out("Poimen does not start this step automatically.");
}
