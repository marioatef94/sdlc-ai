import { describe, expect, it } from "../test-api.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { renderPortableSkill } from "../../src/rendering/portable-skill-renderer.js";

describe("automatic lifecycle contract", () => {
  const ctx = loadFramework();
  const policy = ctx.readText("governance/automatic-execution.md");
  const lifecycle = ctx.readText("governance/lifecycle.md");

  it("defines the authorized chain, manual default, and mandatory human-review stop", () => {
    expect(policy).toContain("Omitted mode means `manual`");
    expect(policy).toMatch(/requirements -> analysis -> clarification -> plan -> tasks[\s\S]*implementation -> testing ->/);
    expect(policy).toContain("stop for human review");
    expect(lifecycle).toContain("Manual phases always emit `transition: stop`");
  });

  it("keeps Auto Mode continuous without per-phase human commands", () => {
    expect(policy).toContain("The requirements invocation owns the complete authorized Auto Mode run");
    expect(policy).toContain("starts that phase in the same active task");
    expect(policy).toMatch(/it never means stop and ask the\s+human to run the next command/);
    expect(lifecycle).toContain("Routine phase boundaries never require another human command");
  });

  it("defers routine questions and consolidates real clarification blockers", () => {
    const requirements = ctx.readText("workflows/requirements.md");
    const analysis = ctx.readText("workflows/analysis.md");
    const clarification = ctx.readText("workflows/clarification.md");
    expect(policy).toMatch(/smallest consolidated set of blocking\s+questions/);
    expect(policy).toMatch(/Do not drip questions across\s+multiple turns/);
    expect(requirements).toContain("do not ask routine discovery or approval questions");
    expect(analysis).toContain("do not interview the human during routine analysis");
    expect(clarification).toMatch(/Never drip routine questions one\s+at a time/);
  });

  it("provisions local task branches during Requirements without remote Git actions", () => {
    const requirements = ctx.readText("workflows/requirements.md");
    expect(requirements).toContain("## Local task branch provisioning");
    expect(requirements).toContain("`EXAMPLE-42` is the exact branch name");
    expect(requirements).toContain("Preflight every target before mutation");
    expect(requirements).toContain("Never fetch, pull, push, publish, create a PR");
    expect(lifecycle).toContain("same local task branch across the complete changing-repo");
  });

  it("pauses for explicit per-repository dirty-worktree resolution in every mode", () => {
    const requirements = ctx.readText("workflows/requirements.md");
    expect(requirements).toContain("`WAITING_FOR_HUMAN` condition, not terminal");
    expect(requirements).toContain("pressing Enter selects nothing");
    expect(requirements).toContain("Carry changes to the task branch");
    expect(requirements).toContain("Stage all changes and move to the task branch");
    expect(requirements).toContain("Use an isolated Git worktree (optional)");
    expect(requirements).not.toContain("(recommended)**");
    expect(requirements).toContain("Clean manually and retry");
    expect(requirements).toContain("Collect a separate decision for every dirty target before applying any decision");
    expect(policy).toContain("No choice has a");
    expect(policy).toContain("Auto Mode cannot select one");
    expect(policy).toContain("canonical state remains `lifecycle.auto_run.status: paused`");
  });

  it("keeps blocking clarification, assumptions, risk, readiness, and deviations pausing", () => {
    for (const expected of [
      "`BLOCKING` clarification", "`ASSUMPTION_REQUIRING_APPROVAL`", "Risk is high or critical",
      "readiness validation fails or is unavailable", "material plan deviation",
    ]) expect(policy).toContain(expected);
  });

  it("keeps protected operations and final approval outside auto authority", () => {
    for (const expected of [
      "deployment", "production mutation", "merge", "destructive action",
      "credentials", "silent scope expansion", "never a human approver",
    ]) expect(policy.toLowerCase()).toContain(expected.toLowerCase());
    expect(policy).toContain("`approvals.human_review` remains pending");
  });

  it("requires auditable not-required gates without fabricated approvers", () => {
    expect(policy).toContain("records `not-required`");
    expect(policy).toContain("null approver fields");
    expect(policy).toContain("Task-local automatic lifecycle execution was explicitly authorized by <reference>");
  });

  it("defines deterministic cross-session resume and non-destructive cancel", () => {
    expect(policy).toContain("conversation memory is not");
    expect(policy).toContain("with `--resume`");
    expect(policy).toContain("captures the real human decision");
    expect(policy).toContain("re-runs the blocked preflight/exit criteria");
    expect(policy).toContain("cancellation preserves valid artifacts and code");
  });

  it("keeps native workflow entry protections for every adapter family", () => {
    expect(ctx.readText("adapters/claude-code/adapter.yaml")).toContain("disable-model-invocation: true");
    expect(ctx.readText("adapters/codex/templates/skill-policy-openai.yaml")).toContain("allow_implicit_invocation: false");
    expect(ctx.readText("workflows/catalog.yaml")).toContain("Native entry points are human-invoked");
    expect(policy).toMatch(/other adapters keep their\s+equivalent explicit-entry controls/);
  });

  it("makes every delivery workflow mode-aware without duplicating the policy", () => {
    for (const id of ["requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "reviewer"]) {
      const workflow = ctx.readText(`workflows/${id}.md`);
      expect(workflow, id).toMatch(/auto|Auto/);
      expect(workflow, id).toMatch(/Manual|manual/);
      expect(workflow, id).not.toContain("## Mandatory pause policy");
    }
  });

  it("materializes one adapter-neutral Phase Change Review contract for every delivery phase", () => {
    expect(lifecycle).toContain("## Phase Change Review");
    expect(lifecycle).toContain("Human Review — File Changes");
    expect(lifecycle).toContain("ADDED | MODIFIED | DELETED | RENAMED");
    expect(lifecycle).toContain("Human Review — Task Changes");
    expect(policy).toMatch(/phase-specific[\s\S]*captured, persisted, and rendered before that[\s\S]*transition/);
    expect(lifecycle).toMatch(/Manual phases always emit[\s\S]*phase-change review/);
    expect(policy).toContain("never merges one phase's attribution into the next phase's");
    for (const id of ["requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "reviewer"]) {
      const workflow = ctx.readText(`workflows/${id}.md`);
      expect(workflow, id).toMatch(/## Purpose[\s\S]*?\n## End of phase \(required\)\n[\s\S]*?Follow `SHOW`[\s\S]*?Obey the final `NEXT` line/);
      const launcher = renderPortableSkill(ctx, buildNamespaceContext("poimen"), `.poimen/workflows/${id}.md`);
      expect(launcher, id).toContain("poimen context phase-start");
      expect(launcher, id).toContain("poimen context phase-end");
      expect(launcher, id).toContain("Follow `SHOW`: paste the Markdown phase summary unchanged");
      expect(launcher, id).toContain("Obey the final `NEXT` line.");
    }
  });

  it("keeps Tasks optional, recommended, gate-free, and separate from Plan detail", () => {
    const tasks = ctx.readText("workflows/tasks.md");
    const plan = ctx.readText("templates/plan.md");
    const implementation = ctx.readText("templates/implementation.md");
    expect(tasks).toContain("optional, recommended");
    expect(tasks).toMatch(/Approval gate[\s\S]*None/);
    expect(plan).toContain("PLAN-WORKSTREAM");
    expect(plan).not.toContain("## Task breakdown");
    expect(implementation).toContain("Effective task selection");
    expect(implementation).toContain("complete plan | partial plan");
  });

  it("keeps generated lifecycle artifacts free of user-facing draft/pending maturity banners", () => {
    const bannedPatterns = [/^\s*Draft\s*$/im, /Pending approval/i, /Pending review/i, /Document status:\s*draft/i];
    for (const id of ["requirements", "analysis", "clarification", "plan", "implementation", "testing", "review"]) {
      const template = ctx.readText(`templates/${id}.md`);
      for (const pattern of bannedPatterns) expect(template, `${id}.md matches ${pattern}`).not.toMatch(pattern);
    }
  });

  it("separates document maturity from manifest orchestration state and approval decisions", () => {
    expect(lifecycle).toContain("## Document maturity is not a phase gate");
    expect(lifecycle).toContain("no document-status field blocks phase progression");
    expect(lifecycle).toContain("acknowledgment that the previous phase's generated artifact was reviewed");
    const manifestTemplate = ctx.readText("templates/task-manifest.yaml");
    expect(manifestTemplate).toContain("requirements: pending");
    // Genuine gates remain: blocking clarification, plan approval, independent review, and human review authority.
    const clarification = ctx.readText("workflows/clarification.md");
    const plan = ctx.readText("workflows/plan.md");
    const review = ctx.readText("workflows/reviewer.md");
    expect(clarification.toLowerCase()).toContain("blocking");
    expect(plan).toContain("human plan approval");
    expect(review).toContain("Human review");
  });

  it("records repository_knowledge_impact in Plan and knowledge_reconciliation in Implementation", () => {
    const plan = ctx.readText("templates/plan.md");
    const implementation = ctx.readText("templates/implementation.md");
    expect(plan).toContain("repository_knowledge_impact:");
    expect(plan).toMatch(/required:\s*true \| false/);
    expect(implementation).toContain("knowledge_reconciliation:");
    expect(implementation).toContain("validation: passed | failed | not-required");
    const readiness = ctx.readText("workers/readiness-validator.md");
    expect(readiness).toContain("repository_knowledge_impact");
    expect(readiness).toContain("BLOCKED finding");
    const testing = ctx.readText("workflows/testing.md");
    const reviewWorkflow = ctx.readText("workflows/reviewer.md");
    expect(testing).toContain("knowledge_reconciliation");
    expect(reviewWorkflow).toContain("knowledge_reconciliation");
    expect(reviewWorkflow).toMatch(/missing required update.*BLOCKED/i);
  });
});

describe("context strategy terminology and independence", () => {
  const ctx = loadFramework();

  it("documents scan scope, context strategy, and execution mode as independent controls", () => {
    const policy = ctx.readText("governance/context-policy.md");
    expect(policy).toContain("## Context strategy");
    expect(policy).toContain("Knowledge scan scope");
    expect(policy).toContain("Execution mode");
    expect(policy).toMatch(/`--scan full`.*is not a\s*\n?context strategy/i);
    expect(policy).not.toMatch(/##\s*Context modes/);
  });

  it("uses context strategy terminology in the terminology glossary and root navigation", () => {
    const terminology = ctx.readText("onboarding/terminology.md");
    expect(terminology).toContain("**Context strategy**");
    const agentsRoot = ctx.readText("templates/agents-root.md");
    expect(agentsRoot).toContain("Context strategy:");
    expect(agentsRoot).toContain("poimen config --context-strategy");
  });

  it("exposes the interactive prompt through the shared config workflow for Claude Code and Codex", () => {
    const config = ctx.readText("workflows/config.md");
    expect(config).toContain("Context strategy");
    expect(config).toContain("Knowledge-aware");
    expect(config).toContain("Cost-optimized");
    expect(config).toContain("poimen config --context-strategy");
    expect(config).toContain("never a mandatory first-time setup question");
  });
});
