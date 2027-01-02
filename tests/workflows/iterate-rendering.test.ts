import { describe, expect, it } from "../test-api.js";
import { loadAdapterDescriptor, loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { renderTokens } from "../../src/framework/paths.js";
import { planAdapterFiles } from "../../src/materialization/adapter-materializer.js";
import { writeWorkflows } from "../../src/guarded/policy.js";
import { cleanup, makeRepo } from "../helpers.js";

describe("Guarded native entry points", () => {
  it.each(["codex", "claude-code", "gemini-cli"])("routes every code-changing workflow to a scoped launch on %s", adapter => {
    const root = makeRepo();
    try {
      const ctx = loadFramework();
      const ns = buildNamespaceContext("acme");
      const entries = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, adapter));
      function content(path: string) {
        const entry = entries.find(candidate => candidate.path === path);
        expect(entry?.action, path).toBe("CREATE");
        return entry!.desiredContent!;
      }
      for (const workflow of writeWorkflows) {
        const entry = ctx.workflowCatalog[workflow]!;
        const name = renderTokens(entry.codex_invocation, ns, workflow).slice(1);
        const skill = content(`${adapter === "claude-code" ? ".claude" : ".agents"}/skills/${name}/SKILL.md`);
        const generated = [skill, renderTokens(ctx.readText(entry.contract), ns, workflow)];
        if (adapter === "gemini-cli") {
          const command = content(`.gemini/commands/${name}.toml`);
          expect(command).toContain("human invoked /" + name);
          expect(command).toContain("{{args}}");
          expect(command).toContain(".acme/workflows/" + workflow + ".md");
          generated.push(command);
        }
        expect(skill).toContain(".acme/workflows/" + workflow + ".md");
        expect(skill).not.toContain("## Runtime model routing");
        expect(skill).not.toContain("immediately load and execute the next phase");
        expect(skill).toContain("Never start the worker from this native conversation");
        expect(skill.indexOf("poimen launch")).toBeLessThan(skill.indexOf("## Authoritative workflow"));
        for (const text of generated) {
          expect(text).toContain("poimen setup --local");
          expect(text).toContain("poimen iterate start --agent <id> --scope <path> --intent");
          expect(text).toContain("poimen launch --workflow " + workflow + " --session <session> --generation <n> --agent <id>");
          expect(text).toContain("--image sha256:");
          expect(text).toContain("--request");
          expect(text).toContain("--edit");
          if (workflow === "implementation" || workflow === "testing") expect(text).toContain("--task <task-id>");
          if (workflow === "goal") {
            expect(text).toContain("--goal <goal-id>");
            expect(text).toContain("existing eligible Goal in `in_progress` status");
          }
          if (workflow === "testing" || workflow === "standalone-test") {
            expect(text).toContain("Never pass `--edit`");
            expect(text).not.toContain("Append `--edit`");
          }
          expect(text).toContain("Never edit the checkout or run shell commands");
          expect(text).not.toContain("poimen iterate probe");
        }
        if (workflow === "iterate") {
          expect(skill).toContain("$acme-iterate <request>");
          expect(skill).toContain("/acme-iterate <request>");
          expect(skill).not.toContain("poimen context phase-start");
          if (adapter === "claude-code") {
            expect(skill).toContain("disable-model-invocation: true");
            expect(skill).toContain('argument-hint: "<request>"');
          } else if (adapter === "codex") {
            expect(content(".agents/skills/acme-iterate/agents/openai.yaml")).toContain("allow_implicit_invocation: false");
          }
        }
      }
    } finally {
      cleanup(root);
    }
  });

  it("keeps Iterate scoped to a private session with human review and closure", () => {
    const contract = renderTokens(loadFramework().readText("workflows/iterate.md"), buildNamespaceContext("acme"), "iterate");
    expect(contract).toContain("$acme-knowledge --here");
    expect(contract).toContain("latest read receipt");
    expect(contract).toContain("poimen iterate review --session <id>");
    expect(contract).toContain("poimen iterate end --session <id> --generation <n>");
    expect(contract).toContain("final review is mandatory");
    expect(contract).toContain("$acme-requirements");
  });
});
