import { describe, expect, it } from "../test-api.js";
import { parseRequirementsInvocation, normalizeLifecycleState, renderAutoModeChecklist } from "../../src/lifecycle/execution.js";

describe("lifecycle execution arguments", () => {
  it("defaults omitted mode to manual and preserves explicit manual", () => {
    expect(parseRequirementsInvocation(["fix", "the", "bug"]).mode).toBe("manual");
    expect(parseRequirementsInvocation(["--mode", "manual", "fix"]).mode).toBe("manual");
  });

  it("accepts auto with request or bounded file as the single source", () => {
    expect(parseRequirementsInvocation(["--mode", "auto", "fix"]).mode).toBe("auto");
    expect(parseRequirementsInvocation(["--mode", "auto", "--file", "docs/request.md"]))
      .toEqual({ mode: "auto", phase: "full", source: { kind: "file", value: "docs/request.md" }, repos: [] });
  });

  it("accepts unique repeatable changing-repo selections", () => {
    expect(parseRequirementsInvocation(["--repo", "api-service", "--repo", "web-app", "EXAMPLE-123"]))
      .toEqual({
        mode: "manual",
        phase: "full",
        source: { kind: "request", value: "EXAMPLE-123" },
        repos: ["api-service", "web-app"],
      });
  });

  it.each([
    [["--mode"], /requires manual or auto/],
    [["--mode", "fast", "fix"], /Unknown lifecycle mode/],
    [["--mode", "auto", "--mode", "manual", "fix"], /only once/],
    [["--file", "a.md", "request"], /exactly one requirements source/],
    [["--repo"], /requires a repo ID/],
    [["--repo", "api", "--repo", "api", "fix"], /only once/],
    [[], /Usage: <native-requirements> \[--mode <manual\|auto>\].*manual \(default\).*auto \(explicit opt-in\)/],
    [["--phase"], /requires full or custom/],
    [["--phase", "maybe", "fix"], /Unknown lifecycle phase selection/],
    [["--phase", "custom", "--phase", "full", "fix"], /only once/],
  ] as const)("rejects invalid arguments %#", (args, message) => {
    expect(() => parseRequirementsInvocation(args)).toThrow(message);
  });

  it("normalizes legacy manifests deterministically to manual", () => {
    expect(normalizeLifecycleState({ current_phase: "plan" })).toMatchObject({
      current_phase: "plan", execution_mode: "manual", auto_run: { status: "not-requested" },
    });
  });

  it("renders Auto Mode progress only from persisted phase state", () => {
    const lifecycle = {
      current_phase: "clarification",
      execution_mode: "auto" as const,
      auto_run: {
        status: "running" as const,
        authorized_by: "human:mario",
        authorized_at: "2026-08-03T12:00:00+03:00",
        source_reference: "conversation:1",
        paused_at_phase: null,
        pause_reason: null,
        resumed_by: null,
        resumed_at: null,
      },
    };
    const phases = {
      requirements: "passed", analysis: "conditionally-passed", clarification: "pending",
      plan: "pending", readiness_validation: "pending", tasks: "pending",
      implementation: "pending", testing: "pending", ai_review: "pending", human_review: "pending",
    } as const;
    expect(renderAutoModeChecklist(lifecycle, phases)).toEqual([
      "Auto Mode progress — running",
      "- [x] Requirements",
      "- [x] Analysis",
      "- [ ] Clarification — in progress",
      "- [ ] Plan",
      "- [ ] Readiness validation",
      "- [ ] Tasks",
      "- [ ] Implementation",
      "- [ ] Testing",
      "- [ ] Independent AI review",
      "- [ ] Human review",
    ]);
    expect(renderAutoModeChecklist({ ...lifecycle, execution_mode: "manual" }, phases)).toEqual([]);
  });

  it("renders skipped, failed, paused, and final-human-review states honestly", () => {
    const lifecycle = {
      current_phase: "implementation",
      execution_mode: "auto" as const,
      auto_run: {
        status: "paused" as const,
        authorized_by: "human:mario",
        authorized_at: "2026-08-03T12:00:00+03:00",
        source_reference: "conversation:1",
        paused_at_phase: "implementation",
        pause_reason: "plan deviation needs approval",
        resumed_by: null,
        resumed_at: null,
      },
    };
    const phases = {
      requirements: "passed", analysis: "passed", clarification: "passed", plan: "passed",
      readiness_validation: "passed", tasks: "skipped", implementation: "pending",
      testing: "failed", ai_review: "pending", human_review: "pending",
    } as const;
    const paused = renderAutoModeChecklist(lifecycle, phases);
    expect(paused).toContain("- [ ] Tasks — skipped");
    expect(paused).toContain("- [ ] Implementation — paused: plan deviation needs approval");
    expect(paused).toContain("- [ ] Testing — failed");

    const completed = renderAutoModeChecklist({
      ...lifecycle,
      current_phase: "human-review",
      auto_run: { ...lifecycle.auto_run, status: "completed", paused_at_phase: null, pause_reason: null },
    }, { ...phases, implementation: "passed", testing: "passed", ai_review: "passed" });
    expect(completed.at(-1)).toBe("- [ ] Human review — awaiting human review");
  });
});
