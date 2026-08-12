import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { cleanup, makeRepo } from "../helpers.js";
import { loadAdapterDescriptor, loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { planAdapterFiles } from "../../src/materialization/adapter-materializer.js";
import { parseMaintenanceArguments } from "../../src/workflows/maintenance-scope.js";

const ctx = loadFramework();
const dirs: string[] = [];
const contract = (id: "add-skill" | "add-guardrail") => ctx.readText(`workflows/${id}.md`);

afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

function planned(adapter: string, namespace = "poimen") {
  const root = makeRepo();
  dirs.push(root);
  return planAdapterFiles(ctx, { root }, buildNamespaceContext(namespace), loadAdapterDescriptor(ctx, adapter));
}

describe("scope-aware maintenance authoring", () => {
  it("keeps canonical human-invoked maintenance workflows without an add-guard alias", () => {
    const catalog = parseYaml(ctx.readText("workflows/catalog.yaml")) as any;
    for (const id of ["add-skill", "add-guardrail"]) {
      expect(catalog.workflows[id].kind).toBe("maintenance");
      expect(catalog.workflows[id].contract).toBe(`.poimen/workflows/${id}.md`);
      expect(contract(id as "add-skill" | "add-guardrail")).toContain("Explicitly human-invoked only");
      expect(contract(id as "add-skill" | "add-guardrail")).toContain("never starts another workflow");
      expect(contract(id as "add-skill" | "add-guardrail")).toContain("Core Guardrail Kernel");
    }
    expect(catalog.workflows["add-guard"]).toBeUndefined();
    expect(ctx.readText("workflows/catalog.yaml")).not.toMatch(/\badd-guard:\s*$/m);
  });

  it("parses omitted, explicit global, and explicit project scope deterministically", () => {
    expect(parseMaintenanceArguments(["create", "a", "skill"])).toEqual({ scope: "global", request: ["create", "a", "skill"] });
    expect(parseMaintenanceArguments(["--scope", "global", "create"])).toEqual({ scope: "global", request: ["create"] });
    expect(parseMaintenanceArguments(["--scope", "project", "create"])).toEqual({ scope: "project", request: ["create"] });
  });

  it("rejects unknown, missing, equals-form, conflicting, and request-less scope input", () => {
    for (const args of [
      ["--scope", "machine", "create"],
      ["--scope"],
      ["--scope=project", "create"],
      ["--scope", "global", "--scope", "project", "create"],
      ["--scope", "project"],
    ]) expect(() => parseMaintenanceArguments(args)).toThrow(/Usage: \[--scope global\|project\] <request>/);
  });

  it("defines exact mutation-plan ordering, selectable default-Yes approval, and honest evidence", () => {
    for (const id of ["add-skill", "add-guardrail"] as const) {
      const text = contract(id);
      const ordered = [
        "Parse the human request", "Parse and validate `--scope`", "Resolve an omitted scope to `global`",
        "Resolve the active namespace and repository identity", "Build an exact bounded mutation plan",
        "Show the resolved Scope", "defaulting to **Yes**", "Apply only the approved mutation plan",
        "Run focused validation", "Report EXECUTED, INSPECTED, PROPOSED, and UNAVAILABLE evidence separately",
        "Stop without starting another workflow",
      ];
      for (let i = 1; i < ordered.length; i += 1) expect(text.indexOf(ordered[i - 1]!)).toBeLessThan(text.indexOf(ordered[i]!));
      expect(text).toContain("native structured choice UI");
      expect(text).toContain("never require a free-text yes/no response");
      expect(text).toContain("Never silently fall back");
    }
  });

  it("routes global and project skills to non-overlapping owners via the poimen skill CLI", () => {
    const text = contract("add-skill");
    expect(text).toContain("`<POIMEN_HOME>/skills/<skill-id>/skill.yaml`");
    expect(text).toContain("`.<namespace>-project/skills/<skill-id>/`");
    expect(text).toContain("collisions with built-in workflow IDs");
    expect(text).toContain("Registered external repositories are read-only references");
    expect(text).toContain("Global scope never writes local");
    expect(text).toContain("poimen skill add");
    expect(text).toContain("POIMEN_HOME");
    expect(text).not.toContain("framework source checkout");
  });

  it("routes global and project guardrails with distinct IDs and restrictive precedence", () => {
    const text = contract("add-guardrail");
    expect(text).toContain("`framework/guardrails/<category>.yaml`");
    expect(text).toContain("`.<namespace>-project/guardrails.md`");
    expect(text).toContain("next non-colliding `PG-###` ID");
    expect(text).toContain("next non-colliding `PRJ-###` ID");
    expect(text).toContain("never weaken, replace, bypass");
    expect(text).toContain("`ADVISORY` or `DEFERRED`");
    expect(text).toContain("Project scope never edits `framework/guardrails/**`");
  });

  it.each(["poimen", "acme"])("materializes protected namespace-aware maintenance surfaces for %s", (namespace) => {
    const prefix = namespace;
    const claude = planned("claude-code", namespace);
    for (const id of ["add-skill", "add-guardrail"]) {
      const entry = claude.find((item) => item.path === `.claude/skills/${prefix}-${id}/SKILL.md`);
      expect(entry?.desiredContent).toContain('argument-hint: "[--scope global|project] <request>"');
      expect(entry?.desiredContent).toContain("disable-model-invocation: true");
    }

    for (const adapter of ["codex", "gemini-cli", "antigravity-cli", "github-copilot"]) {
      const plan = planned(adapter, namespace);
      // add-guardrail keeps the shared "[--scope global|project] <request>" invocation hint.
      const guardrailPortable = plan.find((item) => item.path === `.agents/skills/${prefix}-add-guardrail/SKILL.md`);
      expect(guardrailPortable?.desiredContent).toContain(`$${prefix}-add-guardrail [--scope global|project] <request>`);
      expect(guardrailPortable?.desiredContent).toContain("Omitted `--scope` resolves to `global`");
      // add-skill is superseded by the `poimen skill` CLI: its portable launcher is now a bare
      // invocation (no --scope argument hint), since the contract itself performs no write and
      // instead redirects to `poimen skill add`/`poimen skill remove`.
      const skillPortable = plan.find((item) => item.path === `.agents/skills/${prefix}-add-skill/SKILL.md`);
      expect(skillPortable?.desiredContent).toContain(`$${prefix}-add-skill`);
      expect(skillPortable?.desiredContent).not.toContain(`$${prefix}-add-skill [--scope global|project] <request>`);
      expect(skillPortable?.desiredContent).toContain("Omitted `--scope` resolves to `global`");
      expect(skillPortable?.desiredContent).toContain("poimen skill add");

      for (const id of ["add-skill", "add-guardrail"]) {
        const policy = plan.find((item) => item.path === `.agents/skills/${prefix}-${id}/agents/openai.yaml`);
        if (adapter === "codex") expect(policy?.desiredContent).toContain("allow_implicit_invocation: false");
        else expect(policy).toBeUndefined();
      }
      if (adapter === "gemini-cli") {
        const command = plan.find((item) => item.path === `.gemini/commands/${prefix}-add-skill.toml`);
        expect(command?.desiredContent).toContain("Treat {{args}} as the human-supplied arguments");
        expect(command?.desiredContent).toContain(`.agents/skills/${prefix}-add-skill/SKILL.md`);
      } else {
        expect(plan.some((item) => item.path.startsWith(".gemini/commands/"))).toBe(false);
      }
    }
  });

  it("keeps generated project paths out of runtime/local ownership and preserves the executable name", () => {
    for (const id of ["add-skill", "add-guardrail"] as const) {
      const text = contract(id);
      expect(text).toContain("user-home");
      expect(text).toContain("dependency cache");
      expect(text).toContain("registered external");
      expect(text).toContain(".<namespace>-local/");
    }
    expect(ctx.readText("poimen.yaml")).toContain("poimen:");
    expect(ctx.readText("workflows/catalog.yaml")).toContain("/{{commands.skill_prefix}}-add-guardrail");
  });
});
