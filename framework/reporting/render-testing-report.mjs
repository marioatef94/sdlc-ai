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
:root{color-scheme:light dark;--bg:#111318;--panel:#1b1e25;--panel-2:#242832;--text:#f5f5f2;--muted:#a8a9ad;--border:#373b45;--gold:#ffaf00;--pass:#45c486;--fail:#ff6b6b;--warn:#f4c95d}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:1120px;margin:auto;padding:36px 22px 72px}header{border-left:5px solid var(--gold);padding-left:18px;margin-bottom:26px}h1{font-size:30px;margin:0 0 4px;text-transform:lowercase}h2{font-size:19px;margin:34px 0 12px}h3{font-size:15px;margin:0 0 10px;color:var(--gold)}p{margin:6px 0}.eyebrow,.label,dt{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.07em}.metrics,.severity-grid,.source-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.metric,.source-card,.test-case,.issue,.panel{background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:16px}.metric strong{display:block;font-size:25px}.metric.overall{border-color:var(--gold)}.badge{display:inline-block;border:1px solid var(--border);border-radius:999px;padding:2px 8px;font-size:11px;white-space:nowrap}.executed-pass,.passed{border-color:var(--pass);color:var(--pass)}.executed-fail,.failed,.critical,.high{border-color:var(--fail);color:var(--fail)}.unavailable,.proposed,.inspected,.evidence-gaps,.medium{border-color:var(--warn);color:var(--warn)}.card-title{display:flex;justify-content:space-between;gap:12px;font-weight:650;margin-bottom:12px}.test-case,.issue{margin-bottom:10px}.failed-case{border-left:5px solid var(--fail)}dl{display:grid;grid-template-columns:minmax(110px,180px) 1fr;gap:5px 12px;margin:0}dt,dd{margin:0}.case-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:12px}ul{margin:4px 0;padding-left:20px}table{width:100%;border-collapse:collapse;background:var(--panel)}th,td{text-align:left;padding:10px 12px;border:1px solid var(--border);vertical-align:top}th{color:var(--muted)}code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--gold);overflow-wrap:anywhere}.muted{color:var(--muted)}footer{margin-top:36px;color:var(--muted);font-size:12px}@media(max-width:650px){.case-grid,dl{grid-template-columns:1fr}.card-title{align-items:flex-start;flex-direction:column}}
</style></head><body><main>
<header><div class="eyebrow">Poimen · testing evidence</div><h1>Lifecycle Testing Report</h1><p><strong>${escapeHtml(data.task.title)}</strong> · ${escapeHtml(data.task.id)}</p><p class="muted">Generated ${escapeHtml(data.generated_at)}</p></header>
<section><h2>Overall</h2><div class="metrics"><div class="metric"><span>Total test cases</span><strong>${data.test_cases.length}</strong></div><div class="metric"><span>Passed</span><strong>${passed}</strong></div><div class="metric"><span>Failed</span><strong>${failed}</strong></div><div class="metric"><span>Evidence gaps</span><strong>${gaps}</strong></div><div class="metric overall"><span>Overall testing state</span><strong>${escapeHtml(overall)}</strong></div></div></section>
<section><h2>Blast radius</h2><div class="panel"><h3>${escapeHtml(data.blast_radius.classification)}</h3>${itemList(data.blast_radius.reasons, "No reasons recorded")}</div></section>
<section><h2>Impacted repositories</h2><table><thead><tr><th>Repository</th><th>Impact</th></tr></thead><tbody>${repos}</tbody></table></section>
<section><h2>Acceptance-criteria coverage</h2><div class="metrics"><div class="metric"><span>Total</span><strong>${data.acceptance_criteria.total}</strong></div><div class="metric"><span>Evidenced</span><strong>${data.acceptance_criteria.evidenced}</strong></div><div class="metric"><span>Gaps</span><strong>${data.acceptance_criteria.gaps}</strong></div></div></section>
<section><h2>Issues</h2><div class="severity-grid">${["critical","high","medium","low"].map((severity) => `<div class="metric"><span>${severity}</span><strong>${severities[severity]}</strong></div>`).join("")}</div><div style="margin-top:10px">${issues}</div></section>
<section><h2>Test cases</h2>${cases}</section>
<section><h2>Execution sources</h2><div class="source-grid"><div><h3>Native project runners</h3>${sourceCards(data.execution_sources.native_runners,"native")}</div><div><h3>Browser / external integrations</h3>${sourceCards(data.execution_sources.integrations,"integration")}</div></div></section>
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
