import * as fs from "node:fs";
import * as path from "node:path";
import { readBoundedText } from "../utils/filesystem.js";

const VERDICTS = ["BLOCKED", "UNAVAILABLE", "WARN", "PASS"];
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

function section(report: string, heading: string): string | undefined {
  return report.split(new RegExp(`^## ${heading}\\b.*$`, "m"))[1]?.split(/^## /m)[0];
}

/**
 * The AI reviewer's own verdict. The manifest phase result can read "passed" while this says WARN.
 * Reads the Verdict section; a report that put its STATUS elsewhere yields its most severe one.
 */
export function reviewVerdict(report: string | undefined): string | undefined {
  const statuses = (text: string) => [...text.matchAll(/^[ \t]*STATUS:[ \t]*(PASS|WARN|BLOCKED|UNAVAILABLE)[ \t\r]*$/gm)].map((match) => match[1]!);
  const found = statuses(report ? section(report, "Verdict") ?? "" : "");
  const candidates = found.length ? found : statuses(report ?? "");
  return VERDICTS.find((verdict) => candidates.includes(verdict));
}

/** Severity counts of unresolved rows in the Findings table, e.g. "1 Medium, 5 Low". */
export function openFindingSeverities(report: string | undefined): string {
  const counts = new Map<string, number>();
  for (const line of (report ? section(report, "Findings") ?? "" : "").split(/\r?\n/)) {
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    const severity = SEVERITIES.find((item) => item.toLowerCase() === cells[1]?.toLowerCase());
    if (!severity || /^(fixed|accepted|resolved|closed)/i.test(cells.at(-1) ?? "")) continue;
    counts.set(severity, (counts.get(severity) ?? 0) + 1);
  }
  return SEVERITIES.filter((item) => counts.has(item)).map((item) => `${counts.get(item)} ${item}`).join(", ");
}
