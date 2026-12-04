import { describe, expect, it, afterEach } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { loadAdapterDescriptor, loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { renderTokens } from "../../src/framework/paths.js";
import { createVersionProbe } from "../../src/utils/process-detection.js";
import { renderClaudeWorker } from "../../src/rendering/claude-worker-renderer.js";
import type { FrameworkContext } from "../../src/types/index.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

function repo(): string {
  const r = makeRepo();
  dirs.push(r);
  return r;
}

async function applyConfig(r: string, overrides = {}, agent = "claude-code") {
  const t = makeDeps(overrides);
  const code = await runConfigCommand(r, { agent: [agent], dryRun: false, yes: false }, t.deps);
  return { code, ...t };
}

function internalAdapterTestContext(...agents: string[]): FrameworkContext {
  const ctx = loadFramework();
  return {
    ...ctx,
    adapterCatalog: {
      ...ctx.adapterCatalog,
      ...Object.fromEntries(agents.map((agent) => [
        agent,
        { ...ctx.adapterCatalog[agent]!, release_support: "beta" },
      ])),
    },
  };
}

async function applyInternalAdapterConfig(r: string, overrides: object, agent: string) {
  const t = makeDeps(overrides);
  const code = await runConfigCommand(
    r,
    { agent: [agent], dryRun: false, yes: false },
    t.deps,
    internalAdapterTestContext(agent),
  );
  return { code, ...t };
}

function ctxIsInternal(agent: string): boolean {
  return loadFramework().adapterCatalog[agent]?.release_support !== "beta";
}

describe("poimen config", () => {
  it("dry-run writes nothing: full directory snapshot is identical", async () => {
    const r = repo();
    const before = snapshot(r);
    const { deps, output } = makeDeps();
    const code = await runConfigCommand(r, { agent: ["claude-code"], dryRun: true, yes: false }, deps);
    expect(code).toBe(0);
    expect(output.join("\n")).toContain("Dry run: no files were changed.");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("dry-run preview contains the exact generated files (descriptor-driven)", async () => {
    const r = repo();
    const { deps, output } = makeDeps();
    await runConfigCommand(r, { agent: ["claude-code"], dryRun: true, yes: false }, deps);
    const text = output.join("\n");
    for (const p of [
      ".poimen-project/project.yaml",
      ".poimen-project/guardrails.md",
      ".poimen-local/config.yaml",
      "AGENTS.md",
      "CLAUDE.md",
      ".claude/settings.json",
      ".claude/skills/poimen-plan/SKILL.md",
      ".claude/skills/poimen-tasks/SKILL.md",
      ".claude/agents/core/readiness-validator.md",
      ".gitignore",
    ]) {
      expect(text).toContain(p);
    }
  });

  it("aborts without writing when a reviewed file changes during confirmation (SEC-08)", async () => {
    const r = repo();
    const edited = "# My own notes, written while the prompt was open\n";
    const { code, errors } = await applyConfig(r, { confirm: async (question: string) => { if (/Apply these Poimen configuration changes/.test(question)) fs.writeFileSync(path.join(r, "AGENTS.md"), edited); return true; } });
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("AGENTS.md");
    expect(fs.readFileSync(path.join(r, "AGENTS.md"), "utf8")).toBe(edited);
    expect(fs.existsSync(path.join(r, ".poimen"))).toBe(false);
  });

  it("aborts when a reviewed file changes during the preview interaction, before the final confirmation (R03)", async () => {
    const r = repo();
    const edited = "# Edited while the preview was open\n";
    let first = true;
    const { code, errors } = await applyConfig(r, { confirm: async () => { if (first) { first = false; fs.writeFileSync(path.join(r, "AGENTS.md"), edited); } return true; } });
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("AGENTS.md");
    expect(fs.readFileSync(path.join(r, "AGENTS.md"), "utf8")).toBe(edited);
  });

  it("rejection writes nothing and reports cancellation", async () => {
    const r = repo();
    const before = snapshot(r);
    const { code, output } = await applyConfig(r, { confirm: async () => false });
    expect(code).toBe(1);
    expect(output.join("\n")).toContain("Configuration cancelled.");
    expect(output.join("\n")).toContain("No files were changed.");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("non-interactive terminal fails safely instead of assuming approval", async () => {
    const r = repo();
    const before = snapshot(r);
    const { code, errors } = await applyConfig(r, { isInteractive: () => false });
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("not interactive");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("apply generates core files and Claude files per the descriptor inventory", async () => {
    const r = repo();
    const { code } = await applyConfig(r);
    expect(code).toBe(0);
    for (const p of [
      ".poimen-project/project.yaml",
      ".poimen-project/guardrails.md",
      ".poimen-local/config.yaml",
      "AGENTS.md",
      "CLAUDE.md",
      ".claude/settings.json",
      ".gitignore",
    ]) {
      expect(fs.existsSync(path.join(r, p)), p).toBe(true);
    }
    // Descriptor is authoritative: every declared file exists.
    const ns = buildNamespaceContext("poimen");
    const ctx = loadFramework();
    const descriptor = loadAdapterDescriptor(ctx, "claude-code");
    const activeWorkerContracts = new Set(Object.values(ctx.workerCatalog).map((worker) => worker.contract));
    for (const decl of descriptor.generated_files.filter((entry) => !entry.renderer.endsWith("/worker-rendering.md") || activeWorkerContracts.has(entry.source_contract))) {
      const resolvedPath = renderTokens(decl.path, ns, decl.path);
      expect(fs.existsSync(path.join(r, resolvedPath)), resolvedPath).toBe(true);
    }
    // Only the SELECTED adapter is materialized; config creates no knowledge and no tasks.
    expect(fs.existsSync(path.join(r, ".codex"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".agents"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".poimen-project", "knowledge"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".poimen-project", "tasks"))).toBe(false);
    // Skills are manual-only with valid frontmatter.
    const skill = fs.readFileSync(path.join(r, ".claude/skills/poimen-plan/SKILL.md"), "utf8");
    expect(skill.startsWith("---\n")).toBe(true);
    expect(skill).toContain("disable-model-invocation: true");
    expect(skill).toContain("## Stop condition");
    expect(skill).toContain("Load `.poimen/workflows/plan.md` at startup");
    expect(skill).not.toContain("## Prohibited actions");
    expect(skill).not.toContain("phase_result");
    const workspaceKnowledgeSkill = fs.readFileSync(path.join(r, ".claude/skills/poimen-knowledge/SKILL.md"), "utf8");
    expect(workspaceKnowledgeSkill).toContain('argument-hint: "[repo --id <repo-id> | --here] [--scan <mode>] [mode options]"');
    expect(workspaceKnowledgeSkill).toContain("begin requirements");
    expect(workspaceKnowledgeSkill).not.toContain("## MCP readiness");
    const requirementsSkill = fs.readFileSync(path.join(r, ".claude/skills/poimen-requirements/SKILL.md"), "utf8");
    expect(requirementsSkill).toContain('argument-hint: \'[--mode <manual|auto>] [--phase <full|custom>] [--repo <repo-id> ...] ["<request>" | --file <path>]\'');
    expect(requirementsSkill).toContain("manual` — default when `--mode` is omitted");
    expect(requirementsSkill).toContain("auto` — explicit task-local opt-in");
    expect(requirementsSkill).toContain("render the complete agent-facing progress checklist");
    expect(requirementsSkill).toContain("immediately load and execute the next phase contract");
    expect(requirementsSkill).toContain("Do not stop, ask the human to invoke the next command");
    expect(requirementsSkill).toContain("disable-model-invocation: true");
    const requirementsContract = fs.readFileSync(path.join(r, ".poimen/workflows/requirements.md"), "utf8");
    expect(requirementsContract).toContain("`WAITING_FOR_HUMAN` condition, not terminal");
    expect(requirementsContract).toContain("Use an isolated Git worktree (optional)");
    expect(requirementsContract).toContain("pressing Enter selects nothing");
    const tasksSkill = fs.readFileSync(path.join(r, ".claude/skills/poimen-tasks/SKILL.md"), "utf8");
    expect(tasksSkill).toContain("Load `.poimen/workflows/tasks.md` at startup");
    expect(tasksSkill).toContain("disable-model-invocation: true");
    const workspaceKnowledgeContract = fs.readFileSync(path.join(r, ".poimen/workflows/workspace-knowledge.md"), "utf8");
    expect(workspaceKnowledgeContract).toContain("repo --id <registered-repo-id>");
    expect(workspaceKnowledgeContract).toContain("--feature <name>");
    expect(workspaceKnowledgeContract).toContain("Two independent human confirmations");
    expect(workspaceKnowledgeContract).toContain("exact evidence-driven artifact plan");
    expect(workspaceKnowledgeContract).toContain("No duplicated detailed knowledge");
    expect(workspaceKnowledgeContract).toContain("Approve knowledge");
    expect(workspaceKnowledgeContract).toContain("Review later");
    expect(workspaceKnowledgeContract).toContain("Request revisions");
    expect(workspaceKnowledgeContract).toContain("--repository-id <target-repository-id>");
    expect(workspaceKnowledgeContract).toContain("Automated validation: not run");
    expect(workspaceKnowledgeContract).toContain("Do not add a validation-gap menu");
    // Workers carry the three-field return contract and untrusted-input handling.
    const worker = fs.readFileSync(path.join(r, ".claude/agents/integrations/integration-agent.md"), "utf8");
    expect(worker).toContain("STATUS:");
    expect(worker).toContain("## Untrusted-input handling");
    expect(worker).toContain("tools: Read, Grep, Glob");
    expect(worker).not.toContain("mcp__");
    const readonlyWorker = fs.readFileSync(path.join(r, ".claude/agents/core/readiness-validator.md"), "utf8");
    expect(readonlyWorker).toContain("tools: Read, Grep, Glob\n");
    expect(fs.existsSync(path.join(r, ".claude/skills/poimen-add-skill/SKILL.md"))).toBe(false);
    const addGuardrail = fs.readFileSync(path.join(r, ".claude/skills/poimen-add-guardrail/SKILL.md"), "utf8");
    expect(addGuardrail).toContain("Poimen project maintenance (add-guardrail)");
    expect(addGuardrail).toContain("workflows/add-guardrail.md");
    expect(fs.readFileSync(path.join(r, ".poimen/workflows/add-guardrail.md"), "utf8")).toContain("PG-018");
  });

  it("renders one provider-neutral integration worker without static MCP access", () => {
    const worker = renderClaudeWorker(loadFramework(), buildNamespaceContext("poimen"), ".poimen/workers/integration-agent.md");
    expect(worker).toContain("tools: Read, Grep, Glob");
    expect(worker).toContain("fresh, validated invocation-local scoped profile");
    expect(worker).toContain("Never inherit the parent's broader MCP access");
    expect(worker).not.toContain("mcpServers:");
    expect(worker).not.toContain("mcp__");
  });

  it("excludes deprecated provider workers from active Claude materialization", async () => {
    const r = repo();
    const { code } = await applyConfig(r, {}, "claude-code");
    expect(code).toBe(0);
    for (const legacy of ["atlassian-context-agent", "github-repo-agent", "aws-evidence-agent", "figma-design-agent", "playwright-test-agent"]) {
      expect(fs.existsSync(path.join(r, `.claude/agents/integrations/${legacy}.md`))).toBe(false);
    }
    expect(fs.existsSync(path.join(r, ".claude/agents/integrations/integration-agent.md"))).toBe(true);
  });

  it("apply generates OpenAI Codex files under .codex and shared .agents skills", async () => {
    const r = repo();
    const { code } = await applyConfig(r, {}, "codex");
    expect(code).toBe(0);
    for (const p of [
      ".poimen-project/project.yaml",
      ".poimen-local/config.yaml",
      "AGENTS.md",
      ".codex/config.toml",
      ".agents/skills/poimen-plan/SKILL.md",
      ".agents/skills/poimen-plan/agents/openai.yaml",
      ".agents/skills/poimen-tasks/SKILL.md",
      ".agents/skills/poimen-tasks/agents/openai.yaml",
      ".agents/skills/poimen-add-guardrail/SKILL.md",
      ".agents/skills/poimen-add-guardrail/agents/openai.yaml",
      ".codex/agents/context-validator.toml",
    ]) {
      expect(fs.existsSync(path.join(r, p)), p).toBe(true);
    }
    expect(fs.existsSync(path.join(r, ".agents/skills/poimen-add-skill/SKILL.md"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".agents/skills/poimen-add-skill/agents/openai.yaml"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(r, "CLAUDE.md"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".gemini"))).toBe(false);
    expect(fs.existsSync(path.join(r, "GEMINI.md"))).toBe(false);

    const proj = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
    expect(proj.ai_agents.codex.enabled).toBe(true);
    const local = parseYaml(fs.readFileSync(path.join(r, ".poimen-local/config.yaml"), "utf8"));
    expect(local.agents.codex.verification_status).toBe("pending");

    const skill = fs.readFileSync(path.join(r, ".agents/skills/poimen-plan/SKILL.md"), "utf8");
    expect(skill).toContain("Codex: $poimen-plan");
    expect(skill).toContain("Slash-command agents: /poimen-plan");
    expect(skill).toContain("Confirm this entry point was human-invoked, or load persisted task-local auto authorization");
    expect(skill).toContain("On `NEXT (auto)`, immediately load and execute the next phase contract in this same active task");
    expect(skill).not.toContain("## MCP readiness");
    const tasksSkill = fs.readFileSync(path.join(r, ".agents/skills/poimen-tasks/SKILL.md"), "utf8");
    expect(tasksSkill).toContain("Codex: $poimen-tasks");
    expect(parseYaml(fs.readFileSync(path.join(r, ".agents/skills/poimen-tasks/agents/openai.yaml"), "utf8")).policy.allow_implicit_invocation).toBe(false);
    const workspaceKnowledge = fs.readFileSync(path.join(r, ".agents/skills/poimen-knowledge/SKILL.md"), "utf8");
    expect(workspaceKnowledge).toContain("## Usage");
    expect(workspaceKnowledge).toContain("<native-knowledge> --help");
    const policy = parseYaml(fs.readFileSync(path.join(r, ".agents/skills/poimen-plan/agents/openai.yaml"), "utf8"));
    expect(policy.policy.allow_implicit_invocation).toBe(false);
    const maintenancePolicy = parseYaml(fs.readFileSync(path.join(r, ".agents/skills/poimen-add-guardrail/agents/openai.yaml"), "utf8"));
    expect(maintenancePolicy.policy.allow_implicit_invocation).toBe(false);
    const worker = fs.readFileSync(path.join(r, ".codex/agents/context-validator.toml"), "utf8");
    expect(worker).toContain('sandbox_mode = "read-only"');
    expect(worker).toContain("developer_instructions =");
  });

  it("apply generates Gemini CLI files under GEMINI.md and .gemini plus shared skills", async () => {
    const r = repo();
    const { code } = await applyConfig(r, {}, "gemini-cli");
    expect(code).toBe(0);
    for (const p of [
      ".poimen-project/project.yaml",
      ".poimen-local/config.yaml",
      "AGENTS.md",
      "GEMINI.md",
      ".gemini/settings.json",
      ".gemini/commands/poimen-plan.toml",
      ".gemini/commands/poimen-add-guardrail.toml",
      ".gemini/agents/context-validator.md",
      ".agents/skills/poimen-plan/SKILL.md",
    ]) {
      expect(fs.existsSync(path.join(r, p)), p).toBe(true);
    }
    expect(fs.existsSync(path.join(r, ".gemini/commands/poimen-add-skill.toml"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(r, "CLAUDE.md"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".codex"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".codex"))).toBe(false);

    const proj = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
    expect(proj.ai_agents["gemini-cli"].enabled).toBe(true);
    const cmd = fs.readFileSync(path.join(r, ".gemini/commands/poimen-plan.toml"), "utf8");
    expect(cmd).toContain(".agents/skills/poimen-plan/SKILL.md");
    expect(cmd).toContain("Do not execute shell commands merely to load Poimen context.");
    const workspaceKnowledgeCommand = fs.readFileSync(path.join(r, ".gemini/commands/poimen-knowledge.toml"), "utf8");
    expect(workspaceKnowledgeCommand).toContain("{{args}}");
    expect(workspaceKnowledgeCommand).toContain("show the skill usage and stop before analysis");
    const root = fs.readFileSync(path.join(r, "GEMINI.md"), "utf8");
    expect(root).toContain("@AGENTS.md");
    const settings = JSON.parse(fs.readFileSync(path.join(r, ".gemini/settings.json"), "utf8"));
    expect(settings.tools.sandbox).toBe(true);
    expect(settings.general.plan.enabled).toBe(true);
  });

  it("Gemini CLI root guidance honors a custom namespace display name", async () => {
    const r = repo();
    const t = makeDeps({ probeVersion: () => ({ ok: false, output: "not installed in test" }) });
    const code = await runConfigCommand(r, { agent: ["gemini-cli"], namespace: "acme", dryRun: false, yes: false }, t.deps);
    expect(code).toBe(0);
    const root = fs.readFileSync(path.join(r, "GEMINI.md"), "utf8");
    expect(root).toContain("Execute Acme lifecycle phases");
    expect(root).not.toContain("Execute Poimen lifecycle phases");
    expect(root).toContain(".acme-project/");
    expect(root).not.toContain(".poimen-project/");
  });

  it("apply generates Antigravity CLI shared skills and MCP config without Gemini files", async () => {
    const r = repo();
    const { code } = await applyInternalAdapterConfig(r, {}, "antigravity-cli");
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(r, ".agents/skills/poimen-plan/SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".agents/mcp_config.json"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".gemini"))).toBe(false);
    expect(fs.existsSync(path.join(r, "GEMINI.md"))).toBe(false);
    const proj = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
    expect(proj.ai_agents["antigravity-cli"].enabled).toBe(true);
  });

  it("apply generates GitHub Copilot instructions and custom agents", async () => {
    const r = repo();
    const { code } = await applyInternalAdapterConfig(r, {}, "github-copilot");
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(r, ".agents/skills/poimen-plan/SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".github/copilot-instructions.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".github/agents/context-validator.agent.md"))).toBe(true);
    const instructions = fs.readFileSync(path.join(r, ".github/copilot-instructions.md"), "utf8");
    expect(instructions).toContain("Never merge, deploy, or write secrets.");
    const agent = fs.readFileSync(path.join(r, ".github/agents/context-validator.agent.md"), "utf8");
    expect(agent).toContain("This worker is read-only and must not edit files.");
  });

  it("can enable all supported adapters without duplicating shared skills or crossing native boundaries", async () => {
    const r = repo();
    const internalCtx = internalAdapterTestContext("antigravity-cli", "github-copilot");
    for (const agent of ["claude-code", "codex", "gemini-cli", "antigravity-cli", "github-copilot"]) {
      const t = makeDeps({ probeVersion: () => ({ ok: false, output: "not installed in test" }) });
      const code = await runConfigCommand(r, { agent: [agent], dryRun: false, yes: false }, t.deps, internalCtx);
      expect(code, agent).toBe(0);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    for (const p of [
      ".claude/skills/poimen-plan/SKILL.md",
      ".claude/skills/poimen-add-guardrail/SKILL.md",
      ".codex/config.toml",
      "GEMINI.md",
      ".gemini/commands/poimen-plan.toml",
      ".agents/mcp_config.json",
      ".github/copilot-instructions.md",
      ".agents/skills/poimen-plan/SKILL.md",
      ".agents/skills/poimen-add-guardrail/SKILL.md",
    ]) {
      expect(fs.existsSync(path.join(r, p)), p).toBe(true);
    }

    expect(fs.existsSync(path.join(r, ".gemini/skills"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".gemini/commands/poimen-add-skill.toml"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".agents/skills/poimen-add-skill/SKILL.md"))).toBe(false);
    const sharedSkills = fs.readdirSync(path.join(r, ".agents/skills")).filter((name) => name === "poimen-plan");
    expect(sharedSkills).toEqual(["poimen-plan"]);
    const project = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
    for (const agent of ["claude-code", "codex", "gemini-cli", "antigravity-cli", "github-copilot"]) {
      expect(project.ai_agents[agent].enabled, agent).toBe(true);
    }
  });

  it("no integration and no profile is enabled by default; onboarding is configured", async () => {
    const r = repo();
    await applyConfig(r);
    const proj = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
    expect(proj.integrations).toEqual({ connections: {}, capability_preferences: {} });
    expect(proj.capabilities).toBeUndefined();
    expect(proj.profiles.enabled).toEqual([]);
    expect(proj.onboarding.status).toBe("configured");
    expect(proj.onboarding.configured_at).toBe("2026-07-09T12:00:00Z");
    expect(proj.ai_agents["claude-code"].enabled).toBe(true);
    expect(proj.poimen.framework_version).toBeTruthy();
  });

  it("rendered workers carry the envelope preamble and Context escalation section (all adapters)", async () => {
    const r = repo();
    await applyConfig(r);
    const claudeWorker = fs.readFileSync(path.join(r, ".claude/agents/core/context-validator.md"), "utf8");
    expect(claudeWorker).toContain("CONTEXT ENVELOPE");
    expect(claudeWorker).toContain("## Context escalation");
    expect(claudeWorker).toContain("never expand scope");
  });

  it("context mode defaults to knowledge-aware; a human-set cost-optimized value is never overwritten", async () => {
    const r = repo();
    await applyConfig(r);
    const projPath = path.join(r, ".poimen-project/project.yaml");
    const proj = parseYaml(fs.readFileSync(projPath, "utf8"));
    expect(proj.context).toEqual({ mode: "knowledge-aware" });

    // Human switches the mode; reconfiguration must preserve it (existing wins).
    fs.writeFileSync(projPath, fs.readFileSync(projPath, "utf8").replace("mode: knowledge-aware", "mode: cost-optimized"));
    const { code } = await applyConfig(r);
    expect(code).toBe(0);
    const after = parseYaml(fs.readFileSync(projPath, "utf8"));
    expect(after.context.mode).toBe("cost-optimized");
  });

  it("absent Claude runtime does not block materialization; local state is honest", async () => {
    const r = repo();
    const { code } = await applyConfig(r, { probeVersion: () => ({ ok: false, output: "not found" }) });
    expect(code).toBe(0);
    const local = parseYaml(fs.readFileSync(path.join(r, ".poimen-local/config.yaml"), "utf8"));
    expect(local.agents["claude-code"]).toMatchObject({
      installed: false,
      available: false,
      verification_status: "pending",
      verified_at: null,
    });
    expect(local.agents["claude-code"].model_mapping).toEqual({});
  });

  it("detected Claude runtime records a passed verification with timestamp", async () => {
    const r = repo();
    await applyConfig(r, { probeVersion: () => ({ ok: true, output: "1.2.3 (Claude Code)" }) });
    const local = parseYaml(fs.readFileSync(path.join(r, ".poimen-local/config.yaml"), "utf8"));
    expect(local.agents["claude-code"].verification_status).toBe("passed");
    expect(local.agents["claude-code"].version).toBe("1.2.3");
    expect(local.agents["claude-code"].verified_at).toBe("2026-07-09T12:00:00Z");
  });

  it("successful execution with unrecognized version output remains pending", async () => {
    const r = repo();
    const { code } = await applyConfig(r, {
      probeVersion: () => ({ ok: true, output: "Claude Code version unknown" }),
    });
    expect(code).toBe(0);
    const local = parseYaml(fs.readFileSync(path.join(r, ".poimen-local/config.yaml"), "utf8"));
    expect(local.agents["claude-code"]).toMatchObject({
      installed: false,
      available: false,
      verification_status: "pending",
    });
    expect(local.agents["claude-code"]).not.toHaveProperty("version");
  });

  it("other adapter runtime contracts still verify and capture versions", async () => {
    for (const agent of ["codex", "gemini-cli", "antigravity-cli", "github-copilot"]) {
      const r = repo();
      const overrides = { probeVersion: () => ({ ok: true, output: `${agent} 3.4.5` }) };
      const { code } = ctxIsInternal(agent)
        ? await applyInternalAdapterConfig(r, overrides, agent)
        : await applyConfig(r, overrides, agent);
      expect(code, agent).toBe(0);
      const local = parseYaml(fs.readFileSync(path.join(r, ".poimen-local/config.yaml"), "utf8"));
      expect(local.agents[agent]).toMatchObject({
        installed: true,
        available: true,
        verification_status: "passed",
        version: "3.4.5",
      });
    }
  });

  it("configuration reproduces the Windows Claude shim scenario without requiring Claude", async () => {
    const calls: Array<{ command: string; args: readonly string[] }> = [];
    const spawn = ((command: string, args: readonly string[]) => {
      calls.push({ command, args });
      if (command === "where.exe") {
        return {
          status: 0,
          stdout:
            "C:\\Program Files\\nodejs\\claude\r\n" +
            "C:\\Program Files\\nodejs\\claude.cmd\r\n",
          stderr: "",
        };
      }
      return { status: 0, stdout: "2.1.205 (Claude Code)\r\n", stderr: "" };
    }) as typeof import("node:child_process").spawnSync;
    const r = repo();
    const { code } = await applyConfig(r, {
      probeVersion: createVersionProbe({
        platform: "win32",
        spawnSync: spawn,
        comSpec: "cmd.exe",
      }),
    });

    expect(code).toBe(0);
    const local = parseYaml(fs.readFileSync(path.join(r, ".poimen-local/config.yaml"), "utf8"));
    expect(local.agents["claude-code"]).toMatchObject({
      installed: true,
      available: true,
      verification_status: "passed",
      version: "2.1.205",
    });
    expect(calls[1]).toEqual({
      command: "cmd.exe",
      args: [
        "/d",
        "/v:off",
        "/s",
        "/c",
        '""C:\\Program Files\\nodejs\\claude.cmd" --version"',
      ],
    });
  });

  it("preserves user content: AGENTS.md text outside markers and unrelated settings.json keys", async () => {
    const r = repo();
    fs.writeFileSync(path.join(r, "AGENTS.md"), "# My rules\n\nDo not touch this line.\n");
    fs.mkdirSync(path.join(r, ".claude"), { recursive: true });
    fs.writeFileSync(
      path.join(r, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["Bash(ls:*)"] }, hooks: { PreToolUse: [] }, custom: 1 }, null, 2),
    );
    await applyConfig(r);
    const agents = fs.readFileSync(path.join(r, "AGENTS.md"), "utf8");
    expect(agents.startsWith("# My rules\n\nDo not touch this line.\n")).toBe(true);
    expect(agents).toContain("<!-- poimen:managed:start -->");
    expect(agents).toContain("native structured choice UI");
    expect(agents).toContain("Yes` first and selected by default");
    expect(agents).toContain("Never require the human to type a");
    const settings = JSON.parse(fs.readFileSync(path.join(r, ".claude", "settings.json"), "utf8"));
    expect(settings.permissions.allow).toEqual(["Bash(ls:*)"]); // user keys preserved
    expect(settings.hooks.PreToolUse).toEqual([]);
    expect(JSON.stringify(settings.hooks.PostToolUse)).toContain("poimen context summary-hook");
    expect(settings.custom).toBe(1);
    expect(settings.permissions.deny).toEqual([]); // poimen-owned key merged in
    expect(JSON.stringify(settings)).not.toContain("poimen:managed"); // no markers in JSON
  });

  it("adds the phase-summary hook beside the user's own PostToolUse hooks, once", async () => {
    const r = repo();
    fs.mkdirSync(path.join(r, ".claude"), { recursive: true });
    const mine = { matcher: "Edit", hooks: [{ type: "command", command: "./lint.sh" }] };
    fs.writeFileSync(path.join(r, ".claude", "settings.json"), JSON.stringify({ hooks: { PostToolUse: [mine] } }));
    await applyConfig(r);
    await applyConfig(r);
    const hooks = JSON.parse(fs.readFileSync(path.join(r, ".claude", "settings.json"), "utf8")).hooks.PostToolUse;
    expect(hooks.length).toBe(2);
    expect(hooks[0]).toEqual(mine);
    expect(hooks[1].matcher).toBe("Bash");
  });

  it("a conflict blocks the whole apply (atomic): nothing is written", async () => {
    const r = repo();
    fs.mkdirSync(path.join(r, ".claude", "skills", "poimen-plan"), { recursive: true });
    fs.writeFileSync(path.join(r, ".claude", "skills", "poimen-plan", "SKILL.md"), "user-modified content\n");
    const before = snapshot(r);
    const { code, errors, output } = await applyConfig(r);
    expect(code).toBe(1);
    expect(output.join("\n")).toContain("BLOCKED");
    expect(output.join("\n")).toContain("file differs from the current render and has no ledger record");
    expect(errors.join("\n")).toContain("Nothing was applied");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("repeated configuration is idempotent: dry-run shows only NO_CHANGE and re-apply writes nothing", async () => {
    const r = repo();
    await applyConfig(r);
    const after = snapshot(r);
    const t2 = makeDeps();
    const dry = await runConfigCommand(r, { agent: ["claude-code"], dryRun: true, yes: false }, t2.deps);
    expect(dry).toBe(0);
    const actions = t2.output.join("\n");
    expect(actions).not.toContain("CREATE");
    expect(actions).not.toContain("UPDATE ");
    expect(actions).not.toContain("CONFLICT");
    const t3 = makeDeps();
    const again = await runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false }, t3.deps);
    expect(again).toBe(0);
    expect(t3.output.join("\n")).toContain("No changes required.");
    expect(snapshotsEqual(after, snapshot(r))).toBe(true);
  });

  it("materializes workspace lifecycle state under the machine-local task root for every adapter", async () => {
    const r = repo();
    const agents = ["claude-code", "codex", "gemini-cli", "antigravity-cli", "github-copilot"];
    const t = makeDeps({ probeVersion: () => ({ ok: false, output: "not installed in test" }) });
    const code = await runConfigCommand(r, {
      agent: agents,
      mode: "workspace",
      workspaceRole: "root",
      workspaceId: "acme-platform",
      repoId: "control-repo",
      dryRun: false,
      yes: true,
    }, t.deps, internalAdapterTestContext("antigravity-cli", "github-copilot"));
    expect(code).toBe(0);

    const manifest = parseYaml(fs.readFileSync(path.join(r, ".poimen/manifest.yaml"), "utf8"));
    expect(manifest.paths.tasks).toBe(".poimen-local/tasks");
    expect(fs.existsSync(path.join(r, ".poimen-project/tasks"))).toBe(false);

    const requirementLaunchers = [
      ".claude/skills/poimen-requirements/SKILL.md",
      ".agents/skills/poimen-requirements/SKILL.md",
      ".gemini/commands/poimen-requirements.toml",
    ];
    const requirementsContract = fs.readFileSync(path.join(r, ".poimen/workflows/requirements.md"), "utf8");
    expect(requirementsContract).toContain(".poimen-local/tasks/<task-id>/requirements.md");
    expect(requirementsContract).toContain(".poimen-project/tasks");
    expect(requirementsContract).toContain("legacy tracked workspace task files are not task state");
    for (const launcher of requirementLaunchers) {
      const rendered = fs.readFileSync(path.join(r, launcher), "utf8");
      expect(rendered, launcher).toContain("workflows/requirements.md");
    }
    expect(fs.readFileSync(path.join(r, ".agents/skills/poimen-requirements/SKILL.md"), "utf8")).toContain("workspace member");

    const taskRoot = path.join(r, ".poimen-local/tasks/EXAMPLE-123");
    fs.mkdirSync(path.join(taskRoot, "evidence/raw"), { recursive: true });
    for (const file of ["manifest.yaml", "requirements.md", "analysis.md", "clarification.md", "plan.md", "tasks.md", "implementation.md", "testing.md", "review.md", "runtime.yaml", "evidence/raw/test.log"]) {
      fs.writeFileSync(path.join(taskRoot, file), "test evidence\n");
    }
    spawnSync("git", ["init", "-q", r], { shell: false });
    const ignored = spawnSync("git", ["-C", r, "check-ignore", ".poimen-local/tasks/EXAMPLE-123/manifest.yaml"], { encoding: "utf8", shell: false });
    expect(ignored.status).toBe(0);
    expect(fs.existsSync(path.join(r, ".poimen-project/tasks"))).toBe(false);
  });

  it("stores master as the compatible task base and supports an explicit configured base", async () => {
    const r = repo();
    expect((await applyConfig(r)).code).toBe(0);
    let project = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
    expect(project.source_control).toEqual({ default_base_branch: "master" });
    const t = makeDeps();
    expect(await runConfigCommand(r, {
      agent: ["claude-code"], baseBranch: "develop", dryRun: false, yes: false,
    }, t.deps)).toBe(0);
    project = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
    expect(project.source_control).toEqual({ default_base_branch: "develop" });
  });

  describe("--context-strategy", () => {
    it("defaults to knowledge-aware when no configuration exists", async () => {
      const r = repo();
      expect((await applyConfig(r)).code).toBe(0);
      const project = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
      expect(project.context?.mode).toBe("knowledge-aware");
    });

    it("accepts knowledge-aware and cost-optimized and persists the selection", async () => {
      const r = repo();
      expect((await applyConfig(r)).code).toBe(0);
      const t = makeDeps();
      expect(await runConfigCommand(r, {
        agent: ["claude-code"], contextStrategy: "cost-optimized", dryRun: false, yes: false,
      }, t.deps)).toBe(0);
      let project = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
      expect(project.context.mode).toBe("cost-optimized");

      const t2 = makeDeps();
      expect(await runConfigCommand(r, {
        agent: ["claude-code"], contextStrategy: "knowledge-aware", dryRun: false, yes: false,
      }, t2.deps)).toBe(0);
      project = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
      expect(project.context.mode).toBe("knowledge-aware");
    });

    it("rejects an invalid context strategy without writing anything", async () => {
      const r = repo();
      expect((await applyConfig(r)).code).toBe(0);
      const before = snapshot(r);
      const t = makeDeps();
      await expect(runConfigCommand(r, {
        agent: ["claude-code"], contextStrategy: "full", dryRun: false, yes: false,
      }, t.deps)).rejects.toThrow(/Invalid context strategy/);
      expect(snapshotsEqual(before, snapshot(r))).toBe(true);
    });

    it("does not change the knowledge scan scope or execution mode when set", async () => {
      const r = repo();
      expect((await applyConfig(r)).code).toBe(0);
      const before = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
      const t = makeDeps();
      expect(await runConfigCommand(r, {
        agent: ["claude-code"], contextStrategy: "cost-optimized", dryRun: false, yes: false,
      }, t.deps)).toBe(0);
      const after = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
      expect(after.context.mode).toBe("cost-optimized");
      // Only the context strategy changed; unrelated tracked policy is untouched.
      expect(after.source_control).toEqual(before.source_control);
      expect(after.ai_agents).toEqual(before.ai_agents);
    });

    it("rerunning configuration without --context-strategy preserves the current value", async () => {
      const r = repo();
      expect((await applyConfig(r)).code).toBe(0);
      const t = makeDeps();
      expect(await runConfigCommand(r, {
        agent: ["claude-code"], contextStrategy: "cost-optimized", dryRun: false, yes: false,
      }, t.deps)).toBe(0);
      const t2 = makeDeps();
      expect(await runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false }, t2.deps)).toBe(0);
      const project = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
      expect(project.context.mode).toBe("cost-optimized");
    });

    it("is backward compatible with a project.yaml written before context.mode existed", async () => {
      const r = repo();
      expect((await applyConfig(r)).code).toBe(0);
      const projectFile = path.join(r, ".poimen-project/project.yaml");
      const project = parseYaml(fs.readFileSync(projectFile, "utf8"));
      delete project.context;
      fs.writeFileSync(projectFile, JSON.stringify(project));
      const t = makeDeps();
      const code = await runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false }, t.deps);
      expect(code).toBe(0);
      const reconciled = parseYaml(fs.readFileSync(projectFile, "utf8"));
      expect(reconciled.context?.mode ?? "knowledge-aware").toBe("knowledge-aware");
    });

    it("shows the current context strategy in the configuration dashboard", async () => {
      const r = repo();
      expect((await applyConfig(r)).code).toBe(0);
      const t = makeDeps();
      await runConfigCommand(r, {
        agent: ["claude-code"], contextStrategy: "cost-optimized", dryRun: false, yes: false,
      }, t.deps);
      const t2 = makeDeps();
      const code = await runConfigCommand(r, { agent: [], dryRun: false, yes: false }, t2.deps);
      expect(code).toBe(0);
      expect(t2.output.join("\n")).toContain("cost-optimized");
    });

    it("materializes the equivalent interactive context-strategy prompt for Claude Code and Codex", async () => {
      const r = repo();
      const t = makeDeps();
      expect(await runConfigCommand(r, { agent: ["claude-code", "codex"], dryRun: false, yes: false }, t.deps)).toBe(0);
      for (const relative of [".claude/skills/poimen-config/SKILL.md", ".agents/skills/poimen-config/SKILL.md"]) {
        const skill = fs.readFileSync(path.join(r, relative), "utf8");
        expect(skill).toContain("Context strategy");
        expect(skill).toContain("Controls how much optional project knowledge Poimen loads during lifecycle work.");
        expect(skill).toContain("Knowledge-aware");
        expect(skill).toContain("Cost-optimized");
        expect(skill).toContain("poimen config --context-strategy");
        expect(skill).toContain("show it as already selected");
      }
    });
  });

  it("reconciliation adds a missing Tasks workflow while preserving valid user content", async () => {
    const r = repo();
    await applyConfig(r);
    fs.rmSync(path.join(r, ".claude", "skills", "poimen-tasks"), { recursive: true });
    fs.rmSync(path.join(r, ".poimen", "workflows", "tasks.md"));
    fs.appendFileSync(path.join(r, "AGENTS.md"), "\n# User-owned tail\nkeep this\n");

    const result = await applyConfig(r);
    expect(result.code).toBe(0);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "poimen-tasks", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".poimen", "workflows", "tasks.md"))).toBe(true);
    expect(fs.readFileSync(path.join(r, "AGENTS.md"), "utf8")).toContain("# User-owned tail\nkeep this");
  });

  it("no credentials or secret material is written to any generated file", async () => {
    const r = repo();
    const before = snapshot(r);
    await applyConfig(r);
    const after = snapshot(r);
    const secretPatterns = [/AKIA[0-9A-Z]{16}/, /BEGIN (RSA |EC )?PRIVATE KEY/, /(?<!\w)password\s*[:=]\s*\S+/i, /(api[_-]?key|access[_-]?token)\s*[:=]\s*['"]?[A-Za-z0-9_-]{8,}/i, /gh[pousr]_[A-Za-z0-9]{20,}/];
    for (const [p, content] of after) {
      if (before.has(p)) continue; // only inspect generated files
      for (const rx of secretPatterns) {
        expect(rx.test(content), `${p} matches ${rx}`).toBe(false);
      }
    }
  });
});

describe("F08: global skill store failures around configuration", () => {
  async function withHome<T>(home: string, run: () => Promise<T>): Promise<T> {
    const saved = process.env.POIMEN_HOME;
    process.env.POIMEN_HOME = home;
    try { return await run(); } finally {
      if (saved === undefined) delete process.env.POIMEN_HOME; else process.env.POIMEN_HOME = saved;
    }
  }
  function tempDir(prefix: string): string {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    dirs.push(d);
    return d;
  }

  it("a global skill store redirected outside the home blocks before any write", async () => {
    const r = repo();
    const home = tempDir("poimen-home-");
    const outside = tempDir("poimen-outside-");
    fs.symlinkSync(outside, path.join(home, "skills"), "dir");
    const t = makeDeps();
    await withHome(home, async () => {
      await expect(runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: true }, t.deps))
        .rejects.toThrow(/resolves outside the configured Poimen home.*No files were changed/);
    });
    expect(fs.existsSync(path.join(r, "CLAUDE.md"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".poimen-project"))).toBe(false);
  });

  it("a reconciliation failure after a successful apply is a warning, exit 0, with accurate state", async () => {
    const r = repo();
    const home = tempDir("poimen-home-");
    const skill = path.join(home, "skills", "demo");
    fs.mkdirSync(path.join(skill, "files"), { recursive: true });
    fs.writeFileSync(path.join(skill, "skill.yaml"), "name: demo\n");
    fs.symlinkSync("/etc/hostname", path.join(skill, "files", "link"));
    const t = makeDeps();
    const code = await withHome(home, () => runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: true }, t.deps));
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(r, "CLAUDE.md"))).toBe(true);
    const errors = t.errors.join("\n");
    expect(errors).toMatch(/configuration was applied; global skills were not reconciled: .*Unsafe stored skill symlink/);
    expect(errors).not.toContain("No files were changed");
    expect(t.output.join("\n")).toContain("Applied");
  });
});
