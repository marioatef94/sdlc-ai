import { describe, expect, it } from "../test-api.js";
import { deriveTaskRepositoryMap } from "../../src/lifecycle/repository-map.js";
import { buildTaskDashboard, renderTaskDashboardHtml, renderTaskDashboardText } from "../../src/reporting/task-dashboard.js";

const project = { repo: { id: "control" }, workspace: { repos: [{ id: "web" }, { id: "api" }, { id: "audit" }] } };
function manifest(): any {
  return {
    task: { id: "TASK-1", title: "Checkout <script>" },
    source_control: { repositories: [{ repo_id: "web" }, { repo_id: "api" }] },
    repos: { primary: "web", supporting: ["api", "audit"], affected: [
      { name: "web", role: "current-owner", access: "read-write", change_expected: true, reason: "checkout UI", expected_areas: ["src/checkout/**"] },
      { name: "api", role: "provider", access: "read-write", change_expected: true },
      { name: "audit", role: "consumer", access: "read-write", change_expected: false, validation_expected: true },
    ], scope_expansion_proposals: [{ candidate_repo: "identity", approval_status: "proposed" }] },
    contracts: [{ type: "http", owner: "api", consumer: "web", impact: "compatible" }],
    lifecycle: { execution_mode: "auto", current_phase: "human-review", auto_run: { status: "completed" } },
    phases: { requirements: "passed", analysis: "passed", clarification: "passed", plan: "passed", readiness_validation: "passed", tasks: "skipped", implementation: "passed", testing: "failed", ai_review: "pending", human_review: "pending" },
    risk: { classification: "high", blast_radius: { dimensions: ["cross-repository"], material_unknowns: [] } },
    approvals: { human_review: { status: "pending" } },
    review_findings: [{ reviewer: "security-reviewer", status: "BLOCKED" }],
    knowledge_reconciliation: { repos: [{ updated_documents: ["knowledge/contracts.md"], unchanged_documents: ["knowledge/index.md"], deviations: [] }] },
    capability_context: { requests: [], resolution: {} },
  };
}
const change = (repo_id: string, path: string, authorization = "expected") => ({ repo_id, path, change: "MODIFIED", authorization, responsibility: "repository" });
const runtime = { phase_change_reviews: [{ phase: "implementation", changes: [change("web", "src/index.ts"), change("api", "src/index.ts"), change("identity", "src/auth.ts", "unexpected")] }] };

describe("derived task repository map", () => {
  it("distinguishes targets, validation-only, contracts and identical paths in different repos", () => {
    const map = deriveTaskRepositoryMap(project, manifest(), runtime);
    expect(map.repositories.find((repo) => repo.id === "audit")?.role).toBe("validation-only");
    expect(map.repositories.find((repo) => repo.id === "web")?.expected_areas).toEqual(["src/checkout/**"]);
    expect(map.repositories.find((repo) => repo.id === "web")?.relationships[0]?.repository).toBe("api");
    expect(map.repositories.find((repo) => repo.id === "web")?.actual_changes[0]?.path).toBe("src/index.ts");
    expect(map.repositories.find((repo) => repo.id === "api")?.actual_changes[0]?.path).toBe("src/index.ts");
  });
  it("exposes unexpected actual repositories without expanding expected scope", () => {
    const source = manifest();
    const before = JSON.stringify(source);
    const map = deriveTaskRepositoryMap(project, source, runtime);
    expect(map.unexpected_changed_repositories).toContain("identity");
    expect(map.repositories.find((repo) => repo.id === "identity")?.expected_change).toBe(null);
    expect(map.scope_expansion_proposals[0]?.status).toBe("proposed");
    expect(JSON.stringify(source)).toBe(before);
  });
  it("rejects absolute and traversing paths from display", () => {
    const map = deriveTaskRepositoryMap(project, manifest(), { phase_change_reviews: [{ phase: "implementation", changes: [change("web", "C:/secret/key"), change("web", "../private")] }] });
    expect(map.repositories.find((repo) => repo.id === "web")?.actual_changes).toEqual([]);
  });
  it("keeps a context-only repository separate from a validation-only repository", () => {
    const source = manifest();
    source.repos.affected.push({ name: "catalog", role: "consumer", access: "read-only-analysis", change_expected: false });
    const map = deriveTaskRepositoryMap(project, source);
    expect(map.repositories.find((repo) => repo.id === "catalog")?.role).toBe("context-only");
    expect(map.repositories.find((repo) => repo.id === "audit")?.role).toBe("validation-only");
  });
});

describe("full task dashboard", () => {
  it("keeps failed, proposed and unavailable evidence separate and human review pending", () => {
    const source = manifest(); const before = JSON.stringify(source);
    const report = buildTaskDashboard(project, source, runtime, { test_cases: [
      { status: "EXECUTED-PASS" }, { status: "EXECUTED-FAIL" }, { status: "PROPOSED" }, { status: "UNAVAILABLE" },
    ], limitations: ["browser unavailable"] });
    expect(report.testing.counts["EXECUTED-FAIL"]).toBe(1);
    expect(report.testing.counts.PROPOSED).toBe(1);
    expect(report.testing.counts.UNAVAILABLE).toBe(1);
    expect(report.human_review).toBe("PENDING");
    expect(report.ai_review.findings[0]?.reviewer).toBe("security-reviewer");
    expect(report.warnings.some((warning) => warning.includes("identity"))).toBe(true);
    expect(JSON.stringify(source)).toBe(before);
  });
  it("requires persisted human approval before showing approved and keeps disposition separate", () => {
    const source = manifest(); source.phases.ai_review = "passed";
    expect(buildTaskDashboard(project, source).human_review).toBe("PENDING");
    source.approvals.human_review.status = "approved";
    expect(buildTaskDashboard(project, source).human_review).toBe("APPROVED");
    source.lifecycle.disposition = { state: "approved" };
    expect(buildTaskDashboard(project, source).human_review).toBe("APPROVED");
    source.lifecycle.disposition.state = "abandoned";
    expect(buildTaskDashboard(project, source).task.disposition).toBe("abandoned");
  });
  it("escapes HTML and renders auto pause and missing testing results", () => {
    const source = manifest(); source.lifecycle.auto_run.status = "paused";
    const report = buildTaskDashboard(project, source);
    const html = renderTaskDashboardHtml(report);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(renderTaskDashboardText(report)).toContain("Structured results unavailable");
    expect(report.task.auto_status).toBe("paused");
  });
  it("shows partial lifecycle, rejection and abandonment without AI promotion", () => {
    const source = manifest();
    source.phases.analysis = "pending"; source.phases.ai_review = "passed";
    source.approvals.human_review.status = "rejected";
    source.lifecycle.disposition = { state: "abandoned" };
    const report = buildTaskDashboard(project, source);
    expect(report.lifecycle.find((phase) => phase.phase === "analysis")?.status).toBe("pending");
    expect(report.human_review).toBe("REJECTED");
    expect(report.task.disposition).toBe("abandoned");
  });
  it("redacts credential-like text and machine paths from derived output", () => {
    const source = manifest();
    source.task.title = "Inspect C:\\Users\\Example\\private password=hunter2";
    source.repos.affected[0].reason = "token=abcdef123";
    const report = buildTaskDashboard(project, source);
    const json = JSON.stringify(report);
    expect(json).not.toContain("hunter2");
    expect(json).not.toContain("C:\\Users\\Example");
    expect(json).not.toContain("abcdef123");
  });
});
