import * as fs from "node:fs";
import * as path from "node:path";
import { readBoundedText } from "../utils/filesystem.js";

const REVIEW_LIMIT = 1024 * 1024;
const SEVERITIES = ["Critical", "High", "Medium", "Low", "Info"];

export interface ReviewReport {
  /** Repository-relative path, for messages. */
  path: string;
  text?: string;
  /** review.md exists but was too large or not a regular file. */
  unreadable: boolean;
}

/** Reads a task's review.md with the same limits as other agent-written files (SEC-11). */
export function readReviewReport(root: string, tasksDir: string, taskId: string): ReviewReport {
  const relative = `${tasksDir}/${taskId}/review.md`;
  const file = path.join(root, relative);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })) return { path: relative, unreadable: false };
  try { return { path: relative, text: readBoundedText(file, REVIEW_LIMIT, "review.md", { noFollow: true }), unreadable: false }; }
  catch { return { path: relative, unreadable: true }; }
}

/** The last section with this heading: a rerun appends a new round below the old one. */
function section(report: string, heading: string): string | undefined {
  const parts = report.split(new RegExp(`^## ${heading}\\b.*$`, "m"));
  return parts.length > 1 ? parts.at(-1)!.split(/^## /m)[0] : undefined;
}

/** STATUS lines in order, tolerating Markdown emphasis such as **STATUS:** **PASS**. */
function statuses(text: string): string[] {
  return [...text.matchAll(/^[ \t]*[*_]*STATUS:?[*_]*:?[ \t]*[*_]*(PASS|WARN|BLOCKED|UNAVAILABLE)[*_]*[ \t\r]*$/gm)].map((match) => match[1]!);
}

const WORD = /^[*_`\s]*(PASS|WARN|BLOCKED|UNAVAILABLE)[*_`\s.]*$/i;

/** Verdicts from `## STATUS` / `## Status` / `## Verdict` headings: the first non-empty line below each. */
function headingStatuses(report: string): Array<{ at: number; word: string }> {
  const found: Array<{ at: number; word: string }> = [];
  for (const match of report.matchAll(/^##[ \t]+(?:STATUS|VERDICT)[ \t]*$\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/gim)) {
    const first = match[1]!.split(/\r?\n/).find((line) => line.trim());
    const word = first && WORD.exec(first)?.[1];
    if (word) found.push({ at: match.index!, word: word.toUpperCase() });
  }
  return found;
}

/**
 * The AI reviewer's own verdict. The manifest phase result can read "passed" while this says WARN.
 * Reads the last Verdict section; otherwise the last STATUS line in the report (the latest round).
 */
export function reviewVerdict(report: string | undefined): string | undefined {
  if (!report) return undefined;
  const found = statuses(section(report, "Verdict") ?? "");
  if (found.length) return found.at(-1);
  // Latest wins across `STATUS:` lines and `## STATUS` headings.
  const lines = [...report.matchAll(/^[ \t]*[*_]*STATUS:?[*_]*:?[ \t]*[*_]*(PASS|WARN|BLOCKED|UNAVAILABLE)[*_]*[ \t\r]*$/gm)].map((m) => ({ at: m.index!, word: m[1]! }));
  return [...lines, ...headingStatuses(report)].sort((a, b) => a.at - b.at).at(-1)?.word;
}

/** Severity counts of unresolved rows in the Findings table, e.g. "1 Medium, 5 Low". */
export function openFindingSeverities(report: string | undefined): string {
  const counts = new Map<string, number>();
  for (const line of (report ? section(report, "Findings") ?? "" : "").split(/\r?\n/)) {
    const cells = line.split("|").slice(1, -1).map((cell) => cell.replace(/[*_`]/g, "").trim());
    const severity = SEVERITIES.find((item) => item.toLowerCase() === cells[1]?.toLowerCase());
    if (!severity || /^(fixed|accepted|resolved|closed)/i.test(cells.at(-1) ?? "")) continue;
    counts.set(severity, (counts.get(severity) ?? 0) + 1);
  }
  return SEVERITIES.filter((item) => counts.has(item)).map((item) => `${counts.get(item)} ${item}`).join(", ");
}
