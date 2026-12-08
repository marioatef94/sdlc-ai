import * as fs from "node:fs";
import { taskTestingReportPath } from "./task-testing-report.js";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath } from "../framework/paths.js";
import { deriveTaskRepositoryMap, type TaskRepositoryMap } from "../lifecycle/repository-map.js";
import { loadFramework } from "../config/framework-loader.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { CliError } from "../types/index.js";
import { safeDisplayText } from "../utils/public-text.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

const PHASES = ["requirements", "analysis", "clarification", "plan", "readiness_validation", "tasks", "implementation", "testing", "ai_review", "human_review"] as const;
const TEST_STATUSES = ["EXECUTED-PASS", "EXECUTED-FAIL", "INSPECTED", "PROPOSED", "UNAVAILABLE"] as const;

export interface TaskDashboard {
  schema_version: 1;
  task: { id: string; title: string; execution_mode: string; current_phase: string; disposition: string; auto_status: string };
  risk: { classification: string; blast_radius: string[]; unknowns: string[] };
  lifecycle: Array<{ phase: string; status: string; owner: "AI" | "HUMAN" }>;
  scope: { approval: string; repository_deviations: string[]; expansion_proposals: Array<{ repository: string; status: string }>; out_of_scope_observations: "unstructured" };
  repositories: TaskRepositoryMap;
  changes: Array<{ repository: string; files: number; unexpected: number }>;
  testing: { status: "available" | "unavailable"; counts: Record<string, number>; limitations: number };
  ai_review: { status: string; findings: Array<{ status: string; reviewer: string }> };
  knowledge: { updated: number; unchanged: number; deviations: number };
  integrations: Array<{ capability: string; status: string }>;
  human_review: "PENDING" | "APPROVED" | "REJECTED";
  warnings: string[];
}

export function buildTaskDashboard(project: any, manifest: any, runtime?: any, testing?: any): TaskDashboard {
  const repositories = deriveTaskRepositoryMap(project, manifest, runtime, testing);
  const counts = Object.fromEntries(TEST_STATUSES.map((status) => [status, 0])) as Record<string, number>;
  for (const test of testing?.test_cases ?? []) if (Object.hasOwn(counts, test.status)) counts[test.status] = (counts[test.status] ?? 0) + 1;
  const findings = (manifest?.review_findings ?? []).map((finding: any) => ({ status: String(finding.status ?? "UNKNOWN"), reviewer: safeDisplayText(finding.reviewer ?? finding.role ?? "unspecified") }));
  const knowledgeRows = manifest?.knowledge_reconciliation?.repos?.length ? manifest.knowledge_reconciliation.repos : [manifest?.knowledge_reconciliation ?? {}];
  const sum = (field: string) => knowledgeRows.reduce((total: number, row: any) => total + (row?.[field]?.length ?? 0), 0);
  const decision = manifest?.approvals?.human_review?.status;
  const disposition = manifest?.lifecycle?.disposition?.state ?? "none";
  const human_review = decision === "rejected" ? "REJECTED" : decision === "approved" ? "APPROVED" : "PENDING";
  const warnings = [
    ...repositories.unexpected_changed_repositories.map((id) => `${id}: actual changes exceed recorded expected repository scope.`),
    ...(!testing && manifest?.phases?.testing !== "pending" ? ["Structured testing results are unavailable."] : []),
    ...(runtime?.active_phase_change ? ["A phase change review is unfinished."] : []),
    ...(testing?.limitations?.length ? [`${testing.limitations.length} testing limitation(s) recorded.`] : []),
  ];
  return {
    schema_version: 1,
    task: { id: String(manifest.task.id), title: safeDisplayText(manifest.task.title), execution_mode: String(manifest.lifecycle.execution_mode),
      current_phase: String(manifest.lifecycle.current_phase), disposition: String(disposition), auto_status: String(manifest.lifecycle.auto_run?.status ?? "not-requested") },
    risk: { classification: String(manifest.risk?.classification || "unassessed"), blast_radius: (manifest.risk?.blast_radius?.dimensions ?? []).map(safeDisplayText), unknowns: (manifest.risk?.blast_radius?.material_unknowns ?? []).map(safeDisplayText) },
    lifecycle: PHASES.map((phase) => ({ phase, status: String(manifest.phases?.[phase] ?? "pending"), owner: phase === "human_review" ? "HUMAN" as const : "AI" as const })),
    scope: { approval: String(manifest.approvals?.scope?.status ?? "pending"), repository_deviations: repositories.unexpected_changed_repositories,
      expansion_proposals: repositories.scope_expansion_proposals, out_of_scope_observations: "unstructured" },
    repositories,
    changes: repositories.repositories.map((repo) => ({ repository: repo.id, files: new Set(repo.actual_changes.map((item) => item.path)).size,
      unexpected: repo.actual_changes.filter((item) => item.authorization === "unexpected").length })),
    testing: { status: testing ? "available" : "unavailable", counts, limitations: testing?.limitations?.length ?? 0 },
    ai_review: { status: String(manifest.phases?.ai_review ?? "pending"), findings },
    knowledge: { updated: sum("updated_documents"), unchanged: sum("unchanged_documents"), deviations: sum("deviations") },
    integrations: (manifest.capability_context?.requests ?? []).map((request: any) => {
      const evidence = (testing?.execution_sources?.integrations ?? []).find((source: any) => source.capability === request.capability);
      return { capability: String(request.capability), status: evidence ? String(evidence.status) : manifest.capability_context?.resolution?.[request.capability] ? "resolved; no execution evidence" : "unresolved" };
    }),
    human_review, warnings,
  };
}

/** Load only canonical task artifacts. Missing optional artifacts remain visibly unavailable. */
export function loadTaskDashboard(cwd: string, taskId: string): TaskDashboard {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(taskId)) throw new CliError("Invalid task ID.");
  const root = path.resolve(cwd);
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Task dashboard requires a configured Poimen repository.");
  if (discovery.manifest.identity?.mode === "workspace" && discovery.manifest.identity.workspace?.role === "member") throw new CliError("Run task dashboard from the workspace control repository.");
  const ns = discovery.ns;
  const readYaml = (file: string) => readBoundedYaml(file);
  const project: any = readYaml(path.join(root, `.${ns.id}-project`, "project.yaml"));
  const taskDir = path.join(root, ns.tasksDir, taskId);
  const manifestFile = path.join(taskDir, "manifest.yaml");
  if (!fs.existsSync(manifestFile)) throw new CliError(`Task ${taskId} has no manifest.`);
  const manifest: any = readYaml(manifestFile);
  const validator = new SchemaValidator(loadFramework());
  validator.assertValid("task-manifest.schema.json", manifest, manifestFile);
  if (manifest.task.id !== taskId) throw new CliError(`Task manifest identity mismatch: ${taskId}.`);
  const runtimeFile = path.join(root, localPath(ns, `tasks/${taskId}/runtime.yaml`));
  const runtime: any = fs.existsSync(runtimeFile) ? readYaml(runtimeFile) : undefined;
  if (runtime) validator.assertValid("task-runtime.schema.json", runtime, runtimeFile);
  if (runtime && runtime.task_id !== taskId) throw new CliError(`Task runtime identity mismatch: ${taskId}.`);
  const testingFile = taskTestingReportPath(root, ns, taskId);
  const testing: any = fs.existsSync(testingFile) ? JSON.parse(readBoundedText(testingFile, MAX_REPOSITORY_TEXT_BYTES, "task-dashboard.ts input")) : undefined;
  if (testing) validator.assertValid("testing-report.schema.json", testing, testingFile);
  if (testing && testing.task.id !== taskId) throw new CliError(`Testing report identity mismatch: ${taskId}.`);
  return buildTaskDashboard(project, manifest, runtime, testing);
}

export function renderTaskDashboardText(report: TaskDashboard): string {
  const lines = [`Poimen Task — ${report.task.id}`, report.task.title, `Mode: ${report.task.execution_mode}  Phase: ${report.task.current_phase}  Auto: ${report.task.auto_status}  Disposition: ${report.task.disposition}`, `Risk: ${report.risk.classification}`, "", "Lifecycle"];
  for (const phase of report.lifecycle) lines.push(`  ${phase.owner === "HUMAN" ? "HUMAN " : ""}${phase.phase}: ${phase.status}`);
  lines.push("", `Scope approval: ${report.scope.approval}`, `Repository deviations: ${report.scope.repository_deviations.length ? report.scope.repository_deviations.join(", ") : "none recorded"}`);
  if (report.scope.expansion_proposals.length) lines.push(`Scope proposals: ${report.scope.expansion_proposals.map((item) => `${item.repository} (${item.status})`).join(", ")}`);
  lines.push("Out-of-scope observations: consult lifecycle artifacts (unstructured)");
  lines.push("", "Task Repository Map");
  for (const repo of report.repositories.repositories) {
    lines.push(`  ${repo.id}: ${repo.role}; expected change: ${repo.expected_change === null ? "unknown" : repo.expected_change ? "yes" : "no"}; actual files: ${new Set(repo.actual_changes.map((item) => item.path)).size}${repo.deviation ? "; DEVIATION" : ""}`);
    if (repo.expected_areas.length) lines.push(`    expected areas: ${repo.expected_areas.join(", ")}`);
    if (repo.relationships.length) lines.push(`    contracts: ${repo.relationships.map((item) => `${item.type} → ${item.repository} (${item.impact})`).join(", ")}`);
  }
  lines.push("", "Testing", ...TEST_STATUSES.map((status) => `  ${status}: ${report.testing.counts[status]}`));
  if (report.testing.status === "unavailable") lines.push("  Structured results unavailable");
  lines.push("", `AI review: ${report.ai_review.status}`);
  for (const finding of report.ai_review.findings) lines.push(`  ${finding.reviewer}: ${finding.status}`);
  lines.push(`Knowledge: ${report.knowledge.updated} updated, ${report.knowledge.unchanged} unchanged, ${report.knowledge.deviations} deviations`);
  lines.push(`Human decision: ${report.human_review}`);
  if (report.warnings.length) lines.push("", "Warnings", ...report.warnings.map((warning) => `  ${warning}`));
  return lines.join("\n");
}

export function renderTaskDashboardHtml(report: TaskDashboard): string {
  const escape = (value: unknown) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  const section = (name: string, rows: string[]) => `<section><h2>${escape(name)}</h2><ul>${rows.map((row) => `<li>${escape(row)}</li>`).join("")}</ul></section>`;
  const repos = report.repositories.repositories.map((repo) => `${repo.id}: ${repo.role}; expected=${repo.expected_change ?? "unknown"}; actual files=${new Set(repo.actual_changes.map((item) => item.path)).size}${repo.deviation ? "; DEVIATION" : ""}`);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Poimen Task ${escape(report.task.id)}</title><style>body{font:16px system-ui,sans-serif;max-width:65rem;margin:2rem auto;padding:0 1rem;color:#18212b;background:#f7f9fc}main{background:white;border:1px solid #d8e0ea;border-radius:12px;padding:2rem}h1,h2{color:#16345b}section{border-top:1px solid #d8e0ea;margin-top:1.5rem}li{margin:.4rem 0}.decision{font-weight:700}</style><main><h1>Poimen Task — ${escape(report.task.id)}</h1><p>${escape(report.task.title)}</p><p>Mode: ${escape(report.task.execution_mode)} · Phase: ${escape(report.task.current_phase)} · Auto: ${escape(report.task.auto_status)} · Risk: ${escape(report.risk.classification)}</p>${section("Lifecycle", report.lifecycle.map((item) => `${item.owner === "HUMAN" ? "HUMAN " : ""}${item.phase}: ${item.status}`))}${section("Scope", [`Approval: ${report.scope.approval}`, `Repository deviations: ${report.scope.repository_deviations.join(", ") || "none recorded"}`, `Expansion proposals: ${report.scope.expansion_proposals.map((item) => `${item.repository} (${item.status})`).join(", ") || "none recorded"}`, "Out-of-scope observations: consult lifecycle artifacts (unstructured)"])}${section("Task Repository Map", repos)}${section("Testing", [...TEST_STATUSES.map((status) => `${status}: ${report.testing.counts[status]}`), `Structured results: ${report.testing.status}`])}${section("AI review", [report.ai_review.status, ...report.ai_review.findings.map((item) => `${item.reviewer}: ${item.status}`)])}${section("Knowledge", [`${report.knowledge.updated} updated; ${report.knowledge.unchanged} unchanged; ${report.knowledge.deviations} deviations`])}${section("Warnings", report.warnings)}<section><h2>Human review</h2><p class="decision">${escape(report.human_review)}</p></section></main></html>`;
}
