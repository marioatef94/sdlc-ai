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

describe("approve catalog and rendering", () => {
  it("is registered in the catalog as an outcome workflow with a contract file", () => {
    const ctx = loadFramework();
    const catalog = parseYaml(ctx.readText("workflows/catalog.yaml")) as any;
    expect(catalog.workflows["approve"]).toMatchObject({
      kind: "outcome",
      contract: ".poimen/workflows/approve.md",
    });
    expect(() => ctx.readText("workflows/approve.md")).not.toThrow();
  });

  it("documents the four-way menu with no default selection as a deliberate deviation", () => {
    const ctx = loadFramework();
    const contract = ctx.readText("workflows/approve.md");
    expect(contract).toMatch(/Stop and wait/);
    expect(contract).toMatch(/Approve `<task-id>`/);
    expect(contract).toMatch(/Abandon `<task-id>`/);
    expect(contract).toMatch(/\*\*Other\*\*/);
    expect(contract).toMatch(/no default selection/i);
    expect(contract).toMatch(/deliberate, documented deviation/i);
  });

  it("distinguishes disposition from approvals.human_review", () => {
    const ctx = loadFramework();
    const contract = ctx.readText("workflows/approve.md");
    expect(contract).toMatch(/lifecycle\.disposition/);
    expect(contract).toMatch(/does not by itself mean the task is closed/i);
  });

  it("renders Claude's generated skill with the correct argument-hint and native invocation", () => {
    const ctx = loadFramework();
    const source = ".poimen/workflows/approve.md";
    const poimen = buildNamespaceContext("poimen");
    const konovo = buildNamespaceContext("konovo");
    const claude = renderClaudeSkill(ctx, poimen, source);
    expect(claude).toContain("# /poimen-approve");
    expect(claude).toContain('argument-hint: "--task <task-id>"');

    const codex = renderPortableSkill(ctx, konovo, source);
    expect(codex).toContain("Codex: $konovo-approve");

    const gemini = renderGeminiCommand(ctx, konovo, source);
    expect(gemini).toContain('name = "konovo-approve"');
  });

  it("materializes approve for every enabled adapter through the same generic catalog mechanism", () => {
    const root = makeRepo();
    materializationDirs.push(root);
    const ctx = loadFramework();
    const ns = buildNamespaceContext("konovo");
    for (const adapter of ["claude-code", "codex", "gemini-cli", "github-copilot", "antigravity-cli"]) {
      const entries = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, adapter));
      const generated = entries.filter((entry) => entry.path.includes("konovo-approve"));
      expect(generated.length, adapter).toBeGreaterThan(0);
      expect(generated.every((entry) => entry.action === "CREATE"), adapter).toBe(true);
      expect(generated.map((entry) => entry.path).join("\n"), adapter).not.toContain("poimen-approve-");
    }
  });

  it("renders the neutral contract without namespace substitution errors, including for a customized namespace", () => {
    const ctx = loadFramework();
    const konovo = buildNamespaceContext("konovo");
    const contract = renderTokens(ctx.readText("workflows/approve.md"), konovo, "workflows/approve.md");
    expect(contract).toContain("Workflow contract: approve");
    expect(contract).not.toContain("{{");
  });
});
