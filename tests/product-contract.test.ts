import { afterEach, describe, expect, it } from "vitest";
import * as path from "node:path";
import * as fs from "node:fs";
import { fileURLToPath } from "node:url";
import { assessMcpReadiness } from "../src/recommendations/mcp-readiness.js";
import { validateScanRequest } from "../src/knowledge/scan-modes.js";
import { recommendInitialization } from "../src/recommendations/next-step.js";
import { loadAdapterDescriptor, loadFramework } from "../src/config/framework-loader.js";
import { buildNamespaceContext } from "../src/framework/namespace.js";
import { renderTokens } from "../src/framework/paths.js";
import { renderClaudeSkill } from "../src/rendering/claude-workflow-renderer.js";
import { renderPortableSkill } from "../src/rendering/portable-skill-renderer.js";
import { renderGeminiCommand } from "../src/rendering/gemini-command-renderer.js";
import { planAdapterFiles } from "../src/materialization/adapter-materializer.js";
import { cleanup, makeRepo } from "./helpers.js";

const materializationDirs: string[] = [];
afterEach(() => {
  while (materializationDirs.length) cleanup(materializationDirs.pop()!);
});

describe("approved product-contract enhancements", () => {
  it("keeps binary human questions selectable and default-Yes across product contracts", () => {
    const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const sources = [
      path.join(repositoryRoot, "framework"),
      path.join(repositoryRoot, "design"),
      path.join(repositoryRoot, "docs"),
      path.join(repositoryRoot, "README.md"),
      path.join(repositoryRoot, "scripts", "docs-lib.mjs"),
    ];
    const offenders: string[] = [];
    const staleDefault = /default[- ]?no|defaults? to no|defaulting to \*\*no\*\*|approval defaults to no/i;
    const inspect = (entryPath: string): void => {
      const stat = fs.statSync(entryPath);
      if (stat.isDirectory()) {
        for (const entry of fs.readdirSync(entryPath)) inspect(path.join(entryPath, entry));
        return;
      }
      if (!new Set([".md", ".mjs", ".js", ".json", ".html", ".css"]).has(path.extname(entryPath))) return;
      if (staleDefault.test(fs.readFileSync(entryPath, "utf8"))) offenders.push(path.relative(repositoryRoot, entryPath));
    };
    for (const source of sources) inspect(source);

    expect(offenders).toEqual([]);
    const rootInstructions = loadFramework().readText("templates/agents-root.md");
    expect(rootInstructions).toContain("native structured choice UI");
    expect(rootInstructions).toContain("`Yes` first and selected by default");
    expect(rootInstructions).toContain("Never require the human to type a");
  });

  it("recommends only task-relevant active-agent MCPs and never disables one", () => {
    const result = assessMcpReadiness("Review the remote PR and branch", "codex", [
      { capability: "source-control", provider: "github", agents: ["codex"], enabled: true, available: true, required: false },
      { capability: "design", provider: "figma", agents: ["codex"], enabled: true, available: true, required: false },
      { capability: "cloud", provider: "aws", agents: ["claude-code"], enabled: true, available: true, required: false },
    ]);
    expect(result.rows.map((row) => row.recommendation)).toEqual(["Recommended", "Not needed"]);
    expect(result.rows[1]?.reason).toContain("You may disable it for this session");
    expect(JSON.stringify(result)).not.toContain("automatically disable");
  });

  it("blocks required unavailable MCPs without fallback and warns with an optional fallback", () => {
    const blocked = assessMcpReadiness("Use Jira ticket evidence", "codex", [{
      capability: "issue-tracker", provider: "atlassian", agents: ["codex"],
      enabled: true, available: false, required: true,
    }]);
    expect(blocked.blocked).toBe(true);
    expect(blocked.rows[0]?.recommendation).toBe("Unavailable");
    const fallback = assessMcpReadiness("Use Jira ticket evidence", "codex", [{
      capability: "issue-tracker", provider: "atlassian", agents: ["codex"],
      enabled: true, available: false, required: false, fallback: "human-provided ticket export",
    }]);
    expect(fallback.blocked).toBe(false);
    expect(fallback.warnings).toHaveLength(1);
  });

  it.each(["full", "business", "technical"] as const)("validates %s scan mode", (mode) => {
    const scan = validateScanRequest(process.cwd(), { mode });
    expect(scan.completeCoverageEligible).toBe(mode === "full");
  });

  it("validates feature, changed, and paths modes and rejects missing mode arguments", () => {
    expect(validateScanRequest(process.cwd(), { mode: "feature", feature: "authentication" }).coverage)
      .toBe("Feature — authentication");
    expect(validateScanRequest(process.cwd(), { mode: "changed", hasCompatibleBaseline: true }).completeCoverageEligible)
      .toBe(false);
    expect(validateScanRequest(process.cwd(), { mode: "paths", paths: ["src", "tests"] }).paths)
      .toEqual(["src", "tests"]);
    expect(() => validateScanRequest(process.cwd(), { mode: "feature" })).toThrow(/--feature/);
    expect(() => validateScanRequest(process.cwd(), { mode: "paths" })).toThrow(/--path/);
    expect(() => validateScanRequest(process.cwd(), { mode: "changed" })).toThrow(/baseline/);
    expect(() => validateScanRequest(process.cwd(), {
      mode: "paths", paths: [path.resolve(process.cwd(), "..", "outside")],
    })).toThrow(/outside the repo boundary/);
  });

  it("shows all suitable agents but only verified local model mappings", () => {
    const ctx = loadFramework();
    const options = recommendInitialization(ctx, buildNamespaceContext("poimen"), {
      ai_agents: { "claude-code": { enabled: true }, codex: { enabled: true } },
    }, {
      agents: {
        "claude-code": {
          verification_status: "passed",
          model_mapping: { "frontier-long-horizon": "verified-local-model" },
          model_mapping_verification: {
            "frontier-long-horizon": { status: "passed", verified_at: "2026-07-24T00:00:00Z" },
          },
        },
        codex: {
          verification_status: "pending",
          model_mapping: { "frontier-long-horizon": "unverified-model" },
          model_mapping_verification: {
            "frontier-long-horizon": { status: "pending", verified_at: null },
          },
        },
      },
    }, "incrowd-api");
    expect(options).toHaveLength(2);
    expect(options.map((option) => option.resolvedModel)).toEqual(["verified-local-model", "Unavailable"]);
    expect(options.map((option) => option.command)).toEqual([
      "/poimen-init repo --id incrowd-api --scan full",
      "$poimen-init repo --id incrowd-api --scan full",
    ]);
  });

  it("materializes lifecycle-sensitive knowledge absence and the complete init decision", () => {
    const ctx = loadFramework();
    const ns = buildNamespaceContext("poimen");
    const launcher = renderPortableSkill(ctx, ns, ".poimen/workflows/init.md");
    const contract = renderTokens(ctx.readText("workflows/init.md"), ns, "workflows/init.md");
    expect(launcher).toContain("Load `.poimen/workflows/init.md` at startup");
    expect(launcher).not.toContain("Knowledge directory not created yet");
    expect(contract).toContain("Knowledge directory not created yet — expected before initialization");
    expect(contract).toContain("Knowledge output validation failed: the expected knowledge directory is missing");
    expect(contract).toMatch(/Permission, traversal, broken-link, or other accessibility failures are visible failures/);
    expect(contract).toContain("1. Approve knowledge");
    expect(contract).toContain("2. Review later");
    expect(contract).toContain("3. Request revisions");
    expect(contract).toContain("`repo-analyst` is a role, not an executable worker or subagent type");
    expect(contract).toContain("Never pass `repo-analyst` as an agent type");
    expect(contract).toContain("The init analysis has no mandatory worker");
    expect(contract).toContain("native structured choice UI, never as a free-text question");
    expect(contract).toContain("`Yes` first (recommended and selected by default)");
    expect(contract).toContain("Ask whether to proceed with source-content");
    expect(contract).toContain("poimen knowledge validate --repository-id <target-repository-id> --json");
    expect(contract).toContain("from the configured control repository");
    expect(contract).toContain("Automated validation: not run");
    expect(contract).toContain("overall validation state as `degraded`");
    expect(contract).toContain("manual structural verification separately");
    expect(contract).toContain("Do not add a validation-gap menu");
    expect(contract).toContain("approval must never rewrite");
    expect(contract).toContain("meaningful non-empty free-text feedback");
    expect(contract).toContain("preserve the previous valid draft");
    expect(contract).toContain("$poimen-knowledge-approve");
    expect(contract).toContain("/poimen-knowledge-approve");
    expect(contract).toMatch(/Do not\s+begin requirements or any other workflow/);
  });

  it("renders knowledge approval with default and custom namespaces", () => {
    const ctx = loadFramework();
    const source = ".poimen/workflows/knowledge-approve.md";
    const poimen = buildNamespaceContext("poimen");
    const konovo = buildNamespaceContext("konovo");
    const claude = renderClaudeSkill(ctx, poimen, source);
    const codex = renderPortableSkill(ctx, konovo, source);
    const gemini = renderGeminiCommand(ctx, konovo, source);

    expect(claude).toContain("# /poimen-knowledge-approve");
    expect(codex).toContain("Codex: $konovo-knowledge-approve");
    expect(gemini).toContain('name = "konovo-knowledge-approve"');
    const contract = renderTokens(ctx.readText("workflows/knowledge-approve.md"), konovo, source);
    for (const output of [claude, codex]) {
      expect(output).toContain("repo --id <repo-id>");
      expect(output).toContain("--here");
      expect(output).toMatch(/Do not begin requirements|do not invoke the next phase/i);
      expect(output).toContain("workflows/knowledge-approve.md");
    }
    expect(contract).toMatch(/exact validated knowledge\s+revision|exact reviewed revision/);
    expect(contract).toMatch(/sibling/i);
    expect(contract).toMatch(/stale, conflicted, changed|stale, or conflicted/);
    expect(contract).toContain("--repository-id <target-repository-id>");
    expect(contract).toContain("Automated validation: not run");
    expect(contract).toContain("Do not add a validation-gap decision menu");
    expect(contract).toContain("never changes the automated validation result");
    expect(gemini).toContain("Treat {{args}} as the human-supplied arguments");
    expect(gemini).toContain(".agents/skills/konovo-knowledge-approve/SKILL.md");
  });

  it("materializes knowledge-approve for every enabled adapter through catalog behavior", () => {
    const root = makeRepo();
    materializationDirs.push(root);
    const ctx = loadFramework();
    const ns = buildNamespaceContext("konovo");
    for (const adapter of ["claude-code", "codex", "gemini-cli", "github-copilot", "antigravity-cli"]) {
      const entries = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, adapter));
      const approvals = entries.filter((entry) => entry.path.includes("konovo-knowledge-approve"));
      expect(approvals.length, adapter).toBeGreaterThan(0);
      expect(approvals.every((entry) => entry.action === "CREATE"), adapter).toBe(true);
      expect(approvals.map((entry) => entry.desiredContent).join("\n"), adapter)
        .toContain("knowledge-approve");
      expect(approvals.map((entry) => entry.path).join("\n"), adapter).not.toContain("poimen-knowledge-approve");
    }
  });

  it("materializes namespace-aware Goal entry points for every registered adapter", () => {
    const root = makeRepo();
    materializationDirs.push(root);
    const ctx = loadFramework();
    const ns = buildNamespaceContext("konovo");
    expect(ctx.workflowCatalog.goal.kind).toBe("outcome");
    expect(Object.values(ctx.workflowCatalog).filter((entry) => entry.kind === "delivery").some((entry) => entry === ctx.workflowCatalog.goal)).toBe(false);
    for (const adapter of ["claude-code", "codex", "gemini-cli", "github-copilot", "antigravity-cli"]) {
      const entries = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, adapter));
      const generated = entries.filter((entry) => entry.path.includes("konovo-goal"));
      expect(generated.length, adapter).toBeGreaterThan(0);
      expect(generated.every((entry) => entry.action === "CREATE"), adapter).toBe(true);
      expect(generated.map((entry) => entry.path).join("\n"), adapter).not.toContain("poimen-goal");
      expect(generated.map((entry) => entry.desiredContent).join("\n"), adapter).toMatch(/outside the lifecycle|outside lifecycle|bounded outcome/i);
    }
  });

  it("materializes only active workers and safely previews managed legacy removal", () => {
    const root = makeRepo(); materializationDirs.push(root);
    const ctx = loadFramework(); const ns = buildNamespaceContext("poimen");
    const legacyPath = path.join(root, ".codex/agents/atlassian-context-agent.toml");
    fs.mkdirSync(path.dirname(legacyPath), { recursive: true });
    fs.writeFileSync(legacyPath, "# poimen:generated source=.poimen/workers/atlassian-context-agent.md renderer=codex/worker-rendering\n");
    const managed = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, "codex"));
    expect(managed.find((entry) => entry.path.endsWith("atlassian-context-agent.toml"))?.action).toBe("DELETE");
    expect(managed.filter((entry) => /^\.codex\/agents\/[^/]+\.toml$/.test(entry.path) && entry.action === "CREATE")).toHaveLength(11);
    expect(managed.find((entry) => entry.path.endsWith("integration-agent.toml"))?.desiredContent).toContain("mcp_servers = {}");
    fs.writeFileSync(legacyPath, "# user-owned custom agent\n");
    const unmanaged = planAdapterFiles(ctx, { root }, ns, loadAdapterDescriptor(ctx, "codex"));
    expect(unmanaged.find((entry) => entry.path.endsWith("atlassian-context-agent.toml"))?.action).toBe("PRESERVE");
  });
});
