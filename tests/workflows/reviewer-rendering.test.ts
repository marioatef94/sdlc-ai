import { describe, expect, it, afterEach } from "../test-api.js";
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

describe("reviewer catalog entry — canonical /poimen-reviewer command", () => {
  it("uses reviewer as the logical workflow and native entry point", () => {
    const ctx = loadFramework();
    const catalog = parseYaml(ctx.readText("workflows/catalog.yaml")) as any;
    expect(catalog.workflows["reviewer"]).toMatchObject({
      kind: "delivery",
      phase: 8,
      contract: ".poimen/workflows/reviewer.md",
      claude_invocation: "/{{commands.skill_prefix}}-reviewer",
      codex_invocation: "${{commands.skill_prefix}}-reviewer",
    });
    expect(catalog.workflows.review).toBeUndefined();
    expect(catalog.workflows[["workspace", "reviewer"].join("-")]).toBeUndefined();
  });

  it("renders Claude's generated skill and other adapter commands as -reviewer, never -review", () => {
    const ctx = loadFramework();
    const source = ".poimen/workflows/reviewer.md";
    const poimen = buildNamespaceContext("poimen");
    const acme = buildNamespaceContext("acme");

    const claude = renderClaudeSkill(ctx, poimen, source);
    expect(claude).toContain("# /poimen-reviewer");
    expect(claude).toContain('argument-hint: "[--reviewers full|auto|<id[,id...]>] [--resume | --cancel]"');
    expect(claude).not.toContain("/poimen-review\n");
    expect(claude).not.toContain("/poimen-review ");

    const codex = renderPortableSkill(ctx, acme, source);
    expect(codex).toContain("Codex: $acme-reviewer");
    expect(codex).toContain("--reviewers full|auto|<id[,id...]>");

    const gemini = renderGeminiCommand(ctx, acme, source);
    expect(gemini).toContain('name = "acme-reviewer"');
  });

  it("materializes the reviewer skill for every enabled adapter, never a stale -review path", () => {
    const root = makeRepo();
    materializationDirs.push(root);
    const ctx = loadFramework();
    const ns = buildNamespaceContext("acme");
    for (const adapter of ["claude-code", "codex", "gemini-cli", "github-copilot", "antigravity-cli"]) {
      const entries = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, adapter));
      const generated = entries.filter((entry) => entry.path.includes("acme-reviewer"));
      const stale = entries.filter((entry) => /acme-review(?!er)/.test(entry.path));
      expect(stale, adapter).toEqual([]);
      expect(generated.length, adapter).toBeGreaterThan(0);
    }
  });

  it("renders the neutral review contract without namespace substitution errors", () => {
    const ctx = loadFramework();
    const acme = buildNamespaceContext("acme");
    const contract = renderTokens(ctx.readText("workflows/reviewer.md"), acme, "workflows/reviewer.md");
    expect(contract).toContain("/acme-reviewer");
    expect(contract).not.toContain("{{");
  });
});

describe("blast-radius and reviewer-routing governance contracts", () => {
  it("both governance contracts exist and render without namespace substitution errors", () => {
    const ctx = loadFramework();
    const acme = buildNamespaceContext("acme");
    for (const doc of ["governance/blast-radius.md", "governance/reviewer-routing.md"]) {
      const raw = ctx.readText(doc);
      expect(raw.length).toBeGreaterThan(0);
      const rendered = renderTokens(raw, acme, doc);
      expect(rendered).not.toContain("{{");
    }
  });

  it("reviewer-routing.md names the mandatory rules and every specialist reviewer id", () => {
    const ctx = loadFramework();
    const contract = ctx.readText("governance/reviewer-routing.md");
    expect(contract).toMatch(/No `--reviewers` argument means `full`/);
    for (const id of ["code-reviewer", "architecture-reviewer", "security-reviewer", "test-reviewer", "independent-reviewer"]) {
      expect(contract).toContain(id);
    }
    expect(contract).toMatch(/independent-reviewer.*always included, always runs \*\*last\*\*/);
  });

  it("blast-radius.md defines the four levels and explicitly rejects fabricated probabilities", () => {
    const ctx = loadFramework();
    const contract = ctx.readText("governance/blast-radius.md");
    for (const level of ["### Low", "### Medium", "### High", "### Critical"]) {
      expect(contract).toContain(level);
    }
    expect(contract).toMatch(/not.*a regression-probability estimate/i);
  });
});
