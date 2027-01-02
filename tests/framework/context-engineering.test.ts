import { describe, expect, it } from "../test-api.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { renderTokens } from "../../src/framework/paths.js";
import { renderClaudeSkill } from "../../src/rendering/claude-workflow-renderer.js";
import { renderCodexWorker } from "../../src/rendering/codex-worker-renderer.js";
import { renderGeminiCommand } from "../../src/rendering/gemini-command-renderer.js";
import { renderPortableSkill } from "../../src/rendering/portable-skill-renderer.js";

const ctx = loadFramework();

function managedBody(text: string): string {
  const match = text.match(/<!-- [^:]+:managed:start -->([\s\S]*?)<!-- [^:]+:managed:end -->/);
  if (!match) throw new Error("managed section missing");
  return match[1]!.trim();
}

describe("context-engineering conformance", () => {
  it("keeps startup context within budget and Claude as a minimal bridge", () => {
    const ns = buildNamespaceContext("poimen");
    const agents = managedBody(renderTokens(ctx.readText("templates/agents-root.md"), ns, "agents-root"));
    const claude = managedBody(renderTokens(
      ctx.readText("adapters/claude-code/templates/CLAUDE.md"),
      ns,
      "CLAUDE",
    ));

    expect(agents.split(/\r?\n/).length).toBeLessThanOrEqual(150);
    expect(agents).toContain("## Global boundaries");
    expect(agents).toContain("## Navigation");
    expect(agents).toContain("governance/lifecycle.md");
    expect(claude).toBe("@AGENTS.md");
    for (const root of [agents, claude]) {
      expect(root).not.toContain("visual-documentation.md");
      expect(root).not.toContain("mcp-readiness.md");
      expect(root).not.toMatch(/{{[^}]+}}/);
    }
  });

  it("renders every workflow skill as a thin launcher to one authoritative contract", () => {
    for (const namespace of ["poimen", "acme"]) {
      const ns = buildNamespaceContext(namespace);
      for (const entry of Object.values(ctx.workflowCatalog)) {
        const source = entry.contract;
        const sourcePath = source.replace(/^\.poimen\//, "");
        expect(ctx.exists(sourcePath), source).toBe(true);

        for (const skill of [
          renderClaudeSkill(ctx, ns, source),
          renderPortableSkill(ctx, ns, source),
        ]) {
          expect(skill).toContain(`.${namespace}/workflows/`);
          expect(skill).toContain("## Authoritative workflow");
          expect(skill).toContain("## Startup action");
          expect(skill).toContain("## Critical precondition summary");
          expect(skill).toContain("## Output artifact");
          expect(skill).toContain("## Stop condition");
          expect(skill).toContain("## Failure behavior");
          expect(skill).toContain("effective guardrail set");
          expect(skill).toContain("mandatory check block");
          if (entry.kind === "delivery") {
            expect(skill).toContain("Obey the final `NEXT` line.");
          } else if (entry.kind === "router") {
            expect(skill).toContain("selected workflow's");
            expect(skill).toContain("no separate lifecycle authorization");
          } else {
            expect(skill).toContain("recommend—never start");
          }
          expect(skill).not.toContain("## Allowed actions");
          expect(skill).not.toContain("## Prohibited actions");
          expect(skill).not.toContain("## Approval gate");
          expect(skill).not.toContain("## Phase transition");
          expect(skill).not.toContain("## MCP readiness");
          expect(skill).not.toContain("visual-documentation.md");
          expect(skill).not.toContain("phase_result:");
          expect(skill).not.toMatch(/{{[^}]+}}/);
        }
      }
    }
  });

  it("keeps critical startup summaries reachable from their authoritative rule bodies", () => {
    const ns = buildNamespaceContext("poimen");
    const agents = managedBody(renderTokens(ctx.readText("templates/agents-root.md"), ns, "agents-root"));
    const core = ctx.readText("guardrails/core.yaml");
    for (const id of ["PG-001", "PG-003", "PG-004", "PG-005", "PG-007", "PG-012", "PG-013", "PG-014"]) {
      expect(agents, id).toContain(id);
      expect(core, id).toContain(`id: ${id}`);
    }
    expect(agents).toContain("guardrails/core.yaml");
    expect(agents).toContain("guardrails/selection.md");
    expect(agents).toContain("guardrails/injection.md");
  });

  it("preserves progressive discovery, trust metadata, and mandatory governance in both modes", () => {
    const discovery = ctx.readText("governance/context-discovery.md");
    const policy = ctx.readText("governance/context-policy.md");
    const workers = ctx.readText("governance/worker-envelope.md");

    expect(discovery).toMatch(/Task repository scope[\s\S]*workspace registry[\s\S]*machine-local repository binding[\s\S]*document frontmatter[\s\S]*structured task-manifest context record/);
    expect(discovery).toContain("poimen context resolve");
    expect(discovery).toContain("reference-only");
    expect(discovery).toContain("never scans sibling directories");
    expect(discovery).toContain("stable repo/path/knowledge-ID");
    expect(discovery).toMatch(/never\s+reduced by context strategy/);
    expect(discovery).toContain("context.selected_context[]");
    expect(policy).toMatch(/Cost-optimized strategy may reduce \*\*optional\*\* context only/);
    expect(policy).toMatch(/may NEVER remove human\s+authority, safety, scope, evidence, or mandatory governance/);
    expect(workers).toMatch(/never load `framework\/\*\*`, bulk knowledge, or the guardrail catalog/);
    expect(workers).toContain("repo/knowledge IDs, path, revisions, status, trust, reasons, and freshness; never bodies");
  });

  it("labels utilization evidence honestly and treats worker returns as fields, not physical lines", () => {
    const policy = ctx.readText("governance/context-policy.md");
    const workerRule = ctx.readText("guardrails/implementation-and-operations.yaml");
    expect(policy).toMatch(/measured percentage only.*reliable measurement/s);
    expect(policy).toContain("**estimated**");
    expect(policy).toContain("**unavailable**");
    expect(workerRule).toMatch(/STATUS\/SUMMARY\/DETAILS fields; physical wrapping\s+is allowed/);
    expect(workerRule).not.toMatch(/at most three lines|exactly three lines/i);
  });

  it("resolves namespace tokens in Gemini commands and Codex worker descriptions", () => {
    const ns = buildNamespaceContext("acme");
    for (const entry of Object.values(ctx.workflowCatalog)) {
      const command = renderGeminiCommand(ctx, ns, entry.contract).replaceAll("{{args}}", "");
      if (entry.kind === "delivery") {
        expect(command).toContain("With no arguments, follow the workflow");
        expect(command).not.toContain("missing or invalid");
      }
      expect(command, entry.contract).not.toMatch(/{{[^}]+}}/);
    }
    for (const entry of Object.values(ctx.workerCatalog)) {
      const worker = renderCodexWorker(ctx, ns, entry.contract);
      expect(worker, entry.contract).not.toMatch(/{{[^}]+}}/);
    }
  });
});
