import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { describeAdoption, listAdoptionSummaries, type AdoptionSummary } from "../knowledge/adoption.js";
import { resolvePoimenReadiness, type PoimenReadiness } from "../readiness/resolver.js";
import type { Deps } from "../types/index.js";
import { emitJson } from "../ui/json-output.js";
import { renderPoimenStatus } from "../ui/views/status.js";

export function runStatusCommand(cwd: string, deps: Pick<Deps, "out">, json = false): number {
  const report = resolvePoimenReadiness(cwd);
  if (!json) renderPoimenStatus(report, deps.out);
  const discovery = discoverNamespace(path.resolve(cwd));
  const adopted = discovery.status === "configured" ? listAdoptionSummaries(path.resolve(cwd), discovery.ns.projectDir) : [];
  if (json) {
    emitJson(deps.out, statusDocument(report, adopted));
  } else if (adopted.length) {
    deps.out("");
    deps.out("ADOPTED DOCUMENTATION");
    for (const summary of adopted) deps.out(`  ${describeAdoption(summary)}`);
  }
  return 0;
}

/** Facts only: no rendered labels, and never the raw project or machine-local documents. */
function statusDocument(report: PoimenReadiness, adopted: AdoptionSummary[]) {
  return {
    configured: report.configured,
    ready: report.blockers.length === 0,
    root: report.root,
    namespace: report.ns?.id ?? null,
    mode: report.identity?.mode ?? null,
    configuration: report.configuration,
    blockers: report.blockers,
    agents: report.enabledAgents,
    integrations: report.integrationReadiness,
    repositories: report.repositories.map((repo) => ({
      id: repo.id, registration: repo.registration, binding: repo.binding, binding_path: repo.bindingPath ?? null,
      knowledge: repo.knowledge, coverage: repo.coverage ?? null, detail: repo.detail ?? null,
    })),
    active_tasks: report.activeTasks.map((task) => ({
      id: task.id, mode: task.mode, phase: task.phase, disposition: task.disposition,
      auto_status: task.autoStatus, pause_reason: task.pauseReason ?? null,
    })),
    adopted_documentation: adopted,
    next: {
      kind: report.next.kind, title: report.next.title, detail: report.next.detail, surface: report.next.surface,
      warning: report.next.warning ?? null,
      commands: report.next.commands.map((command) => ({ agent_id: command.agentId, agent: command.agent, command: command.command })),
    },
  };
}
