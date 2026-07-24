import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { assessMcpReadiness } from "../src/recommendations/mcp-readiness.js";
import { validateScanRequest } from "../src/knowledge/scan-modes.js";
import { recommendInitialization } from "../src/recommendations/next-step.js";
import { loadFramework } from "../src/config/framework-loader.js";
import { buildNamespaceContext } from "../src/framework/namespace.js";

describe("approved product-contract enhancements", () => {
  it("recommends only task-relevant active-agent MCPs and never disables one", () => {
    const result = assessMcpReadiness("Review the remote PR and branch", "codex", [
      { capability: "source-control", provider: "github", agents: ["codex"], enabled: true, available: true, required: false },
      { capability: "design", provider: "figma", agents: ["codex"], enabled: true, available: true, required: false },
      { capability: "cloud", provider: "aws", agents: ["claude-code"], enabled: true, available: true, required: false },
    ]);
    expect(result.rows.map((row) => row.recommendation)).toEqual(["Recommended", "Not needed"]);
    expect(result.rows[1]?.reason).toContain("You may disable it for this session");
    expect(JSON.stringify(result)).not.toContain("automatically disable");
  });

  it("blocks required unavailable MCPs without fallback and warns with an optional fallback", () => {
    const blocked = assessMcpReadiness("Use Jira ticket evidence", "codex", [{
      capability: "issue-tracker", provider: "atlassian", agents: ["codex"],
      enabled: true, available: false, required: true,
    }]);
    expect(blocked.blocked).toBe(true);
    expect(blocked.rows[0]?.recommendation).toBe("Unavailable");
    const fallback = assessMcpReadiness("Use Jira ticket evidence", "codex", [{
      capability: "issue-tracker", provider: "atlassian", agents: ["codex"],
      enabled: true, available: false, required: false, fallback: "human-provided ticket export",
    }]);
    expect(fallback.blocked).toBe(false);
    expect(fallback.warnings).toHaveLength(1);
  });

  it.each(["full", "business", "technical"] as const)("validates %s scan mode", (mode) => {
    const scan = validateScanRequest(process.cwd(), { mode });
    expect(scan.completeCoverageEligible).toBe(mode === "full");
  });

  it("validates feature, changed, and paths modes and rejects missing mode arguments", () => {
    expect(validateScanRequest(process.cwd(), { mode: "feature", feature: "authentication" }).coverage)
      .toBe("Feature — authentication");
    expect(validateScanRequest(process.cwd(), { mode: "changed", hasCompatibleBaseline: true }).completeCoverageEligible)
      .toBe(false);
    expect(validateScanRequest(process.cwd(), { mode: "paths", paths: ["src", "tests"] }).paths)
      .toEqual(["src", "tests"]);
    expect(() => validateScanRequest(process.cwd(), { mode: "feature" })).toThrow(/--feature/);
    expect(() => validateScanRequest(process.cwd(), { mode: "paths" })).toThrow(/--path/);
    expect(() => validateScanRequest(process.cwd(), { mode: "changed" })).toThrow(/baseline/);
    expect(() => validateScanRequest(process.cwd(), {
      mode: "paths", paths: [path.resolve(process.cwd(), "..", "outside")],
    })).toThrow(/outside the repo boundary/);
  });

  it("shows all suitable agents but only verified local model mappings", () => {
    const ctx = loadFramework();
    const options = recommendInitialization(ctx, buildNamespaceContext("poimen"), {
      ai_agents: { "claude-code": { enabled: true }, codex: { enabled: true } },
    }, {
      agents: {
        "claude-code": {
          verification_status: "passed",
          model_mapping: { "frontier-long-horizon": "verified-local-model" },
          model_mapping_verification: {
            "frontier-long-horizon": { status: "passed", verified_at: "2026-07-24T00:00:00Z" },
          },
        },
        codex: {
          verification_status: "pending",
          model_mapping: { "frontier-long-horizon": "unverified-model" },
          model_mapping_verification: {
            "frontier-long-horizon": { status: "pending", verified_at: null },
          },
        },
      },
    }, "incrowd-api");
    expect(options).toHaveLength(2);
    expect(options.map((option) => option.resolvedModel)).toEqual(["verified-local-model", "Unavailable"]);
    expect(options.map((option) => option.command)).toEqual([
      "/poimen-init repo --id incrowd-api --scan full",
      "$poimen-init repo --id incrowd-api --scan full",
    ]);
  });
});
