#!/usr/bin/env node
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { escapeHtml, validateAgainstSchema } from "./render-testing-report.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(here, "../schemas/standalone-testing-report.schema.json");
const statuses = new Set(["EXECUTED-PASS", "EXECUTED-FAIL", "INSPECTED", "PROPOSED", "UNAVAILABLE"]);
const types = new Set(["smoke", "sanity", "regression", "feature", "full", "custom"]);

export function validateStandaloneTestingResults(data) {
  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
  validateAgainstSchema(data, schema);
  if (!types.has(data.type)) throw new Error("Invalid standalone report type");
  if (data.type === "custom" && (typeof data.objective !== "string" || !data.objective.trim())) throw new Error("custom requires objective");
  const ids = new Set();
  for (const check of data.checks) {
    if (!statuses.has(check.status)) throw new Error(`Invalid check status ${check.status}`);
    if (ids.has(check.id)) throw new Error(`Duplicate check ${check.id}`);
    ids.add(check.id);
    if (check.status.startsWith("EXECUTED-") && (!check.command || !check.evidence?.length)) throw new Error(`Executed check ${check.id} needs command and evidence`);
    if (check.status === "UNAVAILABLE" && !check.summary.trim()) throw new Error(`Unavailable check ${check.id} needs a reason`);
  }
  return data;
}

function list(items) { return items.length ? `<ul>${items.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>` : "<p>None recorded.</p>"; }
export function renderStandaloneTestingReport(input) {
  const d = validateStandaloneTestingResults(input);
  const count = (s) => d.checks.filter((c) => c.status === s).length;
  const areas = [...new Set(d.checks.map((c) => c.area))];
  const coverage = areas.map((area) => `<tr><td>${escapeHtml(area)}</td><td>${d.checks.filter((c) => c.area === area && c.status === "EXECUTED-PASS").length}</td><td>${d.checks.filter((c) => c.area === area && c.status === "EXECUTED-FAIL").length}</td><td>${d.checks.filter((c) => c.area === area && c.status === "UNAVAILABLE").length}</td></tr>`).join("") || '<tr><td colspan="4">No areas recorded.</td></tr>';
  const cards = d.checks.map((c) => `<article><h3>${escapeHtml(c.id)} · ${escapeHtml(c.area)}</h3><p><strong>${escapeHtml(c.status)}</strong> · ${escapeHtml(c.technique)}</p><p>${escapeHtml(c.summary)}</p>${c.command ? `<p>Command: <code>${escapeHtml(c.command)}</code></p>` : ""}<h4>Evidence</h4>${list(c.evidence)}</article>`).join("") || "<p>No checks recorded.</p>";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Standalone Testing Report</title><style>:root{font-family:system-ui,sans-serif;color:#f1f1f1;background:#161923}body{max-width:1100px;margin:auto;padding:2rem}section,article{background:#222838;border:1px solid #465065;border-radius:10px;padding:1rem;margin:1rem 0}h1{color:#ffaf00}code{overflow-wrap:anywhere}li{margin:.3rem 0}table{width:100%;border-collapse:collapse}td,th{border:1px solid #465065;padding:.5rem;text-align:left}</style></head><body><header><h1>Standalone Testing Report</h1><p>${escapeHtml(d.run_id)} · ${escapeHtml(d.type)} · ${escapeHtml(d.environment)}</p>${d.generated_at ? `<p>Generated ${escapeHtml(d.generated_at)}</p>` : ""}</header><section><h2>Scope and summary</h2>${d.objective ? `<p>Objective: ${escapeHtml(d.objective)}</p>` : ""}<p>Requested: ${escapeHtml(d.requested_scope)}</p><p>Resolved: ${escapeHtml(d.resolved_scope)}</p><p>Repositories: ${escapeHtml(d.repositories.join(", "))}</p><p>${escapeHtml(d.summary)}</p>${d.duration_ms !== undefined ? `<p>Duration: ${d.duration_ms} ms</p>` : ""}</section><section><h2>Results</h2><p>Passed: ${count("EXECUTED-PASS")} · Failed: ${count("EXECUTED-FAIL")} · Inspected: ${count("INSPECTED")} · Proposed: ${count("PROPOSED")} · Unavailable: ${count("UNAVAILABLE")}</p><h3>Coverage by area</h3><table><thead><tr><th>Area</th><th>Passed</th><th>Failed</th><th>Unavailable</th></tr></thead><tbody>${coverage}</tbody></table>${cards}</section><section><h2>Exclusions</h2>${list(d.exclusions)}<h2>Limitations</h2>${list(d.limitations)}<h2>Human-only checks</h2>${list(d.human_only_validation)}<h2>Follow-up findings</h2>${list(d.follow_up_findings ?? [])}</section></body></html>`;
}
export function renderStandaloneTestingReportFile(inputPath, outputPath) {
  const html = renderStandaloneTestingReport(JSON.parse(fs.readFileSync(inputPath, "utf8")));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, html, "utf8");
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4) { console.error("Usage: node render-standalone-testing-report.mjs <input.json> <output.html>"); process.exitCode = 2; }
  else renderStandaloneTestingReportFile(process.argv[2], process.argv[3]);
}
