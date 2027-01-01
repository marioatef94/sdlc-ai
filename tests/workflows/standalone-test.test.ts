import { describe, expect, it } from "../test-api.js";
import { parseStandaloneTestArgs, STANDALONE_TEST_TYPES } from "../../src/workflows/standalone-test.js";
import { parseWorkspaceLifecycleArgs, WORKSPACE_LIFECYCLE_COMMANDS } from "../../src/workflows/workspace-lifecycle.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { renderClaudeSkill } from "../../src/rendering/claude-workflow-renderer.js";
import { renderPortableSkill } from "../../src/rendering/portable-skill-renderer.js";
import { renderGeminiCommand } from "../../src/rendering/gemini-command-renderer.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { FRAMEWORK_SRC, cleanup, makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";

describe("standalone testing", () => {
  it("parses all six types without task context", () => {
    for (const type of STANDALONE_TEST_TYPES) {
      const args = type === "feature" ? [type, "--scope", "authentication"] : type === "custom" ? [type, "Validate password reset"] : [type];
      expect(parseStandaloneTestArgs(args).type).toBe(type);
    }
    expect(parseStandaloneTestArgs(["custom", "Validate password reset", "--repo", "api"])).toMatchObject({ objective: "Validate password reset", repositories: ["api"] });
    expect(parseStandaloneTestArgs(["regression", "--scope", "user-authentication", "--env", "staging"])).toMatchObject({ scope: "user-authentication", environment: "staging" });
  });

  it("rejects invalid or incomplete requests", () => {
    for (const args of [[], ["unknown"], ["custom"], ["feature"], ["smoke", "--scope"], ["full", "--unexpected"], ["smoke", "--env"], ["smoke", "--env", "staging", "--env", "prod"]]) {
      expect(() => parseStandaloneTestArgs(args)).toThrow();
    }
  });

  it("keeps lifecycle and utility catalog identities separate in native renderers", () => {
    const ctx = loadFramework();
    const ns = buildNamespaceContext("poimen");
    expect(ctx.workflowCatalog.testing!.kind).toBe("delivery");
    expect(ctx.workflowCatalog["standalone-test"]!.kind).toBe("utility");
    expect(ctx.workflowCatalog["workspace-lifecycle"]!.kind).toBe("router");
    expect(ctx.workflowCatalog.testing!.claude_invocation).toBe("/{{commands.skill_prefix}}-test");
    expect(ctx.workflowCatalog["standalone-test"]!.claude_invocation).toBe("/test");
    const contract = ".poimen/workflows/standalone-test.md";
    expect(renderClaudeSkill(ctx, ns, contract)).toContain("name: test");
    expect(renderPortableSkill(ctx, ns, contract)).toContain("name: test");
    expect(renderGeminiCommand(ctx, ns, contract)).toContain('name = "test"');
    expect(ctx.readText("workflows/testing.md")).toContain("current task");
    expect(renderClaudeSkill(ctx, ns, ".poimen/workflows/workspace-lifecycle.md")).toContain("name: workspace-lifecycle");
  });

  it("routes only explicit catalog-backed lifecycle commands", () => {
    for (const command of WORKSPACE_LIFECYCLE_COMMANDS) expect(parseWorkspaceLifecycleArgs([command]).command).toBe(command);
    expect(parseWorkspaceLifecycleArgs(["testing", "--resume"])).toEqual({ command: "testing", args: ["--resume"] });
    for (const command of [[], ["test", "smoke"], ["goal"], ["iterate"], ["not-a-phase"]]) expect(() => parseWorkspaceLifecycleArgs(command)).toThrow();
  });

  it("renders a distinct report with unavailable evidence and escaped content", async () => {
    const renderer = await import(pathToFileURL(path.join(FRAMEWORK_SRC, "reporting", "render-standalone-testing-report.mjs")).href);
    const data = { schema_version: 1, run_id: "TEST-1", type: "smoke", requested_scope: "app", resolved_scope: "app", environment: "local", repositories: ["app"], summary: "One unavailable check", checks: [{ id: "C1", area: "<auth>", technique: "browser", status: "UNAVAILABLE", summary: "No browser", evidence: [] }], exclusions: [], limitations: ["No browser"], human_only_validation: [] };
    const html = renderer.renderStandaloneTestingReport(data);
    expect(html).toContain("Standalone Testing Report");
    expect(html).toContain("UNAVAILABLE");
    expect(html).toContain("&lt;auth&gt;");
    expect(html).not.toContain("<auth>");
    expect(() => renderer.renderStandaloneTestingReport({ ...data, checks: [{ ...data.checks[0], status: "EXECUTED-PASS" }] })).toThrow();
    const fixture = JSON.parse(fs.readFileSync(path.join(FRAMEWORK_SRC, "reporting", "fixtures", "standalone-regression-demo.json"), "utf8"));
    const demo = renderer.renderStandaloneTestingReport(fixture);
    expect(renderer.renderStandaloneTestingReport(fixture)).toBe(demo);
    expect(() => new SchemaValidator(loadFramework()).assertValid("standalone-testing-report.schema.json", fixture, "demo fixture")).not.toThrow();
    expect(demo).toContain("SYNTHETIC DOCUMENTATION DATA");
    expect(demo).toContain("Failure classification");
    expect(demo).toContain("Severity");
    expect(demo).toContain("Selected techniques");
    expect(demo).toContain("Evidence status distribution · 4 checks");
    expect(demo).toContain("Review first");
    expect(demo).toContain("Failures need review");
    expect(demo).toContain('href="#check-RESET-01"');
    expect(demo).toContain("href=\"evidence/reset-browser.txt\"");
    expect(demo).not.toContain("Lifecycle Testing Report");
    expect(JSON.stringify(fixture)).not.toMatch(/[A-Z]:\\\\Users\\\\|\/Users\/|BEGIN PRIVATE KEY/);
    expect(fs.existsSync(path.join(FRAMEWORK_SRC, "schemas", "standalone-testing-report.schema.json"))).toBe(true);
  });

  it("materializes direct standalone entry points and reports a foreign naming collision", async () => {
    const root = makeRepo();
    try {
      expect(await runConfigCommand(root, { agent: ["claude-code", "codex", "gemini-cli"], dryRun: false, yes: true }, makeDeps().deps)).toBe(0);
      expect(fs.existsSync(path.join(root, ".claude/skills/test/SKILL.md"))).toBe(true);
      expect(fs.existsSync(path.join(root, ".agents/skills/test/SKILL.md"))).toBe(true);
      expect(fs.existsSync(path.join(root, ".agents/skills/test/agents/openai.yaml"))).toBe(true);
      expect(fs.existsSync(path.join(root, ".gemini/commands/test.toml"))).toBe(true);
      expect(fs.existsSync(path.join(root, ".claude/skills/poimen-test/SKILL.md"))).toBe(true);
      expect(fs.existsSync(path.join(root, ".claude/skills/workspace-lifecycle/SKILL.md"))).toBe(true);
      expect(fs.existsSync(path.join(root, ".agents/skills/workspace-lifecycle/agents/openai.yaml"))).toBe(true);
      expect(fs.existsSync(path.join(root, ".gemini/commands/workspace-lifecycle.toml"))).toBe(true);
    } finally { cleanup(root); }

    const conflict = makeRepo();
    try {
      const target = path.join(conflict, ".claude/skills/test/SKILL.md");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, "Foreign test skill\n");
      const deps = makeDeps();
      const result = await runConfigCommand(conflict, { agent: ["claude-code"], dryRun: false, yes: true }, deps.deps);
      expect(result).toBe(1);
      expect(deps.output.join("\n")).toContain("BLOCKED");
      expect(fs.readFileSync(target, "utf8")).toBe("Foreign test skill\n");
    } finally { cleanup(conflict); }
  });
});
