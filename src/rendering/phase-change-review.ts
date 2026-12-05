import type { PhaseChangeReview, PhaseFileChange, PhaseChangeResponsibility } from "../lifecycle/phase-change-review.js";
import { aggregateTaskChanges } from "../lifecycle/phase-change-review.js";

const GROUPS: Array<[PhaseChangeResponsibility, string]> = [
  ["repository", "Repository changes"],
  ["lifecycle-artifact", "Lifecycle artifacts"],
  ["project-knowledge", "Project knowledge"],
  ["local-runtime", "Local runtime / evidence"],
];

function displayPath(change: PhaseFileChange, multiRepo: boolean): string {
  const current = singleLine(multiRepo ? `${change.repo_id}:${change.path}` : change.path);
  if (change.change !== "RENAMED") return current;
  const previous = multiRepo ? `${change.repo_id}:${change.previous_path}` : change.previous_path;
  return `${singleLine(previous ?? "")} -> ${current}`;
}

function singleLine(value: string): string {
  return value.replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

function summary(changes: readonly PhaseFileChange[]): string {
  const counts = new Map<string, number>();
  for (const change of changes) counts.set(change.change, (counts.get(change.change) ?? 0) + 1);
  const labels = [["ADDED", "added"], ["MODIFIED", "modified"], ["DELETED", "deleted"], ["RENAMED", "renamed"]] as const;
  return labels.filter(([key]) => counts.has(key)).map(([key, label]) => `${counts.get(key)} ${label}`).join(" · ");
}

export function renderPhaseChangeReview(review: PhaseChangeReview): string {
  const lines = ["## Human Review — File Changes", "", `Phase: ${review.phase}`];
  if (!review.changes.length) return [...lines, "No files were changed by this phase."].join("\n");
  const repoCount = new Set(review.changes.map((change) => change.repo_id)).size;
  lines.push(`Changed: ${review.changes.length} ${review.changes.length === 1 ? "file" : "files"} — ${summary(review.changes)}`, "");
  for (const [responsibility, heading] of GROUPS) {
    const grouped = review.changes.filter((change) => change.responsibility === responsibility);
    if (!grouped.length) continue;
    lines.push(heading, "", "| Change | File | Why it changed | Review focus |", "|---|---|---|---|");
    for (const change of grouped) lines.push(`| ${change.change} | ${displayPath(change, repoCount > 1)} | ${change.why} | ${change.review_focus} |`);
    lines.push("");
  }
  const expected = review.changes.filter((change) => change.authorization === "expected").length;
  const unexpected = review.changes.length - expected;
  lines.push("Review status:", `- Expected / authorized changes: ${expected}`, `- Unexpected / out-of-scope changes: ${unexpected}`, `- Pre-existing working-tree changes excluded: ${review.excluded_preexisting_changes}`);
  for (const change of review.changes.filter((item) => item.authorization === "unexpected")) {
    lines.push("", "! Unexpected change", "", `${change.change} ${displayPath(change, repoCount > 1)}`, "", "This path is not covered by the current phase's authorized write set / approved scope.");
  }
  return lines.join("\n");
}

export function renderTaskChangeReview(reviews: readonly PhaseChangeReview[]): string {
  const lines = ["## Human Review — Task Changes", ""];
  const counts = new Map<string, number>();
  for (const review of reviews) counts.set(review.phase, (counts.get(review.phase) ?? 0) + review.changes.length);
  for (const [phase, count] of counts) lines.push(`${phase.padEnd(22)} ${count} ${count === 1 ? "file" : "files"}`);
  const aggregate = aggregateTaskChanges(reviews);
  if (!aggregate.length) return [...lines, "", "No repository or task files differ from their first phase baseline."].join("\n");
  lines.push("", `Current task change set: ${aggregate.length} ${aggregate.length === 1 ? "file" : "files"}`, "");
  const repoCount = new Set(aggregate.map((change) => change.repo_id)).size;
  for (const [responsibility, heading] of GROUPS) {
    const grouped = aggregate.filter((change) => change.responsibility === responsibility);
    if (!grouped.length) continue;
    lines.push(heading);
    for (const change of grouped) lines.push(`  ${change.change.padEnd(8)} ${displayPath(change, repoCount > 1)}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}
