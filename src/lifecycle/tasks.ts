import { parse as parseYaml } from "yaml";
import { ValidationFailure } from "../types/index.js";

export type TaskStatus = "pending" | "in-progress" | "completed" | "deferred" | "blocked";

export interface ImplementationTask {
  id: string;
  title: string;
  goal: string;
  traces_to: { requirements: string[]; plan: string[] };
  dependencies: string[];
  status: TaskStatus;
  [key: string]: unknown;
}

export interface TasksArtifact {
  schema_version: 1;
  tasks: ImplementationTask[];
}

export interface TaskSelection {
  mode: "all-pending" | "explicit";
  requested_task_ids: string[];
  effective_task_ids: string[];
  dependency_resolution: Array<{ task_id: string; included_for: string }>;
  complete_plan: boolean;
}

/** Parse the single YAML document embedded in tasks.md. */
export function parseTasksArtifact(markdown: string): TasksArtifact {
  const blocks = [...markdown.matchAll(/```ya?ml\s*\r?\n([\s\S]*?)\r?\n```/gi)];
  if (blocks.length !== 1) {
    throw new ValidationFailure(
      [`tasks.md must contain exactly one fenced YAML document; found ${blocks.length}`],
      "Tasks artifact syntax validation failed",
    );
  }
  try {
    return parseYaml(blocks[0]![1]!) as TasksArtifact;
  } catch (error) {
    throw new ValidationFailure([String(error)], "Tasks artifact YAML parsing failed");
  }
}

/** Cross-reference and dependency validation beyond JSON Schema shape checks. */
export function validateTasksSemantics(
  artifact: TasksArtifact,
  references: { requirementIds: readonly string[]; planWorkstreamIds: readonly string[] },
): void {
  const problems: string[] = [];
  const tasks = Array.isArray(artifact?.tasks) ? artifact.tasks : [];
  const byId = new Map<string, ImplementationTask>();
  const requirementIds = new Set(references.requirementIds);
  const planWorkstreamIds = new Set(references.planWorkstreamIds);
  const acceptanceIds = new Set<string>();

  for (const task of tasks) {
    if (byId.has(task.id)) problems.push(`tasks-id-uniqueness: duplicate task ID "${task.id}"`);
    else byId.set(task.id, task);
    for (const requirement of task.traces_to?.requirements ?? []) {
      if (!requirementIds.has(requirement)) {
        problems.push(`tasks-requirement-traceability: ${task.id} references unknown requirement "${requirement}"`);
      }
    }
    for (const workstream of task.traces_to?.plan ?? []) {
      if (!planWorkstreamIds.has(workstream)) {
        problems.push(`tasks-plan-traceability: ${task.id} references unknown plan workstream "${workstream}"`);
      }
    }
    for (const criterion of (task.acceptance_criteria as Array<{ id?: string }> | undefined) ?? []) {
      if (criterion.id && acceptanceIds.has(criterion.id)) {
        problems.push(`tasks-acceptance-id-uniqueness: duplicate acceptance criterion ID "${criterion.id}"`);
      }
      if (criterion.id) acceptanceIds.add(criterion.id);
    }
  }

  for (const task of tasks) {
    for (const dependency of task.dependencies ?? []) {
      if (dependency === task.id) problems.push(`tasks-dependency-self-reference: ${task.id} depends on itself`);
      else if (!byId.has(dependency)) problems.push(`tasks-dependency-membership: ${task.id} depends on unknown task "${dependency}"`);
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string, trail: string[]): void => {
    if (visiting.has(id)) {
      problems.push(`tasks-dependency-cycle: ${[...trail, id].join(" -> ")}`);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of byId.get(id)?.dependencies ?? []) {
      if (byId.has(dependency)) visit(dependency, [...trail, id]);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of byId.keys()) visit(id, []);

  if (problems.length) throw new ValidationFailure(problems, "Semantic validation failed for tasks artifact");
}

/** Resolve the implementation batch before any implementation writes occur. */
export function resolveTaskSelection(
  artifact: TasksArtifact,
  requestedTaskIds?: readonly string[],
): TaskSelection {
  const tasks = artifact.tasks ?? [];
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const explicit = requestedTaskIds !== undefined;
  const requested = explicit
    ? [...new Set(requestedTaskIds)]
    : tasks.filter((task) => task.status === "pending" || task.status === "in-progress").map((task) => task.id);
  const problems: string[] = [];
  const effective = new Set<string>();
  const dependencyResolution: TaskSelection["dependency_resolution"] = [];
  const resolving = new Set<string>();

  const include = (id: string, includedFor: string): void => {
    const task = byId.get(id);
    if (!task) {
      problems.push(`implementation-task-selection-membership: unknown task ID "${id}"`);
      return;
    }
    if (task.status === "blocked" || task.status === "deferred") {
      problems.push(`implementation-task-selection-status: ${id} is ${task.status} and cannot be selected`);
      return;
    }
    if (task.status === "completed") return;
    if (resolving.has(id)) {
      problems.push(`implementation-task-selection-cycle: dependency cycle reaches ${id}`);
      return;
    }
    if (effective.has(id)) return;
    resolving.add(id);
    for (const dependency of task.dependencies ?? []) {
      const before = effective.has(dependency) || byId.get(dependency)?.status === "completed";
      include(dependency, id);
      if (!before && effective.has(dependency)) dependencyResolution.push({ task_id: dependency, included_for: id });
    }
    resolving.delete(id);
    effective.add(id);
  };
  for (const id of requested) include(id, id);
  if (problems.length) throw new ValidationFailure(problems, "Implementation task selection failed");

  const ordered = tasks.map((task) => task.id).filter((id) => effective.has(id));
  const remaining = tasks.filter((task) => task.status !== "completed" && !effective.has(task.id));
  return {
    mode: explicit ? "explicit" : "all-pending",
    requested_task_ids: requested,
    effective_task_ids: ordered,
    dependency_resolution: dependencyResolution,
    complete_plan: remaining.length === 0,
  };
}
