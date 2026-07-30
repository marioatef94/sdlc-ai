import { describe, expect, it } from "vitest";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { runtimePath } from "../../src/framework/paths.js";
import { planRuntimeSnapshot } from "../../src/materialization/runtime-snapshot.js";
import { renderClaudeSkill } from "../../src/rendering/claude-workflow-renderer.js";

describe("visual documentation contract", () => {
  it("ships and materializes one neutral governance contract", () => {
    const ctx = loadFramework();
    expect(ctx.exists("governance/visual-documentation.md")).toBe(true);
    const ns = buildNamespaceContext("konovo");
    const entries = planRuntimeSnapshot(
      ctx,
      { root: process.cwd() },
      ns,
      runtimePath(ns, "manifest.yaml"),
      "manifest\n",
      [],
    );
    const visual = entries.filter((entry) => entry.path === runtimePath(ns, "governance/visual-documentation.md"));
    expect(visual).toHaveLength(1);
    expect(visual[0]?.owner).toBe("core");
    expect(visual[0]?.desiredContent).toContain("konovo");
    expect(visual[0]?.desiredContent).not.toContain(".poimen/");
  });

  it("renders init with conditional visualization while preserving gates and stop", () => {
    const ctx = loadFramework();
    const rendered = renderClaudeSkill(ctx, buildNamespaceContext("poimen"), ".poimen/workflows/init.md");
    expect(rendered).toContain("governance/visual-documentation.md");
    expect(rendered).toMatch(/Before analysis|before semantic analysis/i);
    expect(rendered).toMatch(/After analysis|before writes/i);
    expect(rendered).toMatch(/Do not\s+begin requirements|never start requirements/i);
  });

  it("keeps Mermaid conditional in only the affected templates", () => {
    const ctx = loadFramework();
    const architecture = ctx.readText("templates/knowledge/system/architecture.md");
    const overview = ctx.readText("templates/knowledge/system/overview.md");
    const feature = ctx.readText("templates/knowledge/services/feature.md");
    expect(architecture).toMatch(/Architecture topology[\s\S]*Conditional/i);
    expect(overview).toMatch(/multiple meaningful[\s\S]*Mermaid/i);
    expect(feature).toMatch(/architecture category only[\s\S]*Do not force Mermaid/i);
    for (const template of [architecture, overview, feature]) {
      expect(template).not.toMatch(/must always include|mandatory visualization/i);
    }
  });
});
