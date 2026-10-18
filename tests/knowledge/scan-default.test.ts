import { describe, expect, it } from "../test-api.js";
import { validateScanRequest, WORKSPACE_KNOWLEDGE_USAGE } from "../../src/knowledge/scan-modes.js";

describe("knowledge scan mode defaults", () => {
  it("defaults omitted mode to full and does not invent a bounded scope", () => {
    const result = validateScanRequest("/repo", {});
    expect(result).toEqual({
      mode: "full", coverage: "Full allowed repo scope",
      completeCoverageEligible: true, paths: [],
    });
    expect(WORKSPACE_KNOWLEDGE_USAGE).toContain("[--scan <full");
  });

  it("respects an explicitly selected bounded mode", () => {
    const result = validateScanRequest("/repo", { mode: "business" });
    expect(result.mode).toBe("business");
    expect(result.completeCoverageEligible).toBe(false);
  });

  it("rejects empty or invalid explicit values instead of silently defaulting", () => {
    expect(() => validateScanRequest("/repo", { mode: "" as any })).toThrow(/Unknown scan mode/);
    expect(() => validateScanRequest("/repo", { mode: "other" as any })).toThrow(/Unknown scan mode/);
  });

  it("preserves mode-specific requirements and safe path boundaries", () => {
    expect(() => validateScanRequest("/repo", { mode: "feature" })).toThrow(/--feature/);
    expect(() => validateScanRequest("/repo", { mode: "paths" })).toThrow(/--path/);
    expect(() => validateScanRequest("/repo", { mode: "changed" })).toThrow(/compatible knowledge baseline/);
    expect(() => validateScanRequest("/repo", { mode: "paths", paths: ["../outside"] })).toThrow(/outside the repo boundary/);
  });
});
