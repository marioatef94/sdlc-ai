import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { buildPhaseEndDirective, buildPhaseSummary, renderPhaseSummaryMarkdown, renderPhaseSummaryText } from "../../src/reporting/phase-summary.js";

// D-093: the end-of-phase summary engineers see after every phase.
const change = (path: string, extra: Record<string, unknown> = {}) => ({ repo_id: "web-app", change: "MODIFIED", path, authorization: "expected", responsibility: "repository", ...extra });

const SELECTED = ["requirements", "plan", "implementation", "testing", "ai_review", "human_review"];
function fixture(overrides: { phases?: Record<string, string>; review?: any[]; findings?: any[]; auto?: any; current?: string } = {}) {
  const manifest = {
    task: { id: "T-7", title: "Add reset button" },
    risk: { classification: "high", reasons: ["Touches checkout totals"], blast_radius: { material_unknowns: ["Legacy coupon path"] } },
    lifecycle: { tasks_skip_reason: "Plan covers one explicit change", current_phase: overrides.current ?? "implementation", execution_mode: "manual", auto_run: overrides.auto,
      workflow_selection: { kind: "custom", mode: "manual", selected: [...SELECTED],
        status: Object.fromEntries(SELECTED.map((phase) => [phase, phase === "human_review" ? "pending" : overrides.current === "human-review" ? "completed" : "pending"])) } },
    phases: { requirements: "passed", plan: "passed", readiness_validation: "passed", implementation: "passed", testing: "pending", ai_review: "pending", ...(overrides.phases ?? {}) },
    approvals: { requirements: { status: "approved", decided_by: "Dana Engineer", conditions: ["Only the counter page"] }, scope: { status: "pending" }, human_review: { status: "pending" } },
    source_control: { branch: "poimen-reset", repositories: [{ repo_id: "web-app", branch: "poimen-reset" }, { repo_id: "api", branch: "poimen-reset" }] },
    review_findings: overrides.findings ?? [],
  };
  const runtime = { phase_change_reviews: overrides.review ?? [{
    phase: "implementation", status: "passed", completed_at: "2026-12-02T10:00:00Z",
    changes: [
      change(".poimen-local/tasks/T-7/context-telemetry.jsonl", { responsibility: "local-runtime" }),
      change(".poimen-local/tasks/T-7/implementation.md", { change: "ADDED", responsibility: "lifecycle-artifact" }),
      change("src/Counter.test.tsx"),
      change("src/Counter.tsx"),
      change(".poimen-project/knowledge/business/counter.md"),
      change("scripts/deploy.sh", { authorization: "unexpected", repo_id: "api" }),
    ],
  }] };
  return { manifest, runtime };
}

describe("phase summary", () => {
  it("leads with what needs attention, groups changes by repository and orders code before records", () => {
    const { manifest, runtime } = fixture();
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["claude-code", "codex"], skillPrefix: "poimen" });
    expect(summary.phase.id).toBe("implementation");
    expect(summary.next.label).toBe("Testing");
    expect(summary.attention[0]?.severity).toBe("high");
    expect(summary.attention[0]?.text).toContain("scripts/deploy.sh");
    const web = summary.repositories.find((repo) => repo.id === "web-app")!;
    expect(web.changes.map((item) => item.kind)).toEqual(["code", "test", "knowledge", "task record"]);
    expect(web.hidden_local).toBe(1);
    expect(summary.repositories.find((repo) => repo.id === "api")!.changes[0]!.expected).toBe(false);
    expect(summary.next_actions[0]!.commands).toEqual([{ agent: "Claude Code", command: "/poimen-test" }, { agent: "Codex", command: "$poimen-test" }]);
    expect(summary.decisions[0]).toMatchObject({ gate: "requirements", status: "approved", by: "Dana Engineer", items: ["Only the counter page"] });
    expect(summary.risks.map((risk) => risk.severity)).toEqual(["high", "medium"]);
  });

  it("puts fixing first when the phase is blocked and surfaces blocking findings and pauses", () => {
    const { manifest, runtime } = fixture({ phases: { implementation: "failed" }, findings: [{ id: "F-1", status: "BLOCKED" }], auto: { status: "paused", paused_at_phase: "implementation", pause_reason: "Need the API base URL" } });
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen" });
    const severities = summary.attention.map((item) => item.severity);
    expect(severities).toContain("critical");
    expect(summary.attention.some((item) => item.text.includes("Need the API base URL"))).toBe(true);
    expect(summary.next_actions[0]!.label).toContain("Fix the blocking problem");
  });

  it("never shows a warning review as clean, whatever the manifest phase result says", () => {
    const { manifest, runtime } = fixture({ current: "human-review", phases: { testing: "passed", ai_review: "passed" }, review: [{ phase: "review", status: "passed", changes: [] }], findings: [{ id: "F1", status: "open" }, { id: "F2", status: "fixed" }] });
    const report = "# Review\r\n\r\n## Verdict (M)\r\n\r\nSTATUS: WARN\r\n\r\n## Human review (M)\r\n";
    const summary = buildPhaseSummary({ manifest, runtime, reviewReport: report, enabledAgents: ["claude-code"], skillPrefix: "poimen" });
    expect(summary.attention.some((item) => item.text.startsWith("AI review verdict is WARN with 1 open review finding(s): F1."))).toBe(true);
    expect(renderPhaseSummaryMarkdown(summary)).toContain("⚠️ AI review complete with warnings");
    expect(renderPhaseSummaryText(summary, false)).toContain("▲ AI review");
  });

  it("treats a BLOCKED verdict as blocking and ignores the unfilled template line", () => {
    const { manifest, runtime } = fixture({ current: "human-review", phases: { testing: "passed", ai_review: "passed" }, review: [{ phase: "review", status: "passed", changes: [] }] });
    const build = (reviewReport: string) => buildPhaseSummary({ manifest, runtime, reviewReport, enabledAgents: [], skillPrefix: "poimen" });
    const blocked = build("## Verdict (M)\nSTATUS: BLOCKED\n");
    expect(blocked.attention.some((item) => item.severity === "critical")).toBe(true);
    expect(blocked.next_actions[0]!.label).toContain("Fix the blocking problem");
    // Fail closed: an unfilled verdict is not a pass; it is flagged and approval is not offered.
    const unfilled = build("## Verdict (M)\n```\nSTATUS: PASS | WARN | BLOCKED\n```\n");
    expect(unfilled.attention.map((item) => item.severity)).toEqual(["high", "info"]);
    expect(unfilled.attention[0]!.text).toContain("has no clear AI review verdict");
    expect(unfilled.next_actions.some((action) => action.label.includes("approve or abandon"))).toBe(false);
  });

  it("reads the verdict from the shipped review template, wherever the report put it", () => {
    const { manifest, runtime } = fixture({ current: "human-review", phases: { testing: "passed", ai_review: "passed" }, review: [{ phase: "review", status: "passed", changes: [] }] });
    const build = (reviewReport: string) => buildPhaseSummary({ manifest, runtime, reviewReport, enabledAgents: [], skillPrefix: "poimen" }).attention.map((item) => item.severity);
    const template = fs.readFileSync(path.join(process.cwd(), "framework", "templates", "review.md"), "utf8");
    expect(build(template.replace("STATUS: PASS | WARN | BLOCKED", "STATUS: PASS"))).toEqual(["info"]);
    expect(build(template.replace("STATUS: PASS | WARN | BLOCKED", "STATUS: WARN"))).toContain("medium");
    expect(build(template.replace("STATUS: PASS | WARN | BLOCKED", "STATUS: BLOCKED"))).toContain("critical");
    // Fail closed: the unfilled template and status lines outside the newest verdict section are not a verdict.
    expect(build(template)).toEqual(["high", "info"]);
    expect(build("## Verdict (M)\n\n## External Context Used (M)\nSTATUS: PASS\nSTATUS: WARN\n")).toEqual(["high", "info"]);
  });

  it("offers approve/abandon through the agent at human review", () => {
    // A full lifecycle needs every phase's evidence and a readable review verdict before approval is offered.
    const passed = Object.fromEntries(["requirements", "plan", "readiness_validation", "implementation", "testing", "ai_review"].map((phase) => [phase, "passed"]));
    const { manifest, runtime } = fixture({ current: "human-review", phases: passed, review: [{ phase: "review", status: "passed", changes: [] }] });
    const summary = buildPhaseSummary({ manifest, runtime, reviewReport: "## Verdict (M)\nSTATUS: PASS\n", enabledAgents: ["claude-code"], skillPrefix: "poimen" });
    expect(summary.phase.id).toBe("ai_review");
    expect(summary.next.label).toBe("Human review");
    expect(summary.next_actions[0]!.label).toContain("approve or abandon");
  });

  it("describes automatic continuation without a command or a wait for input", () => {
    const { manifest, runtime } = fixture({
      current: "testing",
      review: [{ phase: "implementation", status: "passed", changes: [] }],
      auto: { status: "running" },
    });
    manifest.lifecycle.execution_mode = "auto";
    manifest.risk.classification = "low";
    manifest.risk.blast_radius.material_unknowns = [];
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen" });
    expect(summary.next_actions).toEqual([{ label: "Continuing automatically to Testing", commands: [] }]);
    expect(renderPhaseSummaryMarkdown(summary)).not.toContain("Nothing else happens until you choose");
  });

  it("keeps previous failures visible without blocking a recorded Auto Mode retest", () => {
    const { manifest, runtime } = fixture({
      current: "testing",
      review: [{ phase: "implementation", status: "passed", changes: [] }],
      findings: [{ id: "F-1", status: "BLOCKED" }],
      auto: { status: "running" },
    });
    manifest.lifecycle.execution_mode = "auto";
    manifest.risk.classification = "low";
    const testing = { test_cases: [{ id: "TC-1", status: "EXECUTED-FAIL" }] };
    const summary = buildPhaseSummary({ manifest, runtime, testing, enabledAgents: ["codex"], skillPrefix: "poimen" });
    expect(summary.attention.some(item => item.text.includes("TC-1"))).toBe(true);
    expect(summary.next_actions).toEqual([{ label: "Continuing automatically to Testing", commands: [] }]);
  });

  it("continues to Implementation when Auto Mode records a justified Tasks skip", () => {
    const { manifest, runtime } = fixture({
      current: "implementation",
      phases: { tasks: "skipped", implementation: "pending" },
      review: [{ phase: "plan", status: "passed", changes: [] }],
      auto: { status: "running" },
    });
    manifest.lifecycle.execution_mode = "auto";
    manifest.risk.classification = "low";
    manifest.lifecycle.workflow_selection.selected.splice(2, 0, "tasks");
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen" });
    expect(summary.progress.find(phase => phase.phase === "tasks")?.status).toBe("skipped");
    expect(summary.next.phase).toBe("implementation");
    expect(summary.next_actions).toEqual([{ label: "Continuing automatically to Implementation", commands: [] }]);
  });

  it("does not offer human review for a completed requirements-only lifecycle", () => {
    const { manifest, runtime } = fixture({
      current: "done",
      review: [{ phase: "requirements", status: "passed", changes: [] }],
      auto: { status: "completed" },
    });
    manifest.lifecycle.execution_mode = "auto";
    manifest.risk.classification = "low";
    manifest.lifecycle.workflow_selection.selected = ["requirements"];
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen" });
    expect(summary.next.label).toBe("Done");
    expect(summary.next_actions).toEqual([{ label: "Lifecycle complete", commands: [] }]);
  });

  it("reports cancellation without a next command", () => {
    const { manifest, runtime } = fixture({
      current: "testing",
      review: [{ phase: "testing", status: "pending", changes: [] }],
      auto: { status: "cancelled" },
    });
    manifest.lifecycle.execution_mode = "auto";
    manifest.risk.classification = "low";
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen" });
    expect(summary.next).toEqual({ phase: null, label: "Cancelled" });
    expect(summary.next_actions).toEqual([{ label: "Lifecycle cancelled", commands: [] }]);
  });

  it("reports abandonment without reopening an unfinished phase", () => {
    const { manifest, runtime } = fixture({
      current: "done",
      phases: { plan: "pending" },
      review: [{ phase: "requirements", status: "passed", changes: [] }],
    });
    Object.assign(manifest.lifecycle, { disposition: { state: "abandoned" } });
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen" });
    expect(summary.next).toEqual({ phase: null, label: "Abandoned" });
    expect(summary.next_actions).toEqual([{ label: "Lifecycle abandoned", commands: [] }]);
  });

  it("offers Abandon while a blocking finding makes final approval ineligible", () => {
    const { manifest, runtime } = fixture({
      current: "human-review",
      phases: { testing: "passed", ai_review: "passed" },
      review: [{ phase: "review", status: "passed", changes: [] }],
      findings: [{ id: "F-1", status: "BLOCKED" }],
    });
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen" });
    const commands = summary.next_actions.flatMap(action => action.commands.map(item => item.command));
    expect(commands.some(command => command.includes("--abandon"))).toBe(true);
    expect(commands.some(command => command.includes("--approve"))).toBe(false);
  });

  it("reports a recorded return to Implementation instead of forwarding failed Testing to Review", () => {
    const { manifest, runtime } = fixture({
      current: "implementation",
      phases: { implementation: "pending", testing: "failed" },
      review: [{ phase: "testing", status: "failed", changes: [] }],
      auto: { status: "running" },
    });
    manifest.lifecycle.execution_mode = "auto";
    manifest.risk.classification = "low";
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen" });
    expect(summary.next).toEqual({ phase: "implementation", label: "Implementation" });
    expect(summary.next_actions).toEqual([{ label: "Returning automatically to Implementation", commands: [] }]);
  });

  it("renders Markdown with severity markers for agent chats and colours only when enabled in a terminal", () => {
    const { manifest, runtime } = fixture();
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["claude-code"], skillPrefix: "poimen" });
    const markdown = renderPhaseSummaryMarkdown(summary);
    for (const heading of ["#### Needs your attention", "#### Decisions so far", "#### Risks", "#### Changed in this phase", "#### What next"]) expect(markdown).toContain(heading);
    expect(markdown).toContain("🔴 **High**");
    expect(markdown).toContain("outside approved scope");
    expect(markdown).toContain("`/poimen-test`");
    expect(renderPhaseSummaryText(summary, false)).not.toContain("\u001b[");
    expect(renderPhaseSummaryText(summary, true)).toContain("\u001b[");
  });

  it("rejects an unknown phase name with the valid list", () => {
    const { manifest, runtime } = fixture();
    expect(() => buildPhaseSummary({ manifest, runtime, enabledAgents: [], skillPrefix: "poimen", phase: "deploy" })).toThrow(/Unknown phase "deploy"/);
  });
  it("shows a pending approval as the thing that needs the engineer, with approve-and-continue first", () => {
    const { manifest, runtime } = fixture({ current: "requirements", phases: { requirements: "pending", plan: "pending", implementation: "pending" }, review: [{ phase: "requirements", status: "passed", changes: [] }] });
    manifest.approvals.requirements = { status: "pending", decided_by: null, conditions: [] } as any;
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen" });
    expect(summary.phase.status).toBe("awaiting-approval");
    expect(summary.attention[0]).toEqual({ severity: "medium", text: "Your approval of the requirements is needed before the next phase" });
    expect(summary.next_actions[0]!.label).toBe("Approve the requirements and continue to Plan");
    expect(summary.next_actions[0]!.commands).toEqual([{ agent: "Codex", command: "$poimen-plan" }]);
    expect(renderPhaseSummaryMarkdown(summary)).toContain("Requirements done — waiting for your approval");
  });
});

describe("phase-end directive", () => {
  function directiveFixture(overrides: Parameters<typeof fixture>[0] = {}, phase = "implementation") {
    const data = fixture({
      current: "testing", auto: { status: "running" },
      review: [{ phase: "implementation", status: "passed", changes: [] }],
      ...overrides,
    });
    data.manifest.lifecycle.execution_mode = "auto";
    data.manifest.risk.classification = "low";
    const input = { ...data, phase, enabledAgents: ["claude-code", "codex", "gemini-cli"], skillPrefix: "acme" };
    return { ...input, summary: buildPhaseSummary(input) };
  }

  it("does not say a running Auto Mode phase is waiting for approval", () => {
    const input = directiveFixture({ current: "plan", phases: { requirements: "passed", plan: "pending" }, review: [{ phase: "requirements", status: "passed", changes: [] }] }, "requirements");
    input.manifest.approvals.requirements = { status: "pending", decided_by: null, conditions: [] } as any;
    const summary = buildPhaseSummary(input);
    expect(summary.phase.status).toBe("passed");
    expect(summary.attention.some(item => item.text.includes("Your approval"))).toBe(false);
    // The stale record is still surfaced, quietly, so a gate the agent failed to pause at is not hidden.
    expect(summary.attention.filter(item => item.text.includes("still recorded as pending")).map(item => item.severity)).toEqual(["low"]);
    expect(summary.next_actions[0]!.label).toBe("Continuing automatically to Plan");
  });

  it("continues past Tasks when Auto Mode persisted a skip", () => {
    const input = directiveFixture({
      current: "implementation", phases: { requirements: "passed", plan: "passed", tasks: "skipped", implementation: "pending" },
      review: [{ phase: "tasks", status: "skipped", changes: [] }],
    }, "tasks");
    input.manifest.lifecycle.workflow_selection.selected = ["requirements", "plan", "tasks", "implementation"];
    const summary = buildPhaseSummary(input);
    expect(buildPhaseEndDirective({ ...input, summary })).toContain("NEXT (auto): continue now with Implementation");
    expect(summary.next_actions[0]!.label).toBe("Continuing automatically to Implementation");
  });

  it("pauses both the summary and handoff when risk, readiness or the phase-end result blocks implementation", () => {
    for (const problem of ["high", "critical", "failed", "pending", "conflict", "no reason"]) {
      const input = directiveFixture({
        current: "implementation", phases: { tasks: "skipped", implementation: "pending" },
        review: [{ phase: "plan", status: problem === "conflict" ? "failed" : "passed", changes: [] }],
      }, "plan");
      input.manifest.lifecycle.workflow_selection.selected.splice(2, 0, "tasks");
      if (problem === "high" || problem === "critical") input.manifest.risk.classification = problem;
      if (problem === "failed" || problem === "pending") input.manifest.phases.readiness_validation = problem;
      if (problem === "no reason") input.manifest.lifecycle.tasks_skip_reason = " ";
      const summary = buildPhaseSummary({ ...input, phaseEnd: true });
      expect(summary.next_actions.map(action => action.label)).toEqual(["Pause here"]);
      expect(buildPhaseEndDirective({ ...input, summary })).toMatch(/^NEXT \(auto, paused\)/);
    }
  });

  it("continues a completed Auto Mode phase using every enabled native command", () => {
    expect(buildPhaseEndDirective(directiveFixture())).toBe(
      "NEXT (auto): continue now with Testing (Claude Code /acme-test, Codex $acme-test, Gemini CLI /acme-test). Do not stop and do not ask: no pause condition is recorded.",
    );
  });

  it("uses the selected phases and skips Tasks when that skip is recorded", () => {
    const data = directiveFixture({
      current: "implementation", phases: { tasks: "skipped", implementation: "pending" },
      review: [{ phase: "plan", status: "passed", changes: [] }],
    }, "plan");
    data.manifest.lifecycle.workflow_selection.selected.splice(2, 0, "tasks");
    expect(buildPhaseEndDirective(data)).toMatch(/^NEXT \(auto\): continue now with Implementation/);
  });

  it("pauses on a failed phase even if the run is still marked running", () => {
    const data = directiveFixture({ phases: { implementation: "failed" } });
    expect(buildPhaseEndDirective(data)).toBe("NEXT (auto, paused): stop and ask the engineer: Implementation failed; see the phase artifact for the reason.");
  });

  it("prefers a critical finding over a high attention item", () => {
    const data = directiveFixture({ findings: [{ id: "F-1", status: "BLOCKED" }] });
    data.summary.attention.unshift({ severity: "high", text: "An out-of-scope change" });
    expect(buildPhaseEndDirective(data)).toBe("NEXT (auto, paused): stop and ask the engineer: 1 blocking review finding(s): F-1.");
  });

  it("pauses on a high attention item", () => {
    const data = directiveFixture();
    data.summary.attention.push({ severity: "high", text: "An out-of-scope change" });
    expect(buildPhaseEndDirective(data)).toBe("NEXT (auto, paused): stop and ask the engineer: An out-of-scope change.");
  });

  it("keeps the phase-end summary from offering automatic continuation when attention requires a pause", () => {
    const data = directiveFixture({ findings: [{ id: "F-1", status: "BLOCKED" }] });
    const summary = buildPhaseSummary({ ...data, phaseEnd: true });
    expect(summary.next_actions.map(action => action.label)).toEqual(["Pause here"]);
    expect(buildPhaseEndDirective({ ...data, summary })).toMatch(/^NEXT \(auto, paused\)/);
  });

  it("prefers the persisted pause reason and keeps it on one line", () => {
    const data = directiveFixture({
      auto: { status: "paused", pause_reason: "Confirm the supported browsers.\nRecord the answer." },
      findings: [{ id: "F-1", status: "BLOCKED" }],
    });
    expect(buildPhaseEndDirective(data)).toBe("NEXT (auto, paused): stop and ask the engineer: Confirm the supported browsers. Record the answer.");
  });

  it("does not claim the summary is shown when it is unavailable", () => {
    const data = { ...directiveFixture(), summary: null, unavailableReason: "runtime unreadable" };
    data.manifest.lifecycle.execution_mode = "manual";
    const next = buildPhaseEndDirective(data);
    expect(next).not.toContain("Show the summary above verbatim");
    expect(next).toContain("could not be built (runtime unreadable)");
    expect(next).toContain("poimen task summary --last");
  });

  it("stops and offers the summary choices in manual mode", () => {
    const data = directiveFixture();
    data.manifest.lifecycle.execution_mode = "manual";
    expect(buildPhaseEndDirective(data)).toBe('NEXT (manual): stop here. Show the summary above verbatim, then ask the engineer which "What next" option to take.');
  });

  for (const status of ["running", "completed"]) {
    it(`hands off to human review after the last selected phase when Auto Mode is ${status}`, () => {
      const data = directiveFixture({
        auto: { status }, current: "human-review", phases: { testing: "skipped", ai_review: "passed" },
        review: [{ phase: "review", status: "passed", changes: [] }],
      }, "review");
      expect(buildPhaseEndDirective(data)).toBe(
        "NEXT (human review): all phases done. Show the summary above verbatim, then ask the engineer to approve or abandon (record with poimen approve --agent-session after they choose).",
      );
    });
  }

  it("stops at a cancelled or closed selection without offering a new decision", () => {
    const cancelled = directiveFixture({ auto: { status: "cancelled" } });
    expect(buildPhaseEndDirective(cancelled)).toContain("Auto mode was cancelled.");
    const done = directiveFixture({ current: "done", auto: { status: "completed" } });
    done.manifest.lifecycle.workflow_selection.selected = ["requirements"];
    expect(buildPhaseEndDirective({ ...done, phase: "requirements" })).toContain("The task is already closed.");
  });

  it("pauses if the summary is unavailable or the next phase was not persisted", () => {
    expect(buildPhaseEndDirective({ ...directiveFixture(), summary: null })).toContain("The phase summary is unavailable");
    expect(buildPhaseEndDirective(directiveFixture({ current: "implementation" }))).toContain("The manifest does not record an eligible next phase");
  });
});

describe("phase summary extras", () => {
  it("flags a conditionally-passed AI review with no verdict or findings", () => {
    const { manifest, runtime } = fixture({ current: "human-review", phases: { testing: "passed", ai_review: "conditionally-passed" }, review: [{ phase: "review", status: "passed", changes: [] }] });
    const summary = buildPhaseSummary({ manifest, runtime, enabledAgents: ["codex"], skillPrefix: "poimen", reviewPath: "review.md" });
    expect(summary.attention.some((item) => item.severity === "medium" && item.text === "AI review passed with conditions. Read review.md before approving")).toBe(true);
    expect(summary.progress.find((item) => item.phase === "ai_review")?.status).toBe("passed-with-warnings");
  });


  it("shows a closed task as approved or abandoned, not as waiting for approval", () => {
    const report = "## STATUS\n\nWARN\n";
    for (const state of ["approved", "abandoned"] as const) {
      const { manifest, runtime } = fixture({ current: "done", phases: { testing: "passed", ai_review: "passed" }, review: [{ phase: "review", status: "passed", changes: [] }] });
      (manifest.lifecycle as any).disposition = { state };
      const summary = buildPhaseSummary({ manifest, runtime, reviewReport: report, enabledAgents: ["codex"], skillPrefix: "poimen" });
      const md = renderPhaseSummaryMarkdown(summary);
      expect(md).toContain(`Task ${state}`);
      expect(renderPhaseSummaryText(summary, false)).toContain(`Task ${state}`);
      expect(summary.attention.some((item) => /before approving|Waiting for your final review/.test(item.text))).toBe(false);
      const human = summary.progress.find((item) => item.phase === "human_review")?.status;
      expect(human).toBe(state);
    }
  });
});
