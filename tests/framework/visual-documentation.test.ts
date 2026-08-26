import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { runtimePath } from "../../src/framework/paths.js";
import { planRuntimeSnapshot } from "../../src/materialization/runtime-snapshot.js";
import { renderClaudeSkill } from "../../src/rendering/claude-workflow-renderer.js";

describe("visual documentation contract", () => {
  it("ships and materializes one neutral governance contract", () => {
    const ctx = loadFramework();
    expect(ctx.exists("governance/visual-documentation.md")).toBe(true);
    const ns = buildNamespaceContext("acme");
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
    expect(visual[0]?.desiredContent).toContain("acme");
    expect(visual[0]?.desiredContent).not.toContain(".poimen/");
  });

  it("materializes every canonical knowledge template in the adapter-neutral runtime", () => {
    const ctx = loadFramework();
    const ns = buildNamespaceContext("acme");
    const entries = planRuntimeSnapshot(
      ctx, { root: process.cwd() }, ns, runtimePath(ns, "manifest.yaml"), "manifest\n", [],
    );
    for (const template of [
      "templates/knowledge/index.md",
      "templates/knowledge/data.md",
      "templates/knowledge/system/overview.md",
      "templates/knowledge/system/architecture.md",
      "templates/knowledge/services/service-index.md",
      "templates/knowledge/services/feature.md",
    ]) {
      expect(entries.filter((entry) => entry.path === runtimePath(ns, template)), template).toHaveLength(1);
    }
  });

  it("materializes shared runtime catalogs and only selected adapter contracts", () => {
    const ctx = loadFramework();
    const ns = buildNamespaceContext("poimen");
    const entries = planRuntimeSnapshot(
      ctx, { root: process.cwd() }, ns, runtimePath(ns, "manifest.yaml"), "manifest\n", [], ["codex"],
    );
    for (const required of [
      "adapters/catalog.yaml", "adapters/codex/adapter.yaml", "workers/catalog.yaml",
      "integrations/catalog.yaml", "materialization/core.yaml", "materialization/merge-policy.md",
    ]) expect(entries.some((entry) => entry.path === runtimePath(ns, required)), required).toBe(true);
    expect(entries.some((entry) => entry.path.startsWith(runtimePath(ns, "adapters/claude-code/")))).toBe(false);
  });

  it("documents explicit init outputs without redundant service nesting", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "scripts", "docs-lib.mjs"), "utf8");
    expect(source).toContain('id="init-outputs"');
    expect(source).toContain("setup</code> installs the generated native init workflow");
    expect(source).toContain("knowledge/contracts/&lt;feature-id&gt;.md");
    expect(source).toContain("knowledge/data/&lt;feature-id&gt;.md");
    expect(source).not.toContain("knowledge/services/&lt;service-id&gt;/&lt;category&gt;");
  });

  it("keeps conditional visualization in the authoritative init contract, not the launcher", () => {
    const ctx = loadFramework();
    const launcher = renderClaudeSkill(ctx, buildNamespaceContext("poimen"), ".poimen/workflows/init.md");
    const contract = ctx.readText("workflows/init.md");
    expect(launcher).toContain("Load `.poimen/workflows/init.md` at startup");
    expect(launcher).not.toContain("governance/visual-documentation.md");
    expect(contract).toContain("governance/visual-documentation.md");
    expect(contract).toMatch(/Before analysis|before semantic analysis/i);
    expect(contract).toMatch(/After analysis|before writes/i);
    expect(contract).toMatch(/Do not\s+begin requirements|never start requirements/i);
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
