import test from "node:test";
import assert from "node:assert/strict";
import { checkApproveEligibility } from "../../src/lifecycle/task-closure.js";
import { DELIVERY_PHASES, createWorkflowSelection } from "../../src/lifecycle/selection.js";

const approval = { status: "pending", decided_by: null, decided_at: null, conditions: [], source_reference: null, reason: "", history: [] };
function manifest(selected?: string[], overrides: Record<string, string> = {}) {
  const selection = selected ? createWorkflowSelection(selected.length === DELIVERY_PHASES.length ? "full" : "custom", "manual", selected) : createWorkflowSelection("full", "manual");
  const phases: Record<string, string> = {};
  for (const phase of [...DELIVERY_PHASES, "readiness_validation"]) {
    phases[phase] = phase === "human_review" ? "pending" : (selection.selected as string[]).includes(phase) || (phase === "readiness_validation" && (selection.selected as string[]).includes("plan")) ? "passed" : "skipped";
  }
  Object.assign(phases, overrides);
  // A task reaching human review has completed every selected phase except human_review itself.
  for (const phase of selection.selected) if (phase !== "human_review") selection.status[phase] = "completed";
  return { lifecycle: { current_phase: "human-review", execution_mode: "manual", workflow_selection: selection }, phases, approvals: { human_review: { ...approval } } } as any;
}
const ok = { verdict: "PASS" };

test("lifecycle-aware approval eligibility", async (t) => {
  await t.test("full lifecycle with all evidence is eligible", () => assert.equal(checkApproveEligibility(manifest(), ok).eligible, true));
  await t.test("full lifecycle rejects any selected phase that did not pass", () => {
    const r = checkApproveEligibility(manifest(undefined, { analysis: "pending" }), ok);
    assert.equal(r.eligible, false); assert.match(r.reasons.join(), /phases\.analysis/);
  });
  await t.test("custom lifecycle without Testing does not require testing artifacts", () => {
    const m = manifest(["requirements", "plan", "implementation", "ai_review", "human_review"]);
    assert.equal(checkApproveEligibility(m, ok).eligible, true);
  });
  await t.test("omitted phase must stay skipped, never passed", () => {
    const m = manifest(["requirements", "plan", "implementation", "ai_review", "human_review"], { testing: "passed" });
    assert.match(checkApproveEligibility(m, ok).reasons.join(), /omitted.*skipped/);
  });
  await t.test("selected Testing that is incomplete blocks approval", () => {
    const m = manifest(["requirements", "plan", "implementation", "testing", "ai_review", "human_review"], { testing: "pending" });
    assert.equal(checkApproveEligibility(m, ok).eligible, false);
  });
  await t.test("selected AI review needs a readable eligible verdict", () => {
    assert.match(checkApproveEligibility(manifest(), { verdict: undefined }).reasons.join(), /no readable verdict/);
    assert.equal(checkApproveEligibility(manifest(), { verdict: "BLOCKED" }).eligible, false);
    assert.equal(checkApproveEligibility(manifest(), { unreadable: true, verdict: undefined }).eligible, false);
  });
  await t.test("unresolved blocking findings block approval", () => {
    const m = manifest(); m.review_findings = [{ id: "F1", status: "BLOCKED" }];
    assert.equal(checkApproveEligibility(m, ok).eligible, false);
  });
  await t.test("malformed or silently narrowed selections block approval", () => {
    const bad = manifest(); bad.lifecycle.workflow_selection = { kind: "full", selected: "nope" };
    assert.match(checkApproveEligibility(bad, ok).reasons.join(), /malformed/);
    const narrowed = manifest(); narrowed.lifecycle.workflow_selection.selected = ["requirements", "implementation", "human_review"];
    assert.match(checkApproveEligibility(narrowed, ok).reasons.join(), /"full"/);
  });
  await t.test("rejects selections the selection rules forbid (hand-written manifests)", () => {
    const hand = (selected: string[]) => {
      const m = manifest(); const all = [...DELIVERY_PHASES] as string[];
      const sel = { kind: "custom", mode: "manual", selected, status: Object.fromEntries(all.map((p) => [p, selected.includes(p) ? "completed" : "skipped"])), amendments: [] };
      m.lifecycle.workflow_selection = sel;
      for (const phase of all) m.phases[phase] = phase === "human_review" ? "pending" : selected.includes(phase) ? "passed" : "skipped";
      m.phases.readiness_validation = selected.includes("plan") ? "passed" : "skipped";
      return m;
    };
    for (const selected of [
      ["requirements", "human_review"],
      ["requirements", "implementation", "human_review"],
      ["human_review", "requirements", "plan", "implementation", "ai_review"],
      ["requirements", "analysis", "human_review"],
    ]) {
      const r = checkApproveEligibility(hand(selected), ok);
      assert.equal(r.eligible, false, selected.join());
      assert.match(r.reasons.join(), /selection rules/);
    }
    assert.equal(checkApproveEligibility(hand(["requirements", "plan", "implementation", "ai_review", "human_review"]), ok).eligible, true);
  });
  await t.test("N-03: a normal manual task is approvable when every selected phase passed, whatever the advisory selection status says", () => {
    // The template starts every status at "pending"; the manual flow persists only `phases.*`.
    for (const stale of ["pending", "in-progress", "completed"]) {
      const m = manifest(); for (const p of DELIVERY_PHASES) m.lifecycle.workflow_selection.status[p] = stale;
      assert.equal(checkApproveEligibility(m, ok).eligible, true, stale);
    }
    const custom = manifest(["requirements", "plan", "implementation", "ai_review", "human_review"]);
    for (const p of DELIVERY_PHASES) custom.lifecycle.workflow_selection.status[p] = "pending";
    assert.equal(checkApproveEligibility(custom, ok).eligible, true);
  });
  await t.test("N-03: genuinely incomplete, contradicted or mismatched selections stay blocked", () => {
    const stale = manifest(undefined, { testing: "pending" }); stale.lifecycle.workflow_selection.status.testing = "completed";
    assert.match(checkApproveEligibility(stale, ok).reasons.join(), /phases\.testing/);
    for (const status of ["blocked", "skipped"]) {
      const m = manifest(); m.lifecycle.workflow_selection.status.analysis = status;
      assert.match(checkApproveEligibility(m, ok).reasons.join(), /workflow_selection\.status\.analysis/);
    }
    const mismatch = manifest(); mismatch.lifecycle.workflow_selection.mode = "auto";
    assert.match(checkApproveEligibility(mismatch, ok).reasons.join(), /does not match lifecycle\.execution_mode/);
    const pendingTests = manifest(undefined, { testing: "pending" }); for (const p of DELIVERY_PHASES) pendingTests.lifecycle.workflow_selection.status[p] = "pending";
    assert.equal(checkApproveEligibility(pendingTests, ok).eligible, false);
  });
  await t.test("selection-less legacy manifests keep the original Testing + AI review contract", () => {
    const legacy = manifest(); delete legacy.lifecycle.workflow_selection;
    assert.equal(checkApproveEligibility(legacy, ok).eligible, true);
    legacy.phases.testing = "pending";
    assert.equal(checkApproveEligibility(legacy, ok).eligible, false);
  });
});
