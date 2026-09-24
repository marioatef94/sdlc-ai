#!/usr/bin/env node
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { escapeHtml, validateAgainstSchema, REPORT_CHART_CSS, renderStatusChart } from "./render-testing-report.mjs";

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
    if (check.status !== "EXECUTED-FAIL" && (check.failure_classification || check.severity)) throw new Error(`Only failed checks may have failure classification or severity: ${check.id}`);
  }
  return data;
}

function list(items) { return items.length ? `<ul>${items.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>` : "<p>None recorded.</p>"; }
function evidenceList(items) {
  return items.length ? `<ul>${items.map((x) => {
    const safe = /^[a-zA-Z0-9_./-]+$/.test(x) && !x.split("/").includes("..") && !x.startsWith("/");
    return `<li>${safe ? `<a href="${escapeHtml(x)}">${escapeHtml(x)}</a>` : escapeHtml(x)}</li>`;
  }).join("")}</ul>` : "<p>None recorded.</p>";
}
export function renderStandaloneTestingReport(input) {
  const d = validateStandaloneTestingResults(input);
  const count = (s) => d.checks.filter((c) => c.status === s).length;
  const failed = count("EXECUTED-FAIL");
  const gaps = count("INSPECTED") + count("PROPOSED") + count("UNAVAILABLE");
  const headline = failed ? "Failures need review" : gaps ? "Evidence gaps need review" : count("EXECUTED-PASS") ? "No failures recorded" : "No executed checks recorded";
  const areas = [...new Set(d.checks.map((c) => c.area))];
  const coverage = areas.map((area) => {
    const checks = d.checks.filter((c) => c.area === area);
    return `<tr><th scope="row">${escapeHtml(area)}</th><td>${checks.filter((c) => c.status === "EXECUTED-PASS").length}</td><td>${checks.filter((c) => c.status === "EXECUTED-FAIL").length}</td><td>${checks.filter((c) => ["INSPECTED", "PROPOSED", "UNAVAILABLE"].includes(c.status)).length}</td></tr>`;
  }).join("") || '<tr><td colspan="4">No areas recorded.</td></tr>';
  const attention = [
    ...d.checks.filter((c) => c.status === "EXECUTED-FAIL").map((c) => `<div class="attention-item fail"><div><strong>${escapeHtml(c.area)} · ${escapeHtml(c.id)}</strong><p>${escapeHtml(c.summary)}${c.severity ? ` · Severity: ${escapeHtml(c.severity)}` : ""}</p></div><a href="#check-${escapeHtml(c.id)}">View failure</a></div>`),
    ...d.checks.filter((c) => c.status === "UNAVAILABLE").map((c) => `<div class="attention-item"><div><strong>${escapeHtml(c.area)} · unavailable</strong><p>${escapeHtml(c.summary)}</p></div><a href="#check-${escapeHtml(c.id)}">View gap</a></div>`),
    ...(count("INSPECTED") || count("PROPOSED") ? [`<div class="attention-item"><div><strong>${count("INSPECTED") + count("PROPOSED")} inspected or proposed check${count("INSPECTED") + count("PROPOSED") === 1 ? "" : "s"}</strong><p>These checks are not execution passes.</p></div><a href="#checks">View checks</a></div>`] : []),
  ].join("") || '<div class="attention-item"><div><strong>No failure or evidence gap recorded</strong><p>Review scope, sources, and limitations before making a human decision.</p></div><a href="#scope">View scope</a></div>';
  const cards = d.checks.map((c) => `<article id="check-${escapeHtml(c.id)}" class="check ${c.status === "EXECUTED-FAIL" ? "failed" : ""}"><div class="check-title"><h3>${escapeHtml(c.id)} · ${escapeHtml(c.area)}</h3><strong class="status">${escapeHtml(c.status)}</strong></div><p>${escapeHtml(c.summary)}</p><dl><dt>Technique</dt><dd>${escapeHtml(c.technique)}</dd>${c.failure_classification ? `<dt>Failure classification</dt><dd>${escapeHtml(c.failure_classification)}</dd>` : ""}${c.severity ? `<dt>Severity</dt><dd>${escapeHtml(c.severity)}</dd>` : ""}${c.command ? `<dt>Command</dt><dd><code>${escapeHtml(c.command)}</code></dd>` : ""}<dt>Evidence references</dt><dd>${evidenceList(c.evidence)}</dd></dl></article>`).join("") || '<p class="muted">No checks recorded.</p>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Standalone Testing Report</title><style>
:root{--bg:#111318;--panel:#1b1e25;--panel-2:#242832;--text:#f5f5f2;--muted:#b5b8bf;--border:#414653;--gold:#ffaf00;--pass:#45c486;--fail:#ff7777;--inspect:#6aa9dc;--propose:#b6a4dc;--unavailable:#f4c95d;--warn:#f4c95d;--link:#8bd8ff;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text);background:var(--bg)}*{box-sizing:border-box}body{max-width:1120px;margin:auto;padding:32px 22px 72px;line-height:1.55}header{border-left:5px solid var(--gold);padding-left:18px}h1{font-size:30px;margin:0 0 4px}h2{font-size:20px;margin:0 0 12px}h3{font-size:16px;margin:0}p{margin:6px 0}a{color:var(--link)}section{margin:26px 0}section.panel,.notice,.check{background:var(--panel);border:1px solid var(--border);border-radius:9px;padding:18px}.notice{border-color:var(--gold);color:#ffdc8c}.eyebrow,dt{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}.muted{color:var(--muted)}.hero{border-left:5px solid var(--fail)}.hero.gaps{border-left-color:var(--warn)}.hero.clear{border-left-color:var(--pass)}.hero strong{font-size:22px}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;margin:18px 0}.metric{background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:14px}.metric strong{display:block;font-size:26px}.metric.fail strong{color:var(--fail)}.metric.gap strong{color:var(--warn)}.check{margin:12px 0}.check.failed{border-left:5px solid var(--fail)}.check-title{display:flex;justify-content:space-between;gap:14px;align-items:baseline}.status{border:1px solid var(--border);border-radius:999px;padding:2px 8px;font-size:12px;white-space:nowrap}.failed .status{border-color:var(--fail);color:var(--fail)}dl{display:grid;grid-template-columns:170px 1fr;gap:5px 14px;margin:14px 0 0}dt,dd{margin:0}dd ul{margin:0;padding-left:20px}code{color:var(--gold);overflow-wrap:anywhere}table{width:100%;border-collapse:collapse}th,td{border:1px solid var(--border);padding:9px 12px;text-align:left}th{color:var(--muted)}.table-wrap{overflow-x:auto}.section-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px}.section-grid h3{color:var(--gold)}${REPORT_CHART_CSS}@media(max-width:650px){body{padding:20px 14px}.check-title,dl{display:block}.check-title .status{display:inline-block;margin-top:8px}dt{margin-top:9px}}
</style></head><body><main><header><div class="eyebrow">Poimen · standalone evidence</div><h1>Standalone Testing Report</h1><p>${escapeHtml(d.run_id)} · ${escapeHtml(d.type)} · ${escapeHtml(d.environment)}</p>${d.generated_at ? `<p class="muted">Generated ${escapeHtml(d.generated_at)}</p>` : ""}</header>
${d.documentation_notice ? `<section class="notice"><strong>${escapeHtml(d.documentation_notice)}</strong></section>` : ""}
<section class="panel hero ${failed ? "" : gaps ? "gaps" : "clear"}" id="snapshot"><div class="eyebrow">Run snapshot</div><strong>${headline}</strong><p>Recorded evidence only. This is not a release approval.</p><div class="metrics"><div class="metric"><span>Executed pass</span><strong>${count("EXECUTED-PASS")}</strong></div><div class="metric fail"><span>Executed fail</span><strong>${failed}</strong></div><div class="metric gap"><span>Inspected</span><strong>${count("INSPECTED")}</strong></div><div class="metric gap"><span>Proposed</span><strong>${count("PROPOSED")}</strong></div><div class="metric gap"><span>Unavailable</span><strong>${count("UNAVAILABLE")}</strong></div></div>${renderStatusChart(d.checks)}<nav class="jump-links" aria-label="Report sections"><a href="#review-first">Review first</a><a href="#scope">Scope</a><a href="#coverage">Coverage</a><a href="#checks">Checks</a><a href="#limitations">Limitations</a></nav></section>
<section id="review-first"><h2>Review first</h2><div class="attention-list">${attention}</div></section>
<section class="panel" id="scope"><h2>Scope and summary</h2>${d.objective ? `<p>Objective: ${escapeHtml(d.objective)}</p>` : ""}<p>Requested: ${escapeHtml(d.requested_scope)}</p><p>Resolved: ${escapeHtml(d.resolved_scope)}</p><p>Repositories: ${escapeHtml(d.repositories.join(", "))}</p><p>${escapeHtml(d.summary)}</p>${d.duration_ms !== undefined ? `<p>Duration: ${d.duration_ms} ms</p>` : ""}</section>
<section class="panel" id="coverage"><h2>Coverage by area</h2><div class="table-wrap"><table><thead><tr><th>Area</th><th>Executed pass</th><th>Executed fail</th><th>Evidence gap</th></tr></thead><tbody>${coverage}</tbody></table></div></section>
<section class="panel"><div class="section-grid"><div><h3>Selected techniques</h3>${list(d.selected_techniques ?? [])}</div><div><h3>Execution sources</h3>${list(d.execution_sources ?? [])}</div></div></section>
<section id="checks"><h2>Checks</h2>${cards}</section>
<section class="panel" id="limitations"><div class="section-grid"><div><h3>Exclusions</h3>${list(d.exclusions)}<h3>Limitations</h3>${list(d.limitations)}</div><div><h3>Human-only checks</h3>${list(d.human_only_validation)}<h3>Follow-up findings</h3>${list(d.follow_up_findings ?? [])}</div></div></section>
<footer class="muted">Self-contained local Poimen report. Evidence references point to separate artifacts; raw logs and credentials are not embedded.</footer></main></body></html>`;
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
