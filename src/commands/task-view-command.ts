import type { Deps } from "../types/index.js";
import { checkWorkspace } from "../readiness/workspace-check.js";
import { loadTaskDashboard, renderTaskDashboardHtml, renderTaskDashboardText } from "../reporting/task-dashboard.js";

export function runWorkspaceReadinessCommand(cwd: string, task: string | undefined, json: boolean, deps: Pick<Deps, "out">): number {
  const report = checkWorkspace(cwd, task);
  if (json) deps.out(JSON.stringify(report, null, 2));
  else {
    deps.out(`Workspace Readiness — ${report.overall}`);
    if (report.task_id) deps.out(`Task: ${report.task_id}`);
    deps.out("Repositories");
    for (const repo of report.repositories) deps.out(`  ${repo.id}: ${repo.state}; branch ${repo.branch ?? "unknown"}; ${repo.dirty === null ? "dirty state unknown" : repo.dirty ? "dirty" : "clean"}${repo.isolated_worktree ? "; isolated worktree" : ""}; knowledge ${repo.knowledge}`);
    deps.out("Agents"); for (const agent of report.agents) deps.out(`  ${agent.id}: ${agent.state}`);
    deps.out("Integrations"); for (const integration of report.integrations) deps.out(`  ${integration.capability}: ${integration.state}`);
    deps.out(`Task state: ${report.task_state.active.length ? report.task_state.active.join(", ") : "no active task"}; auto ${report.task_state.auto_status ?? "not requested"}; runtime ${report.task_state.runtime}`);
    if (report.blockers.length) { deps.out("Blocking"); for (const blocker of report.blockers) deps.out(`  ${blocker}`); }
    if (report.warnings.length) { deps.out("Warnings"); for (const warning of report.warnings) deps.out(`  ${warning}`); }
    deps.out("Read-only: no task state or dirty-worktree resolution was changed.");
  }
  return report.overall === "BLOCKED" ? 1 : 0;
}

export function runTaskDashboardCommand(cwd: string, task: string, format: "text" | "json" | "html", deps: Pick<Deps, "out">): number {
  const report = loadTaskDashboard(cwd, task);
  deps.out(format === "json" ? JSON.stringify(report, null, 2) : format === "html" ? renderTaskDashboardHtml(report) : renderTaskDashboardText(report));
  return 0;
}
