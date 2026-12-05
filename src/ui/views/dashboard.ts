import type { FrameworkContext } from "../../types/index.js";
import type { NamespaceContext } from "../../framework/namespace.js";
import type { ScopeIdentity } from "../../config/scope.js";
import { renderAgentsTable, type AgentViewRow } from "./agents.js";
import { renderIntegrationsTable } from "./integrations.js";
import { renderModelsTable } from "./models.js";
import type { PoimenReadiness } from "../../readiness/resolver.js";
import { renderReadinessSummary } from "./status.js";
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
  readiness?: PoimenReadiness;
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

  const agentRows: AgentViewRow[] = Object.entries<any>(project.ai_agents ?? {}).filter(([id]) => ctx.adapterCatalog[id]?.release_support === "beta").map(([id, value]) => {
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
  renderIntegrationsTable(ctx, project, local, out);

  out("");
  out("Model mappings");
  renderModelsTable(ctx, project, local, out);

  out("");
  out("Technology profiles");
  const enabledProfiles = project.profiles?.enabled ?? [];
  if (enabledProfiles.length) for (const profile of enabledProfiles) out(`  ${profile}   Active (advisory)`);
  else out("No technology profiles active.");

  if (model.readiness) { out(""); renderReadinessSummary(model.readiness, out); }

  out("");
  out("Configuration health");
  const warnings: string[] = [];
  for (const [id, policy] of Object.entries<any>(project.ai_agents ?? {}).filter(([id]) => ctx.adapterCatalog[id]?.release_support === "beta")) {
    if (policy?.enabled && !local.agents?.[id]?.available) warnings.push(`Enabled agent ${id} is unavailable on this machine.`);
  }
  for (const repo of project.workspace?.repos ?? []) {
    if (!local.repo_connections?.[repo.id]?.path) warnings.push(`Registered repository ${repo.id} has no machine-local binding.`);
  }
  if (warnings.length) for (const warning of warnings) out(`  WARN  ${warning}`);
  else out("  No dashboard warnings. Run poimen config validate for full integrity checks.");

  out("");
  out("Manage");
  const commands: Array<[string, string]> = [];
  if (identity?.mode === "workspace") {
    commands.push(["poimen repo ...", "Manage registered workspace repositories"]);
  }
  commands.push(["poimen agent ...", "Manage coding agents"]);
  commands.push(["poimen integration ...", "Manage integration intent and readiness"]);
  commands.push(["poimen model ...", "Configure machine-local model mappings"]);
  commands.push(["poimen profile ...", "Manage technology profiles"]);
  commands.push(["poimen config validate", "Validate persisted configuration"]);
  keyValues(commands, out);
}
