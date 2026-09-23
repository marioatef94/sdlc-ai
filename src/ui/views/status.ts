import type { PoimenReadiness } from "../../readiness/resolver.js";
import { emitDataTable } from "../data-table.js";

export function renderPoimenStatus(report: PoimenReadiness, out: (line: string) => void): void {
  out("Poimen status");
  out(`Repository   ${report.root}`);
  if (report.identity) {
    out(`Mode         ${report.identity.mode === "workspace" ? "Workspace" : "Standalone"}`);
    out(`Namespace    ${report.ns?.id ?? "—"}`);
  }

  out("");
  out("REQUIRED / BLOCKERS");
  if (!report.blockers.length) out("  None — required readiness is satisfied for the recommended next action.");
  else for (const blocker of report.blockers) out(`  BLOCKED  ${blocker}`);

  out("");
  out("OPTIONAL");
  out(`  Model mappings   ${report.optional.modelMappings}`);
  out(`  Integrations     ${report.optional.integrations}`);
  out(`  Profiles         ${report.optional.profiles}`);
  out(`  Skills           ${report.optional.skills}`);
  out(`  Context strategy ${report.optional.contextStrategy}`);

  if (report.integrationReadiness.length) {
    out("");
    out("NATIVE INTEGRATIONS (PER AGENT)");
    emitDataTable(report.integrationReadiness, [
      { header: "INTEGRATION", value: (row) => row.id },
      { header: "AI CODING AGENT", value: (row) => row.agent },
      { header: "NATIVE STATUS", value: (row) => title(row.status) },
    ], out);
    out("Project intent is shared; native configuration, authentication, and readiness are agent-specific and machine-local.");
  }

  if (report.repositories.length) {
    out("");
    out("KNOWLEDGE / REPOSITORIES");
    emitDataTable(report.repositories.map((repo) => ({
      repo: repo.id,
      registration: repo.registration === "ready" ? "Ready" : "Disabled",
      local: repo.binding === "not-applicable" ? "Current repo" : title(repo.binding),
      knowledge: repo.knowledgeLabel,
      coverage: repo.coverage ?? "—",
    })), [
      { header: "REPOSITORY", value: (row) => row.repo },
      { header: "REGISTRATION", value: (row) => row.registration },
      { header: "LOCAL", value: (row) => row.local },
      { header: "KNOWLEDGE", value: (row) => row.knowledge },
      { header: "COVERAGE", value: (row) => row.coverage },
    ], out, { width: Math.max(process.stdout.columns ?? 0, 120), maxCellWidth: 56 });
    for (const repo of report.repositories.filter((item) => item.detail)) out(`  ${repo.id}: ${repo.detail}`);
  }

  out("");
  out("CURRENT TASK");
  if (!report.activeTasks.length) out("  None");
  else for (const task of report.activeTasks) {
    out(`  ${task.id}   Mode: ${title(task.mode)}   Phase: ${title(task.phase)}   Auto: ${title(task.autoStatus)}   Disposition: ${title(task.disposition)}`);
    if (task.pauseReason) out(`  Reason: ${task.pauseReason}`);
  }

  out("");
  out("NEXT ACTION");
  out(`  ${report.next.title}`);
  out(`  ${report.next.detail}`);
  if (report.next.warning) out(`  WARNING: ${report.next.warning}`);
  if (report.next.commands.length) {
    out("");
    emitDataTable(report.next.commands.map((command) => ({
      context: command.agentId === "terminal" ? "TERMINAL" : command.agent.toUpperCase(),
      command: command.command,
    })), [
      { header: "EXECUTION CONTEXT", value: (row) => row.context },
      { header: "COMMAND", value: (row) => row.command },
    ], out, { width: Math.max(process.stdout.columns ?? 0, 120), maxCellWidth: 84 });
  }
  if (report.next.kind === "workspace-knowledge" && report.next.commands.length > 1) out("Run one Workspace Knowledge command, not all of them.");
  out("");
  out("Read-only: no files, evidence, integrations, models, agents, knowledge, or lifecycle state were changed.");
}

export function renderReadinessSummary(report: PoimenReadiness, out: (line: string) => void): void {
  out("Readiness and next action");
  if (report.blockers.length) for (const blocker of report.blockers) out(`  BLOCKED  ${blocker}`);
  else out("  Required readiness   Ready");
  out("  Optional — enhancements");
  out(`  Model mappings      ${report.optional.modelMappings}`);
  out(`  Integrations        ${report.optional.integrations}`);
  out("");
  out(`  NEXT   ${report.next.title}`);
  out(`         ${report.next.detail}`);
  for (const command of report.next.commands) out(`  ${command.agentId === "terminal" ? "TERMINAL" : command.agent.toUpperCase()}   ${command.command}`);
  if (report.next.kind === "workspace-knowledge" && report.next.commands.length > 1) out("  Run one Workspace Knowledge command, not all of them.");
  out("  Unsure later? Run: poimen status");
}

function title(value: string): string {
  return value.split("-").map((part) => part ? `${part[0]!.toUpperCase()}${part.slice(1)}` : part).join(" ");
}
