import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { loadAdapterDescriptor, loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { renderTokens } from "../../src/framework/paths.js";
import { planAdapterFiles } from "../../src/materialization/adapter-materializer.js";
import { applyPlan } from "../../src/materialization/executor.js";
import { planRetiredWorkflowCleanup } from "../../src/materialization/retired-workflow-cleanup.js";
import { planRuntimeSnapshot } from "../../src/materialization/runtime-snapshot.js";
import { renderClaudeSkill } from "../../src/rendering/claude-workflow-renderer.js";
import { renderGeminiCommand } from "../../src/rendering/gemini-command-renderer.js";
import { renderPortableSkill } from "../../src/rendering/portable-skill-renderer.js";
import { cleanup, makeRepo } from "../helpers.js";

const roots: string[] = [];
afterEach(() => {
  while (roots.length) cleanup(roots.pop()!);
});

describe("workspace-knowledge canonical workflow", () => {
  for (const namespace of ["poimen", "acme"]) {
    it(`keeps canonical template destinations role-aware for ${namespace}`, () => {
      const ctx = loadFramework();
      const ns = buildNamespaceContext(namespace);
      const workflow = renderTokens(ctx.readText("workflows/workspace-knowledge.md"), ns, "knowledge workflow");
      expect(workflow).toContain(`<target-repo>/.${namespace}-project/knowledge`);
      expect(workflow).toContain("<bound-member>/knowledge");
      expect(workflow).toContain("Resolve the knowledge destination before confirmation");
      expect(workflow).toContain("No persistent knowledge root; no permanent member writes");
      expect(workflow).toContain("never move or duplicate it silently");

      const templates = [
        ["index.md", "index.md"],
        ["system/overview.md", "system/overview.md"],
        ["system/architecture.md", "system/architecture.md"],
        ["services/feature.md", "<category>/<feature-id>.md"],
      ];
      for (const [template, relativeDestination] of templates) {
        const rendered = renderTokens(ctx.readText(`templates/knowledge/${template}`), ns, template!);
        expect(rendered).toContain(`<resolved-knowledge-root>/${relativeDestination}`);
        expect(rendered).toContain(`standalone/control: <target-repo>/.${namespace}-project/knowledge`);
        expect(rendered).toContain("registered target-repo member: <bound-member>/knowledge");
        expect(rendered).toContain("reference-only member: no permanent knowledge writes");
        expect(rendered).not.toContain(`.${namespace}-project/knowledge/${relativeDestination}`);
      }
    });
  }

  it("is the only catalog identity for workspace knowledge", () => {
    const ctx = loadFramework();
    const catalog = parseYaml(ctx.readText("workflows/catalog.yaml")) as any;
    expect(catalog.workflows["workspace-knowledge"]).toMatchObject({
      kind: "adoption",
      contract: ".poimen/workflows/workspace-knowledge.md",
      claude_invocation: "/{{commands.skill_prefix}}-knowledge",
      codex_invocation: "${{commands.skill_prefix}}-knowledge",
    });
    expect(catalog.workflows.init).toBeUndefined();
    expect(catalog.workflows[["workspace", "init"].join("-")]).toBeUndefined();
  });

  it("renders native commands through the shared catalog with custom namespaces", () => {
    const ctx = loadFramework();
    const ns = buildNamespaceContext("acme");
    const source = ".poimen/workflows/workspace-knowledge.md";
    expect(renderClaudeSkill(ctx, ns, source)).toContain("# /acme-knowledge");
    expect(renderPortableSkill(ctx, ns, source)).toContain("Codex: $acme-knowledge");
    expect(renderGeminiCommand(ctx, ns, source)).toContain('name = "acme-knowledge"');
  });

  it("materializes the renamed workflow for every supported adapter", () => {
    const root = makeRepo();
    roots.push(root);
    const ctx = loadFramework();
    const ns = buildNamespaceContext("acme");
    for (const adapter of ["claude-code", "codex", "gemini-cli", "github-copilot", "antigravity-cli"]) {
      const entries = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, adapter));
      expect(entries.some((entry) => entry.path.includes("acme-knowledge")), adapter).toBe(true);
      expect(entries.some((entry) => entry.path.includes(["acme-workspace", "init"].join("-"))), adapter).toBe(false);
    }
  });
});

describe("retired workflow reconciliation", () => {
  it("deletes only recognized managed predecessor files and becomes idempotent", () => {
    const root = makeRepo();
    roots.push(root);
    const ctx = loadFramework();
    const ns = buildNamespaceContext("acme");
    const managed = path.join(root, ".claude/skills/acme-init/SKILL.md");
    const foreign = path.join(root, ".claude/skills/acme-init-custom/SKILL.md");
    fs.mkdirSync(path.dirname(managed), { recursive: true });
    fs.mkdirSync(path.dirname(foreign), { recursive: true });
    fs.writeFileSync(managed, "<!-- poimen:generated source=.poimen/workflows/init.md renderer=claude-code/workflow-rendering -->\n");
    fs.writeFileSync(foreign, "# user owned\n");

    const first = planRetiredWorkflowCleanup(ctx, { root }, ns);
    expect(first).toEqual(expect.arrayContaining([expect.objectContaining({ path: ".claude/skills/acme-init/SKILL.md", action: "DELETE" })]));
    expect(first.some((entry) => entry.path.includes("acme-init-custom"))).toBe(false);
    applyPlan({ root }, { entries: first });
    expect(fs.existsSync(managed)).toBe(false);
    expect(fs.readFileSync(foreign, "utf8")).toBe("# user owned\n");
    expect(planRetiredWorkflowCleanup(ctx, { root }, ns)).toEqual([]);
  });

  it("reports drift at the exact retired managed path instead of deleting it", () => {
    const root = makeRepo();
    roots.push(root);
    const ctx = loadFramework();
    const ns = buildNamespaceContext("acme");
    const drifted = path.join(root, ".agents/skills/acme-init/agents/openai.yaml");
    fs.mkdirSync(path.dirname(drifted), { recursive: true });
    fs.writeFileSync(drifted, "policy:\n  allow_implicit_invocation: true\n");
    expect(planRetiredWorkflowCleanup(ctx, { root }, ns)).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ".agents/skills/acme-init/agents/openai.yaml", action: "CONFLICT" }),
    ]));
    expect(fs.existsSync(drifted)).toBe(true);
  });

  it("removes recognizable retired runtime contracts and conflicts on unrecognized content", () => {
    const root = makeRepo();
    roots.push(root);
    const ctx = loadFramework();
    const ns = buildNamespaceContext("acme");
    const oldKnowledge = path.join(root, ".acme/workflows/init.md");
    const oldReviewer = path.join(root, ".acme/workflows/review.md");
    fs.mkdirSync(path.dirname(oldKnowledge), { recursive: true });
    fs.writeFileSync(oldKnowledge, "---\nscope: framework\nworkflow: init\n---\n# retired\n");
    fs.writeFileSync(oldReviewer, "# user-owned content\n");
    const plan = planRuntimeSnapshot(ctx, { root }, ns, ".acme/manifest.yaml", "manifest\n", [], []);
    expect(plan).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ".acme/workflows/init.md", action: "DELETE" }),
      expect.objectContaining({ path: ".acme/workflows/review.md", action: "CONFLICT" }),
    ]));
  });
});
