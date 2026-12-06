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
});
