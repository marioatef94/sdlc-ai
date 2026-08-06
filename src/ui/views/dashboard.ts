import type { FrameworkContext } from "../../types/index.js";
import type { NamespaceContext } from "../../framework/namespace.js";
import type { ScopeIdentity } from "../../config/scope.js";
import { renderAgentsTable, type AgentViewRow } from "./agents.js";
import { renderIntegrationsTable } from "./integrations.js";
import { renderModelsTable } from "./models.js";
import { renderNextStep } from "./next-step.js";
import { renderReposSection } from "./repos.js";
import { createTerminalPresentation } from "../terminal.js";

export interface DashboardModel {
  ctx: FrameworkContext;
  ns: NamespaceContext;
  identity?: ScopeIdentity;
  project: any;
  local: any;
  /** Whether the committed knowledge tree exists — a filesystem fact, checked by the caller. */
  knowledgeInitialized: boolean;
}

function keyValues(pairs: Array<[string, string]>, out: (line: string) => void): void {
  const width = Math.max(...pairs.map(([label]) => label.length));
  for (const [label, value] of pairs) out(`  ${label.padEnd(width)}   ${value}`);
}

export function renderDashboard(model: DashboardModel, out: (line: string) => void): void {
  const { ctx, ns, identity, project, local } = model;
  const terminal = createTerminalPresentation();
  out("Poimen configuration");
  out("");
  out("Identity");
  const pairs: Array<[string, string]> = [
    ["Mode", identity?.mode === "workspace" ? "Workspace" : "Standalone"],
    ["Repo ID", identity?.repoId ?? "—"],
  ];
  if (identity?.mode === "workspace") {
    pairs.push(["Workspace ID", identity.workspaceId ?? "—"]);
    pairs.push(["Role", identity.workspaceRole === "root" ? "Control repo" : "Workspace member"]);
  }
  pairs.push(["Namespace", ns.id]);
  pairs.push(["Context strategy", project.context?.mode ?? "knowledge-aware"]);
  keyValues(pairs, out);

  const agentRows: AgentViewRow[] = Object.entries<any>(project.ai_agents ?? {}).map(([id, value]) => {
    const state = local.agents?.[id] ?? {};
    return {
      product: String(ctx.adapterCatalog[id]?.product ?? id),
      enabled: Boolean(value?.enabled),
      available: Boolean(state.available),
      verificationStatus: state.verification_status,
    };
  });
  out("");
  renderAgentsTable(agentRows, out);

  out("");
  out(terminal.heading("repos"));
  const repos = project.workspace?.repos ?? [];
  if (identity?.mode !== "workspace") {
    out("No repos registered. A standalone repo manages only itself.");
  } else {
    renderReposSection(repos, local, out);
  }

  out("");
  out(terminal.heading("integrations"));
  renderIntegrationsTable(project, local, out);

  out("");
  out("Model mappings");
  renderModelsTable(ctx, project, local, out);

  if (!model.knowledgeInitialized) {
    out("");
    renderNextStep(ctx, ns, project, local, out, {
      target: identity?.mode === "workspace" && identity.workspaceRole === "root" ? "registered" : "here",
    });
  }

  out("");
  out("Manage");
  const commands: Array<[string, string]> = [];
  if (identity?.mode === "workspace") {
    commands.push(["poimen config --manage-repos", "Register or edit workspace repos"]);
  }
  commands.push(["poimen config --integration", "Add, edit, or verify integrations"]);
  commands.push(["poimen config --manage-models", "Configure model mappings"]);
  commands.push(["poimen config --context-strategy <value>", "Set knowledge-aware or cost-optimized"]);
  keyValues(commands, out);
}
