import { describe, expect, it } from "../test-api.js";
import { loadAdapterDescriptor, loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { renderTokens } from "../../src/framework/paths.js";
import { planAdapterFiles } from "../../src/materialization/adapter-materializer.js";
import { cleanup, makeRepo } from "../helpers.js";

describe("Iterate", () => {
  it("generates explicit native entry points for the configured namespace", () => {
    const root = makeRepo();
    try {
      const ctx = loadFramework();
      const ns = buildNamespaceContext("acme");
      expect(ctx.workflowCatalog.iterate!.kind).toBe("utility");
      for (const adapter of ["codex", "claude-code", "gemini-cli"]) {
        const entries = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, adapter));
        const content = (path: string) => {
          const entry = entries.find((candidate) => candidate.path === path);
          expect(entry?.action, path).toBe("CREATE");
          return entry!.desiredContent!;
        };
        const skill = content(`${adapter === "claude-code" ? ".claude" : ".agents"}/skills/acme-iterate/SKILL.md`);
        expect(skill).toContain(".acme/workflows/iterate.md");
        expect(skill).toContain("$acme-iterate <request>");
        expect(skill).toContain("/acme-iterate <request>");
        expect(skill).toContain("poimen iterate probe --token <token>");
        expect(skill).toContain("POIMEN_ITERATE_START");
        expect(skill.indexOf("poimen iterate probe")).toBeLessThan(skill.indexOf("## Authoritative workflow"));
        expect(skill).not.toContain("poimen context phase-start");
        if (adapter === "claude-code") {
          expect(skill).toContain("disable-model-invocation: true");
          expect(skill).toContain('argument-hint: "<request>"');
        } else if (adapter === "codex") {
          expect(content(".agents/skills/acme-iterate/agents/openai.yaml")).toContain("allow_implicit_invocation: false");
        } else {
          const command = content(".gemini/commands/acme-iterate.toml");
          expect(command).toContain("human invoked /acme-iterate");
          expect(command).toContain('prompt = """\nPOIMEN_ITERATE_START {{args}}\n');
          expect(command).toContain("no request after the marker");
          expect(command.indexOf("poimen iterate probe")).toBeLessThan(command.indexOf("After success load"));
          expect(command).toContain(".acme/workflows/iterate.md");
        }
      }
    } finally {
      cleanup(root);
    }
  });

  it("requires fresh hook evidence, scoped context, verification and final review", () => {
    const contract = renderTokens(loadFramework().readText("workflows/iterate.md"), buildNamespaceContext("acme"), "iterate");
    expect(contract).toContain("$acme-knowledge --here");
    expect(contract).toContain("every active follow-up");
    expect(contract).toContain("poimen iterate status --token <token> --paths");
    expect(contract).toContain("poimen iterate record --token <token> --summary");
    expect(contract).toContain("poimen iterate end --token <token> --review");
    expect(contract).toContain("final review is mandatory");
    expect(contract).toContain("$acme-requirements");
  });
});
