import { describe, expect, it } from "../test-api.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import {
  parseTasksArtifact,
  resolveTaskSelection,
  validateTasksSemantics,
  type TasksArtifact,
} from "../../src/lifecycle/tasks.js";

function artifact(): TasksArtifact {
  return {
    schema_version: 1,
    tasks: [
      {
        id: "T-001", title: "Add state", goal: "Persist selection",
        traces_to: { requirements: ["R-001"], plan: ["PLAN-WORKSTREAM-01"] },
        dependencies: [], scope: { includes: ["state"], excludes: ["CLI redesign"] },
        deliverables: ["state"], acceptance_criteria: [{ id: "AC-T001-01", criterion: "persists", validation: "unit tests" }],
        expected_areas: ["lifecycle"], validation: ["unit tests"], risk: "low",
        capability_profile: "balanced-engineering", status: "pending",
      },
      {
        id: "T-002", title: "Use state", goal: "Resolve selection",
        traces_to: { requirements: ["R-002"], plan: ["PLAN-WORKSTREAM-02"] },
        dependencies: ["T-001"], scope: { includes: ["resolver"], excludes: ["CLI redesign"] },
        deliverables: ["resolver"], acceptance_criteria: [{ id: "AC-T002-01", criterion: "resolves", validation: "unit tests" }],
        expected_areas: ["lifecycle"], validation: ["unit tests"], risk: "low",
        capability_profile: "balanced-engineering", status: "pending",
      },
    ],
  } as TasksArtifact;
}

describe("Tasks artifact", () => {
  it("parses the template's single YAML document and validates its schema", () => {
    const ctx = loadFramework();
    const parsed = parseTasksArtifact(ctx.readText("templates/tasks.md"));
    new SchemaValidator(ctx).assertValid("tasks.schema.json", parsed, "tasks template");
  });

  it("validates traceability and an acyclic dependency graph", () => {
    expect(() => validateTasksSemantics(artifact(), {
      requirementIds: ["R-001", "R-002"],
      planWorkstreamIds: ["PLAN-WORKSTREAM-01", "PLAN-WORKSTREAM-02"],
    })).not.toThrow();
    const invalid = artifact();
    invalid.tasks[0]!.dependencies = ["T-002"];
    invalid.tasks[1]!.traces_to.requirements = ["R-999"];
    expect(() => validateTasksSemantics(invalid, {
      requirementIds: ["R-001", "R-002"],
      planWorkstreamIds: ["PLAN-WORKSTREAM-01", "PLAN-WORKSTREAM-02"],
    })).toThrow(/unknown requirement "R-999"[\s\S]*dependency-cycle/);
  });

  it("defaults to all pending tasks and resolves explicit dependencies in source order", () => {
    expect(resolveTaskSelection(artifact())).toMatchObject({
      mode: "all-pending", effective_task_ids: ["T-001", "T-002"], complete_plan: true,
    });
    expect(resolveTaskSelection(artifact(), ["T-002"])).toEqual({
      mode: "explicit",
      requested_task_ids: ["T-002"],
      effective_task_ids: ["T-001", "T-002"],
      dependency_resolution: [{ task_id: "T-001", included_for: "T-002" }],
      complete_plan: true,
    });
  });

  it("rejects unknown selections and blocked dependencies before implementation", () => {
    expect(() => resolveTaskSelection(artifact(), ["T-999"])).toThrow(/unknown task ID/);
    const blocked = artifact();
    blocked.tasks[0]!.status = "blocked";
    expect(() => resolveTaskSelection(blocked, ["T-002"])).toThrow(/T-001 is blocked/);
  });
});
