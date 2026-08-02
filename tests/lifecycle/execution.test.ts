import { describe, expect, it } from "vitest";
import { parseRequirementsInvocation, normalizeLifecycleState } from "../../src/lifecycle/execution.js";

describe("lifecycle execution arguments", () => {
  it("defaults omitted mode to manual and preserves explicit manual", () => {
    expect(parseRequirementsInvocation(["fix", "the", "bug"]).mode).toBe("manual");
    expect(parseRequirementsInvocation(["--mode", "manual", "fix"]).mode).toBe("manual");
  });

  it("accepts auto with request or bounded file as the single source", () => {
    expect(parseRequirementsInvocation(["--mode", "auto", "fix"]).mode).toBe("auto");
    expect(parseRequirementsInvocation(["--mode", "auto", "--file", "docs/request.md"]))
      .toEqual({ mode: "auto", source: { kind: "file", value: "docs/request.md" } });
  });

  it.each([
    [["--mode"], /requires manual or auto/],
    [["--mode", "fast", "fix"], /Unknown lifecycle mode/],
    [["--mode", "auto", "--mode", "manual", "fix"], /only once/],
    [["--file", "a.md", "request"], /exactly one requirements source/],
    [[], /exactly one requirements source/],
  ] as const)("rejects invalid arguments %#", (args, message) => {
    expect(() => parseRequirementsInvocation(args)).toThrow(message);
  });

  it("normalizes legacy manifests deterministically to manual", () => {
    expect(normalizeLifecycleState({ current_phase: "plan" })).toMatchObject({
      current_phase: "plan", execution_mode: "manual", auto_run: { status: "not-requested" },
    });
  });
});
