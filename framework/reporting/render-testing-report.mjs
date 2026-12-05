#!/usr/bin/env node

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SCHEMA = path.resolve(HERE, "../schemas/testing-report.schema.json");

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function resolvePointer(root, pointer) {
  if (!pointer.startsWith("#/")) throw new Error(`Unsupported schema reference: ${pointer}`);
  return pointer.slice(2).split("/").reduce((value, part) => value?.[part.replaceAll("~1", "/").replaceAll("~0", "~")], root);
}

function typeMatches(value, type) {
  if (type === "null") return value === null;
  if (type === "array") return Array.isArray(value);
  if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  if (type === "integer") return Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === type;
}

function validateNode(value, schema, root, location, errors) {
  if (schema.$ref) return validateNode(value, resolvePointer(root, schema.$ref), root, location, errors);
  if (schema.anyOf) {
    const valid = schema.anyOf.some((candidate) => {
      const candidateErrors = [];
      validateNode(value, candidate, root, location, candidateErrors);
      return candidateErrors.length === 0;
    });
    if (!valid) errors.push(`${location} does not match any allowed shape`);
    return;
  }
  if (Object.hasOwn(schema, "const") && value !== schema.const) errors.push(`${location} must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${location} must be one of ${schema.enum.join(" | ")}`);
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => typeMatches(value, type))) {
      errors.push(`${location} must be ${types.join(" or ")}`);
      return;
    }
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const properties = schema.properties ?? {};
    for (const required of schema.required ?? []) {
      if (!Object.hasOwn(value, required)) errors.push(`${location}.${required} is required`);
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) if (!Object.hasOwn(properties, key)) errors.push(`${location}.${key} is not allowed`);
    }
    for (const [key, child] of Object.entries(properties)) {
      if (Object.hasOwn(value, key)) validateNode(value[key], child, root, `${location}.${key}`, errors);
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${location} must contain at least ${schema.minItems} item(s)`);
    if (schema.items) value.forEach((item, index) => validateNode(item, schema.items, root, `${location}[${index}]`, errors));
  }
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${location} must not be empty`);
    if (schema.format === "date-time" && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value)))) {
      errors.push(`${location} must be an ISO-8601 date-time`);
    }
  }
  if (typeof value === "number" && schema.minimum !== undefined && value < schema.minimum) errors.push(`${location} must be >= ${schema.minimum}`);
}

export function validateAgainstSchema(data, schema) {
  const errors = [];
  validateNode(data, schema, schema, "$", errors);
  if (errors.length) throw new Error(`Invalid normalized testing report:\n- ${errors.join("\n- ")}`);
  return data;
}

export function validateTestingResults(data, schema) {
  const errors = [];
  validateNode(data, schema, schema, "$", errors);
  if (errors.length === 0 && data.acceptance_criteria.evidenced + data.acceptance_criteria.gaps !== data.acceptance_criteria.total) {
    errors.push("$.acceptance_criteria evidenced + gaps must equal total");
  }
  if (errors.length === 0) {
    const caseIds = new Set(data.test_cases.map((testCase) => testCase.id));
    if (caseIds.size !== data.test_cases.length) errors.push("$.test_cases ids must be unique");
    for (const issue of data.issues) {
      for (const id of issue.test_case_ids) if (!caseIds.has(id)) errors.push(`$.issues ${issue.id} references unknown test case ${id}`);
    }
    for (const testCase of data.test_cases) {
      if (testCase.status === "EXECUTED-FAIL" && testCase.failure_classification === "NONE") {
        errors.push(`$.test_cases ${testCase.id} must diagnose an executed failure or use UNKNOWN`);
      }
      if (testCase.status !== "EXECUTED-FAIL" && testCase.failure_classification !== "NONE") {
        errors.push(`$.test_cases ${testCase.id} has a failure classification without EXECUTED-FAIL`);
      }
      if (testCase.status === "EXECUTED-PASS" && testCase.severity !== null) {
        errors.push(`$.test_cases ${testCase.id} cannot assign severity to a passing result`);
      }
    }
  }
  if (errors.length) throw new Error(`Invalid normalized testing report:\n- ${errors.join("\n- ")}`);
  return data;
}

const itemList = (items, empty = "None") => items.length
  ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
  : `<p class="muted">${escapeHtml(empty)}</p>`;
const evidenceList = (items) => itemList(items, "No evidence reference recorded");
const badge = (value) => `<span class="badge ${escapeHtml(String(value).toLowerCase().replaceAll("_", "-").replaceAll(" ", "-"))}">${escapeHtml(value)}</span>`;

const STATUS_CHART = [
  ["EXECUTED-PASS", "Executed pass", "pass"],
  ["EXECUTED-FAIL", "Executed fail", "fail"],
  ["INSPECTED", "Inspected", "inspected"],
  ["PROPOSED", "Proposed", "proposed"],
  ["UNAVAILABLE", "Unavailable", "unavailable"],
];

export const REPORT_CHART_CSS = `.status-chart{margin:18px 0 0}.status-chart figcaption{font-weight:700;margin-bottom:8px}.chart-track{display:flex;overflow:hidden;min-height:22px;border:1px solid var(--border);border-radius:999px;background:var(--panel-2)}.chart-segment{display:block;min-width:0}.chart-segment.pass,.chart-key.pass{background:var(--pass)}.chart-segment.fail,.chart-key.fail{background:var(--fail)}.chart-segment.inspected,.chart-key.inspected{background:var(--inspect)}.chart-segment.proposed,.chart-key.proposed{background:var(--propose)}.chart-segment.unavailable,.chart-key.unavailable{background:var(--unavailable)}.chart-empty{padding:1px 12px;color:var(--muted)}.chart-legend{display:flex;flex-wrap:wrap;gap:8px 18px;list-style:none;padding:0;margin:12px 0 0}.chart-legend li{display:flex;align-items:center;gap:6px;font-size:13px}.chart-key{display:inline-block;width:10px;height:10px;border-radius:2px}.chart-legend strong{margin-left:2px}.attention-list{display:grid;gap:10px}.attention-item{display:flex;justify-content:space-between;gap:16px;align-items:center;padding:14px 16px;background:var(--panel);border:1px solid var(--border);border-left:4px solid var(--warn);border-radius:8px}.attention-item.fail{border-left-color:var(--fail)}.attention-item p{margin:2px 0;color:var(--muted)}.attention-item a,.jump-links a{color:var(--link)}.jump-links{display:flex;flex-wrap:wrap;gap:8px 18px;margin:14px 0 0}.jump-links a{font-size:13px}.criteria-track{display:flex;overflow:hidden;height:18px;border-radius:999px;background:var(--panel-2);border:1px solid var(--border);margin-top:12px}.criteria-evidenced{background:var(--pass)}.criteria-gap{background:var(--unavailable)}@media(max-width:650px){.attention-item{align-items:flex-start;flex-direction:column}}@media print{.attention-item,.status-chart,.metric{break-inside:avoid}}`;

export function renderStatusChart(checks) {
  const counts = Object.fromEntries(STATUS_CHART.map(([status]) => [status, checks.filter((item) => item.status === status).length]));
  const total = checks.length;
  const label = STATUS_CHART.map(([status, name]) => `${name}: ${counts[status]}`).join(", ");
  const segments = total ? STATUS_CHART.map(([status, , tone]) => counts[status]
    ? `<span class="chart-segment ${tone}" style="width:${(counts[status] / total * 100).toFixed(3)}%"></span>` : "").join("") : '<span class="chart-empty">No checks recorded</span>';
  const legend = STATUS_CHART.map(([status, name, tone]) => `<li><span class="chart-key ${tone}" aria-hidden="true"></span>${name}<strong>${counts[status]}</strong></li>`).join("");
  return `<figure class="status-chart"><figcaption>Evidence status distribution · ${total} checks</figcaption><div class="chart-track" role="img" aria-label="${label}">${segments}</div><ul class="chart-legend">${legend}</ul></figure>`;
}

function renderCriteriaChart({ total, evidenced, gaps }) {
  if (!total) return '<p class="muted">No acceptance criteria recorded.</p>';
  return `<div class="criteria-track" role="img" aria-label="Acceptance criteria: ${evidenced} evidenced; ${gaps} gaps; ${total} total"><span class="criteria-evidenced" style="width:${(evidenced / total * 100).toFixed(3)}%"></span><span class="criteria-gap" style="width:${(gaps / total * 100).toFixed(3)}%"></span></div>`;
}

function sourceCards(items, kind) {
  if (!items.length) return '<p class="muted">No source recorded.</p>';
  return items.map((item) => `<article class="source-card">
    <div class="card-title">${escapeHtml(item.id)} ${badge(item.status)}</div>
    <dl>${kind === "native"
      ? `<dt>Runner</dt><dd>${escapeHtml(item.runner)}</dd><dt>Command</dt><dd><code>${escapeHtml(item.command)}</code></dd>`
      : `<dt>Capability</dt><dd>${escapeHtml(item.capability)}</dd><dt>Provider</dt><dd>${escapeHtml(item.provider ?? "not resolved")}</dd>`}
      <dt>Summary</dt><dd>${escapeHtml(item.summary)}</dd><dt>Evidence</dt><dd>${evidenceList(item.evidence)}</dd></dl>
  </article>`).join("");
}

export function renderTestingReport(data) {
  const passed = data.test_cases.filter((testCase) => testCase.status === "EXECUTED-PASS").length;
  const failed = data.test_cases.filter((testCase) => testCase.status === "EXECUTED-FAIL").length;
  const gaps = data.test_cases.filter((testCase) => ["INSPECTED", "PROPOSED", "UNAVAILABLE"].includes(testCase.status)).length;
  const overall = failed ? "FAILED" : gaps || data.acceptance_criteria.gaps ? "EVIDENCE GAPS" : passed ? "PASSED" : "NO EXECUTED TESTS";
  const severities = Object.fromEntries(["critical", "high", "medium", "low"].map((severity) => [severity, data.issues.filter((issue) => issue.severity === severity).length]));
  const severeIssues = severities.critical + severities.high;
  const attention = [
    ...(failed ? [`<div class="attention-item fail"><div><strong>${failed} executed failure${failed === 1 ? "" : "s"}</strong><p>Inspect the failing cases and their diagnosis before treating this run as complete.</p></div><a href="#test-cases">View cases</a></div>`] : []),
    ...(severeIssues ? [`<div class="attention-item fail"><div><strong>${severeIssues} high or critical issue${severeIssues === 1 ? "" : "s"}</strong><p>Review severity and bounded impact.</p></div><a href="#issues">View issues</a></div>`] : []),
    ...(gaps || data.acceptance_criteria.gaps ? [`<div class="attention-item"><div><strong>${gaps} unverified case${gaps === 1 ? "" : "s"} · ${data.acceptance_criteria.gaps} acceptance gap${data.acceptance_criteria.gaps === 1 ? "" : "s"}</strong><p>Inspected, proposed, and unavailable checks are not execution passes.</p></div><a href="#coverage">View coverage</a></div>`] : []),
  ].join("") || '<div class="attention-item"><div><strong>No failures or evidence gaps recorded</strong><p>Review scope, sources, and limitations before making a human decision.</p></div><a href="#execution-sources">View sources</a></div>';
  const cases = data.test_cases.map((testCase) => `<article class="test-case ${testCase.status === "EXECUTED-FAIL" ? "failed-case" : ""}">
    <div class="card-title"><span>${escapeHtml(testCase.id)} — ${escapeHtml(testCase.scenario)}</span>${badge(testCase.status)}</div>
    <div class="case-grid"><div><span class="label">Traceability</span>${itemList(testCase.traces_to)}</div><div><span class="label">Evidence</span>${evidenceList(testCase.evidence)}</div></div>
    <dl><dt>Source</dt><dd>${escapeHtml(testCase.source)}</dd><dt>Classification</dt><dd>${escapeHtml(testCase.classification)}</dd><dt>Failure diagnosis</dt><dd>${escapeHtml(testCase.failure_classification)}</dd><dt>Severity</dt><dd>${escapeHtml(testCase.severity ?? "none")}</dd><dt>Duration</dt><dd>${testCase.duration_ms === null ? "not recorded" : `${escapeHtml(testCase.duration_ms)} ms`}</dd><dt>Summary</dt><dd>${escapeHtml(testCase.summary)}</dd></dl>
  </article>`).join("") || '<p class="muted">No test cases recorded.</p>';
  const issues = data.issues.map((issue) => `<article class="issue"><div class="card-title"><span>${escapeHtml(issue.id)} — ${escapeHtml(issue.title)}</span>${issue.severity ? badge(issue.severity) : badge("no product severity")}</div><dl><dt>Diagnosis</dt><dd>${escapeHtml(issue.classification)}</dd><dt>Test cases</dt><dd>${escapeHtml(issue.test_case_ids.join(", ") || "none")}</dd><dt>Summary</dt><dd>${escapeHtml(issue.summary)}</dd><dt>Evidence</dt><dd>${evidenceList(issue.evidence)}</dd></dl></article>`).join("") || '<p class="muted">No diagnosed issues.</p>';
  const repos = data.impacted_repos.map((repo) => `<tr><td><strong>${escapeHtml(repo.display_name)}</strong><br><code>${escapeHtml(repo.id)}</code></td><td>${escapeHtml(repo.impact)}</td></tr>`).join("") || '<tr><td colspan="2" class="muted">No impacted repository recorded.</td></tr>';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lifecycle Testing Report — ${escapeHtml(data.task.id)}</title>
<style>
:root{color-scheme:light dark;--bg:#111318;--panel:#1b1e25;--panel-2:#242832;--text:#f5f5f2;--muted:#a8a9ad;--border:#373b45;--gold:#ffaf00;--pass:#45c486;--fail:#ff6b6b;--warn:#f4c95d;--inspect:#6aa9dc;--propose:#b6a4dc;--unavailable:#f4c95d;--link:#8bd8ff}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:1120px;margin:auto;padding:36px 22px 72px}header{border-left:5px solid var(--gold);padding-left:18px;margin-bottom:26px}h1{font-size:30px;margin:0 0 4px}h2{font-size:19px;margin:34px 0 12px}h3{font-size:15px;margin:0 0 10px;color:var(--gold)}p{margin:6px 0}.eyebrow,.label,dt{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.07em}.metrics,.severity-grid,.source-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.metric,.source-card,.test-case,.issue,.panel{background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:16px}.metric strong{display:block;font-size:25px}.metric.overall{border-color:var(--gold)}.badge{display:inline-block;border:1px solid var(--border);border-radius:999px;padding:2px 8px;font-size:11px;white-space:nowrap}.executed-pass,.passed{border-color:var(--pass);color:var(--pass)}.executed-fail,.failed,.critical,.high{border-color:var(--fail);color:var(--fail)}.unavailable,.proposed,.inspected,.evidence-gaps,.medium{border-color:var(--warn);color:var(--warn)}.card-title{display:flex;justify-content:space-between;gap:12px;font-weight:650;margin-bottom:12px}.test-case,.issue{margin-bottom:10px}.failed-case{border-left:5px solid var(--fail)}dl{display:grid;grid-template-columns:minmax(110px,180px) 1fr;gap:5px 12px;margin:0}dt,dd{margin:0}.case-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:12px}ul{margin:4px 0;padding-left:20px}table{width:100%;border-collapse:collapse;background:var(--panel)}th,td{text-align:left;padding:10px 12px;border:1px solid var(--border);vertical-align:top}th{color:var(--muted)}code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--gold);overflow-wrap:anywhere}.muted{color:var(--muted)}footer{margin-top:36px;color:var(--muted);font-size:12px}@media(max-width:650px){.case-grid,dl{grid-template-columns:1fr}.card-title{align-items:flex-start;flex-direction:column}}
${REPORT_CHART_CSS}
</style></head><body><main>
<header><div class="eyebrow">Poimen · testing evidence</div><h1>Lifecycle Testing Report</h1><p><strong>${escapeHtml(data.task.title)}</strong> · ${escapeHtml(data.task.id)}</p><p class="muted">Generated ${escapeHtml(data.generated_at)}</p></header>
<section id="overall"><h2>Overall</h2><div class="metrics"><div class="metric"><span>Total test cases</span><strong>${data.test_cases.length}</strong></div><div class="metric"><span>Passed</span><strong>${passed}</strong></div><div class="metric"><span>Failed</span><strong>${failed}</strong></div><div class="metric"><span>Evidence gaps</span><strong>${gaps}</strong></div><div class="metric overall"><span>Overall testing state</span><strong>${escapeHtml(overall)}</strong></div></div>${renderStatusChart(data.test_cases)}<p class="muted">Counts describe recorded evidence, not release approval.</p><nav class="jump-links" aria-label="Report sections"><a href="#review-first">Review first</a><a href="#coverage">Acceptance coverage</a><a href="#issues">Issues</a><a href="#test-cases">Test cases</a><a href="#execution-sources">Execution sources</a></nav></section>
<section id="review-first"><h2>Review first</h2><div class="attention-list">${attention}</div></section>
<section><h2>Blast radius</h2><div class="panel"><h3>${escapeHtml(data.blast_radius.classification)}</h3>${itemList(data.blast_radius.reasons, "No reasons recorded")}</div></section>
<section><h2>Impacted repositories</h2><table><thead><tr><th>Repository</th><th>Impact</th></tr></thead><tbody>${repos}</tbody></table></section>
<section id="coverage"><h2>Acceptance-criteria coverage</h2><div class="metrics"><div class="metric"><span>Total</span><strong>${data.acceptance_criteria.total}</strong></div><div class="metric"><span>Evidenced</span><strong>${data.acceptance_criteria.evidenced}</strong></div><div class="metric"><span>Gaps</span><strong>${data.acceptance_criteria.gaps}</strong></div></div>${renderCriteriaChart(data.acceptance_criteria)}</section>
<section id="issues"><h2>Issues</h2><div class="severity-grid">${["critical","high","medium","low"].map((severity) => `<div class="metric"><span>${severity}</span><strong>${severities[severity]}</strong></div>`).join("")}</div><div style="margin-top:10px">${issues}</div></section>
<section id="test-cases"><h2>Test cases</h2>${cases}</section>
<section id="execution-sources"><h2>Execution sources</h2><div class="source-grid"><div><h3>Native project runners</h3>${sourceCards(data.execution_sources.native_runners,"native")}</div><div><h3>Browser / external integrations</h3>${sourceCards(data.execution_sources.integrations,"integration")}</div></div></section>
<section><h2>Limitations</h2><div class="panel">${itemList(data.limitations)}</div></section>
<section><h2>Human-only validation</h2><div class="panel">${itemList(data.human_only_validation)}</div></section>
<footer>Self-contained local Poimen report. Raw logs, credentials, cookies, tokens, and authentication state are intentionally not embedded.</footer>
</main></body></html>\n`;
}

export function renderTestingReportFile(inputPath, outputPath, schemaPath = DEFAULT_SCHEMA) {
  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
  const data = validateTestingResults(JSON.parse(fs.readFileSync(inputPath, "utf8")), schema);
  const html = renderTestingReport(data);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, html, "utf8");
  return outputPath;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath || !outputPath) {
    process.stderr.write("Usage: node render-testing-report.mjs <testing-results.json> <testing-report.html>\n");
    process.exitCode = 2;
  } else {
    try {
      renderTestingReportFile(path.resolve(inputPath), path.resolve(outputPath));
      process.stdout.write(`${path.resolve(outputPath)}\n`);
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    }
  }
}
