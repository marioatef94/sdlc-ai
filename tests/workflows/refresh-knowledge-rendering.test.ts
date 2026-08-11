import { describe, expect, it, afterEach } from "vitest";
import { parse as parseYaml } from "yaml";
import { loadFramework, loadAdapterDescriptor } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { renderClaudeSkill } from "../../src/rendering/claude-workflow-renderer.js";
import { renderPortableSkill } from "../../src/rendering/portable-skill-renderer.js";
import { renderGeminiCommand } from "../../src/rendering/gemini-command-renderer.js";
import { planAdapterFiles } from "../../src/materialization/adapter-materializer.js";
import { renderTokens } from "../../src/framework/paths.js";
import { makeRepo, cleanup } from "../helpers.js";

const materializationDirs: string[] = [];
afterEach(() => {
  while (materializationDirs.length) cleanup(materializationDirs.pop()!);
});

describe("refresh-knowledge catalog and rendering", () => {
  it("is registered in the catalog as an adoption workflow with a contract file", () => {
    const ctx = loadFramework();
    const catalog = parseYaml(ctx.readText("workflows/catalog.yaml")) as any;
    expect(catalog.workflows["refresh-knowledge"]).toMatchObject({
      kind: "adoption",
      contract: ".poimen/workflows/refresh-knowledge.md",
    });
    expect(() => ctx.readText("workflows/refresh-knowledge.md")).not.toThrow();
  });

  it("states it never auto-approves and defers to knowledge-approve", () => {
    const ctx = loadFramework();
    const contract = ctx.readText("workflows/refresh-knowledge.md");
    expect(contract).toMatch(/never approves/i);
    expect(contract).toMatch(/knowledge-approve/);
    expect(contract).toMatch(/demot/i);
  });

  it("renders Claude's generated skill with the correct argument-hint and native invocation", () => {
    const ctx = loadFramework();
    const source = ".poimen/workflows/refresh-knowledge.md";
    const poimen = buildNamespaceContext("poimen");
    const konovo = buildNamespaceContext("konovo");
    const claude = renderClaudeSkill(ctx, poimen, source);
    expect(claude).toContain("# /poimen-refresh-knowledge");
    expect(claude).toContain('argument-hint: "[repo --id <repo-id> | --all]"');

    const codex = renderPortableSkill(ctx, konovo, source);
    expect(codex).toContain("Codex: $konovo-refresh-knowledge");

    const gemini = renderGeminiCommand(ctx, konovo, source);
    expect(gemini).toContain('name = "konovo-refresh-knowledge"');
    expect(gemini).toContain("Treat {{args}} as the human-supplied arguments");
  });

  it("materializes refresh-knowledge for every enabled adapter through the same generic catalog mechanism", () => {
    const root = makeRepo();
    materializationDirs.push(root);
    const ctx = loadFramework();
    const ns = buildNamespaceContext("konovo");
    for (const adapter of ["claude-code", "codex", "gemini-cli", "github-copilot", "antigravity-cli"]) {
      const entries = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, adapter));
      const generated = entries.filter((entry) => entry.path.includes("konovo-refresh-knowledge"));
      expect(generated.length, adapter).toBeGreaterThan(0);
      expect(generated.every((entry) => entry.action === "CREATE"), adapter).toBe(true);
      expect(generated.map((entry) => entry.path).join("\n"), adapter).not.toContain("poimen-refresh-knowledge");
    }
  });

  it("renders the neutral contract without namespace substitution errors", () => {
    const ctx = loadFramework();
    const konovo = buildNamespaceContext("konovo");
    const contract = renderTokens(ctx.readText("workflows/refresh-knowledge.md"), konovo, "workflows/refresh-knowledge.md");
    expect(contract).toContain("Workflow contract: refresh-knowledge");
  });
});
