import { describe, expect, it } from "vitest";
import { loadFramework } from "../../src/config/framework-loader.js";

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
    expect(requirements).toContain("`IGNITE-739` is the exact branch name");
    expect(requirements).toContain("Preflight every target before switching");
    expect(requirements).toContain("Never fetch, push, publish, create a PR");
    expect(lifecycle).toContain("same local task branch across the complete changing-repo");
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
    for (const id of ["requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "review"]) {
      const workflow = ctx.readText(`workflows/${id}.md`);
      expect(workflow, id).toMatch(/auto|Auto/);
      expect(workflow, id).toMatch(/Manual|manual/);
      expect(workflow, id).not.toContain("## Mandatory pause policy");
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
});
