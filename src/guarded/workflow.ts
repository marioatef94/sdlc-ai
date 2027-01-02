import { loadFramework } from "../config/framework-loader.js";
import { assessGoalSuitability, assertGoalStatusTransition, type GoalContract, parseGoalArtifact, validateGoalSemantics, type GoalResult, type GoalStatus } from "../goal/execution.js";
import { DELIVERY_PHASES, validateSelection } from "../lifecycle/selection.js";
import { hasReasonedTasksSkip, isAiIdentity, isTaskTerminal } from "../lifecycle/task-closure.js";
import { readBoundedText, resolveManagedPath } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { sha256 } from "../utils/hashing.js";
import { configuredProject, type Installation, type writeWorkflows } from "./policy.js";
import { checkPath } from "./publication.js";

type Workflow = typeof writeWorkflows[number];
interface Turn { agent: string; task?: string; goal?: string; edit?: boolean }
interface Budget { fix_cycles_used: number; max_fix_cycles: number; max_duration_minutes: number }
interface HistoryEntry { status: GoalStatus; at: string; reason: string }

// Session grants cover whole subtrees. General globs cannot safely be widened
// to prefixes. Only literal paths and a trailing recursive wildcard qualify.
function prefix(area: string) {
  const path = area.replace(/^\.\//, "").replace(/\/(?:\*\*)?$/, "");
  if (path !== ".") checkPath(path);
  if (/[*?\[\]{}!]/.test(path)) throw new Error("Guarded scope requires literal paths or directory prefixes.");
  return path;
}

function covered(scope: string[], includes: string[], excludes: string[] = []) {
  const allow = includes.map(prefix);
  const deny = excludes.map(prefix);
  const inside = (path: string, area: string) => area === "." || path === area || path.startsWith(area + "/");
  return scope.length > 0 && scope.every(path => {
    if (path !== ".") checkPath(path);
    return allow.some(area => inside(path, area)) && !deny.some(area => inside(path, area) || inside(area, path));
  });
}

function assertGoalBudget(budget: Budget, history: HistoryEntry[], policy: Partial<Budget>) {
  const cycles = Math.min(budget.max_fix_cycles, policy.max_fix_cycles ?? budget.max_fix_cycles);
  const minutes = Math.min(budget.max_duration_minutes, policy.max_duration_minutes ?? budget.max_duration_minutes);
  const now = Date.now();
  const starts = history.filter(entry => entry.status === "in_progress").map(entry => Date.parse(entry.at));
  const blockers = new Map<string, number>();
  let previous: HistoryEntry | undefined;
  for (const entry of history) {
    if (previous) {
      if (Date.parse(previous.at) > Date.parse(entry.at)) throw new Error("Goal history is out of order.");
      if (previous.status !== entry.status) assertGoalStatusTransition(previous.status, entry.status);
    }
    previous = entry;
    if (entry.status !== "blocked") continue;
    const reason = entry.reason.trim().toLowerCase();
    blockers.set(reason, (blockers.get(reason) ?? 0) + 1);
  }
  if (previous && previous.status !== "in_progress") {
    throw new Error("Goal history contradicts the in-progress status. Reconcile the Goal before launching.");
  }
  // Resuming must not silently restart the clock or reset a smaller project limit.
  if (!(budget.fix_cycles_used < cycles) || !starts.length || starts.some(at => !(at <= now && now - at < minutes * 60_000)) ||
      [...blockers.values()].some(count => count >= 3)) {
    throw new Error("Goal budget exhausted or missing an in-progress start time.");
  }
}

export function assessGoalContract(goal: GoalContract) {
  const checks = [goal.original_request, ...goal.completion_criteria.flatMap(c => [c.criterion, c.validation]),
    ...(goal.validation_expectations as string[])];
  const scope = goal.scope as { includes: string[] };
  const evidence = [...checks, ...scope.includes].join(" ").replace(/\s+/g, " ");
  const assessment = assessGoalSuitability({
    request: goal.original_request,
    externalWrite: checks.some(request => assessGoalSuitability({ request: request.replace(/\s+/g, " ") }).suitability === "prohibited"),
    credentialsChange: /\b(change|rotate|replace|reset)\b.*\b(credentials?|secrets?|passwords?|api keys?)\b/i.test(evidence),
    authRedesign: /\b(redesign|rewrite)\b.*\b(auth|authentication|authorization)\b/i.test(evidence),
    materialArchitectureChange: /\b(architectural overhaul|redesign architecture|breaking change|database migration|production infrastructure)\b/i.test(evidence),
  }, goal.risk);
  return { assessment, evidence };
}

/** Validate the persisted contract independently of any proposed session grant. */
export function assertRunningGoal(id: string, goal: GoalContract, result: GoalResult, catalogHash: string, policy: Partial<Budget>) {
  validateGoalSemantics(goal);
  const paths = goal.scope as { includes: string[]; excludes: string[] };
  for (const path of [...paths.includes, ...paths.excludes]) prefix(path);
  const rules = goal.selected_guardrails as { catalog_hash: string; unsatisfied: string[] };
  if (goal.id !== id || goal.dry_run || goal.status !== "in_progress" || goal.suitability !== "eligible" ||
    !["low", "medium"].includes(goal.risk) ||
    (goal.human_clarifications as {status:string}[]).some(q => q.status === "open") ||
    rules.unsatisfied.length || rules.catalog_hash !== catalogHash || assessGoalContract(goal).assessment.suitability !== "eligible") {
    throw new Error("Goal eligibility, state or path scope does not permit this session.");
  }
  assertGoalBudget(goal.budget as Budget, goal.history as HistoryEntry[], policy);
  if (result.goal_id !== id || result.final_status !== "in_progress" || result.budget_stop_reason ||
      result.stop_reason || result.unsatisfied_guardrails.length || result.scope_expanded || result.external_actions_performed.length) {
    throw new Error("Reconcile the Goal result before continuing.");
  }
  return paths;
}

/** Bind the two records to the template's current sections. Headings in
 * examples and comments cannot supply approval. Readiness uses a fenced
 * STATUS block in the shipped template, whereas the Plan gate is a list. */
function assertPlanEvidence(markdown: string, readiness: string, decision: string) {
  const invalid = () => new Error("Reconcile plan approval and independent readiness validation first.");
  const found = new Set<string>();
  const statuses: string[] = [];
  const decisions: string[] = [];
  let section = "";
  let fence = "";
  const visible = markdown.replace(/<!--[\s\S]*?-->/g, "");
  if (visible.includes("<!--")) throw invalid();
  for (const line of visible.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && line.trim() === marker) fence = "";
      continue;
    }
    const heading = !fence && /^ {0,3}#{1,6}\s+(.+)$/.exec(line);
    if (heading) {
      section = "";
      const name = heading[1]!.trim().toLowerCase().replace(/\s+#+$/, "").replace(/\s+\(m(?:\s+[^)]*)?\)$/, "");
      if (/^##\s/.test(line.trimStart()) && ["readiness validation", "plan gate"].includes(name)) {
        if (found.has(name)) throw invalid();
        found.add(name);
        section = name;
      }
      continue;
    }
    if (section === "readiness validation") {
      const status = /^\s*(?:[-*+]\s+)?STATUS\s*:(.*)$/i.exec(line);
      if (status) statuses.push(status[1]!.trim().toLowerCase());
    } else if (section === "plan gate" && !fence) {
      const record = /^ {0,3}(?:[-*+]\s+)?Decision\s*:(.*)$/i.exec(line);
      if (record) decisions.push(record[1]!.trim().toLowerCase());
    }
  }
  const outcome = statuses[0] === "pass" ? "passed" : statuses[0];
  if (fence || statuses.length !== 1 || !["passed", "conditionally-passed"].includes(readiness) ||
      outcome !== readiness || decisions.length !== 1 || decisions[0] !== decision) throw invalid();
}

export function workflowContext(location: Installation, workflow: Workflow, args: Turn, scope: string[]) {
  if ((workflow === "testing" || workflow === "standalone-test") && args.edit) {
    throw new Error("Testing cannot write application code or durable tests.");
  }
  const lifecycle = workflow === "implementation" || workflow === "testing";
  if (lifecycle !== !!args.task || (workflow === "goal") !== !!args.goal) {
    throw new Error("Use --task only and always for implementation/testing, and --goal only and always for Goal.");
  }
  if (!location.configured) {
    if (workflow !== "iterate") throw new Error("This workflow requires a configured project.");
    return "";
  }
  const file = (path: string) => resolveManagedPath(location.root, path);
  const text = (path: string) => readBoundedText(file(path), 65536, path, { noFollow: true });
  const projectDir = location.ns.projectDir;
  const { project, repo } = configuredProject(location);
  if (project.ai_agents?.[args.agent]?.enabled !== true) throw new Error("Agent disabled by project policy.");
  if (workflow === "iterate" || workflow === "standalone-test") return "";
  const framework = loadFramework();
  const schemas = new SchemaValidator(framework);
  if (workflow === "goal") {
    if (project.goal?.enabled === false || !/^GOAL-\d{4}-\d{3}$/.test(args.goal!)) throw new Error("Supply an enabled Goal ID.");
    const markdown = text(projectDir + "/goals/" + args.goal + "/goal.md");
    const goal = parseGoalArtifact(markdown);
    schemas.assertValid("goal.schema.json", goal, "Guarded Goal");
    const report = text(projectDir + "/goals/" + args.goal + "/result.md");
    const result = parseGoalArtifact(report) as unknown as GoalResult;
    schemas.assertValid("goal-result.schema.json", result, "Guarded Goal result");
    const paths = assertRunningGoal(args.goal!, goal, result, framework.guardrailCatalog.catalogHash, project.goal ?? {});
    if (!covered(scope, paths.includes, paths.excludes)) throw new Error("Goal eligibility does not cover this session scope.");
    return [markdown, sha256(report)].join("\n");
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(args.task!)) throw new Error("Invalid task ID.");
  const dir = location.ns.tasksDir + "/" + args.task + "/";
  const task = readBoundedYaml(file(dir + "manifest.yaml"));
  schemas.assertValid("task-manifest.schema.json", task, "Guarded task");
  const { lifecycle: state, phases, approvals } = task;
  const auto = state.execution_mode === "auto";
  const selected = validateSelection(state.workflow_selection?.selected ?? DELIVERY_PHASES);
  const status = state.workflow_selection?.status;
  const matches = task.repos.affected.filter((r: { name: string }) => r.name === repo);
  const affected = matches[0];
  if (task.task.id !== args.task || isTaskTerminal(task) || state.current_phase !== workflow ||
    !selected.includes(workflow) || phases[workflow] !== "pending" ||
    (status && !["pending", "in-progress"].includes(status[workflow])) ||
    (auto && (state.auto_run?.status !== "running" || !state.auto_run.authorized_by?.trim() ||
      isAiIdentity(state.auto_run.authorized_by) || isAiIdentity(state.auto_run.resumed_by) ||
      (state.auto_run.resumed_by !== null && !state.auto_run.resumed_by?.trim()))) ||
    !repo || matches.length > 1 || (!affected && task.repos.primary !== repo)) {
    throw new Error("Task identity, repository or active phase mismatch.");
  }
  if (workflow === "implementation" && args.edit && (affected?.access !== "read-write" ||
    ![true, "true"].includes(affected.change_expected) || !covered(scope, affected.expected_areas ?? []))) {
    throw new Error("Implementation requires a read-write affected repository with approved change areas covering the session scope.");
  }
  for (const phase of selected.slice(0, selected.indexOf(workflow))) {
    if (phase === "tasks" && hasReasonedTasksSkip(task) && (!status || status.tasks === "skipped")) continue;
    if ((status && status[phase] !== "completed") || !["passed", "conditionally-passed"].includes(phases[phase])) {
      throw new Error("Incomplete task prerequisite: " + phase);
    }
  }
  for (const gate of ["requirements", "scope", "plan"]) {
    const decision = approvals[gate];
    if (decision.status === "approved" && decision.decided_by?.trim() && !isAiIdentity(decision.decided_by)) continue;
    if (decision.status === "not-required" && auto && task.risk.classification === "low" &&
      decision.reason?.includes(state.auto_run.source_reference) && state.auto_run.source_reference?.trim()) continue;
    throw new Error("Missing task approval: " + gate);
  }
  const plan = text(dir + "plan.md");
  assertPlanEvidence(plan, phases.readiness_validation, approvals.plan.status);
  return [args.task, sha256(JSON.stringify(task)), plan, phases.tasks === "passed" ? text(dir + "tasks.md") : ""].join("\n");
}
