import { describe, expect, it } from "../test-api.js";
import { parseRequirementsInvocation } from "../../src/lifecycle/execution.js";
import { amendSelection, createWorkflowSelection, finishPhase, nextSelectedInvocation, normalizeWorkflowSelection, phaseResultsForSelection, previewSelection, startPhase, validateSelection } from "../../src/lifecycle/selection.js";
import { parse as parseYaml } from "yaml";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { runInteractiveSelection } from "../../src/lifecycle/interactive-selection.js";

describe("interactive lifecycle selection core", () => {
  it("defaults both axes independently and accepts custom in both modes", () => {
    expect(parseRequirementsInvocation(["BUG-1"])).toMatchObject({ mode: "manual", phase: "full" });
    expect(parseRequirementsInvocation(["--mode", "manual", "--phase", "custom", "BUG-1"]).phase).toBe("custom");
    expect(parseRequirementsInvocation(["--mode", "auto", "--phase", "custom", "BUG-1"])).toMatchObject({ mode: "auto", phase: "custom" });
    expect(() => parseRequirementsInvocation(["--phases", "requirements,plan", "BUG-1"])).toThrow(/Unknown requirements option/);
  });

  it("rejects invalid order, duplicate, unsupported code paths and review gaps", () => {
    for (const values of [[], ["analysis"], ["requirements", "analysis", "analysis"], ["requirements", "plan", "analysis"], ["requirements", "implementation"], ["requirements", "plan", "implementation"], ["requirements", "plan", "implementation", "ai_review"], ["requirements", "testing"]]) {
      expect(() => validateSelection(values)).toThrow();
    }
  });

  it("previews ordered and omitted phases with obligations before task creation", () => {
    const selection = createWorkflowSelection("custom", "auto", ["requirements", "plan", "implementation", "ai_review", "human_review"]);
    const preview = previewSelection(selection).join("\n");
    expect(preview).toContain("requirements → plan → implementation → ai_review → human_review");
    expect(preview).toContain("analysis, clarification, tasks, testing");
    expect(preview).toContain("Final human review");
    expect(selection.status.testing).toBe("skipped");
    expect(selection.status.implementation).toBe("pending");
  });

  it("supports requirements-only tasks and legacy full normalization", () => {
    const selection = createWorkflowSelection("custom", "manual", ["requirements"]);
    const started = startPhase(selection, "requirements");
    const result = finishPhase(started, "requirements", "completed");
    expect(result).toMatchObject({ next: null, transition: "stop" });
    expect(result.selection.status.ai_review).toBe("skipped");
    expect(normalizeWorkflowSelection(undefined, "manual").selected).toHaveLength(9);
    expect(normalizeWorkflowSelection(undefined, "manual", { requirements: "passed", tasks: "skipped" }, "analysis").status)
      .toMatchObject({ requirements: "completed", analysis: "in-progress", tasks: "skipped" });
  });

  it("manual stops after each phase; auto continues until pauses or human review", () => {
    const phases = ["requirements", "plan", "implementation", "ai_review", "human_review"] as const;
    const manual = createWorkflowSelection("custom", "manual", phases);
    expect(finishPhase(startPhase(manual, "requirements"), "requirements", "completed")).toMatchObject({ next: "plan", transition: "stop" });
    expect(nextSelectedInvocation(manual, "requirements", "/", "poimen", "BUG-1")).toBe("/poimen-plan");
    expect(nextSelectedInvocation(manual, "ai_review", "$", "poimen", "BUG-1")).toBe("$poimen-approve --task BUG-1");
    let auto = createWorkflowSelection("custom", "auto", phases);
    let result = finishPhase(startPhase(auto, "requirements"), "requirements", "completed");
    expect(result).toMatchObject({ next: "plan", transition: "continue" });
    auto = result.selection;
    result = finishPhase(startPhase(auto, "plan"), "plan", "blocked");
    expect(result).toMatchObject({ next: null, transition: "pause" });
    auto = result.selection;
    result = finishPhase(startPhase(auto, "plan"), "plan", "completed");
    auto = result.selection;
    result = finishPhase(startPhase(auto, "implementation"), "implementation", "completed");
    auto = result.selection;
    result = finishPhase(startPhase(auto, "ai_review"), "ai_review", "completed");
    expect(result).toMatchObject({ next: "human_review", transition: "stop" });
    expect(() => startPhase(result.selection, "testing")).toThrow(/omitted/);
  });

  it("requires audited human amendment and preserves completed work", () => {
    const first = finishPhase(startPhase(createWorkflowSelection("custom", "auto", ["requirements"]), "requirements"), "requirements", "completed").selection;
    const audit = { reason: "new code change", evidence: "requirements identified a defect", decided_by: "human:mario", decided_at: "2026-09-27T12:00:00+03:00", source_reference: "conversation:1" };
    const amended = amendSelection(first, ["requirements", "plan", "implementation", "ai_review", "human_review"], audit);
    expect(amended.status.requirements).toBe("completed");
    expect(amended.status.plan).toBe("pending");
    expect(amended.amendments).toHaveLength(1);
    expect(amended.amendments[0]?.reopened).toEqual([]);
    const planned = finishPhase(startPhase(amended, "plan"), "plan", "completed").selection;
    const expanded = amendSelection(planned, ["requirements", "analysis", "plan", "implementation", "ai_review", "human_review"], audit);
    expect(expanded.amendments[1]?.reopened).toEqual(["plan"]);
    expect(expanded.status.plan).toBe("pending");
    expect(() => amendSelection(first, ["requirements", "plan"], { ...audit, decided_by: "" })).toThrow(/human decision/);
    expect(() => amendSelection(amended, ["analysis", "plan"], audit)).toThrow();
  });

  it("validates persisted selection semantics while accepting old manifests", () => {
    const ctx = loadFramework();
    const validator = new SchemaValidator(ctx);
    const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml"));
    expect(validator.isValid("task-manifest.schema.json", manifest)).toBe(true);
    delete manifest.lifecycle.workflow_selection;
    expect(validator.isValid("task-manifest.schema.json", manifest)).toBe(true);
    manifest.lifecycle.workflow_selection = createWorkflowSelection("custom", "manual", ["requirements"]);
    manifest.phases = { ...manifest.phases, ...phaseResultsForSelection(manifest.lifecycle.workflow_selection) };
    expect(validator.isValid("task-manifest.schema.json", manifest)).toBe(true);
    manifest.phases.analysis = "passed";
    expect(validator.isValid("task-manifest.schema.json", manifest)).toBe(false);
  });

  it("requires input, supports edit and cancel, and returns only a confirmed selection", async () => {
    const output: string[] = [];
    let attempts = 0;
    const prompts = {
      pick: async () => (++attempts === 1 ? ["requirements", "implementation"] : ["requirements"]),
      decide: async () => "confirm" as const,
    };
    await expect(runInteractiveSelection("manual", false, prompts, value => output.push(value))).rejects.toThrow(/interactive session/);
    expect(attempts).toBe(0);
    const selected = await runInteractiveSelection("manual", true, prompts, value => output.push(value));
    expect(selected?.selected).toEqual(["requirements"]);
    expect(output.join("\n")).toContain("Invalid selection");
    const cancelled = await runInteractiveSelection("auto", true, { pick: async () => ["requirements"], decide: async () => "cancel" }, () => {});
    expect(cancelled).toBeNull();
  });
});
