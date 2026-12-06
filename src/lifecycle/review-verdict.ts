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

const WORD = /^[*_`\s]*(PASS|WARN|BLOCKED|UNAVAILABLE)[*_`\s.]*$/i;
const STATUS_LINE = /^[ \t]*[*_]*STATUS:?[*_]*:?[ \t]*[*_]*(PASS|WARN|BLOCKED|UNAVAILABLE)[*_]*[ \t\r]*$/gm;

/**
 * Every verdict-bearing section (`## Verdict ...`, `## STATUS`) in source order. `word` is undefined when the section
 * holds nothing readable, so a malformed newest round is visible instead of silently falling back to an older one.
 */
function verdictSections(report: string): Array<{ at: number; word: string | undefined }> {
  const heads = [...report.matchAll(/^##[ \t]+(.*?)[ \t\r]*$/gm)];
  const found: Array<{ at: number; word: string | undefined }> = [];
  heads.forEach((head, index) => {
    const title = head[1]!;
    if (!/^(?:verdict\b.*|status)$/i.test(title)) return;
    const body = report.slice(head.index! + head[0].length, heads[index + 1]?.index ?? report.length);
    const lines = [...body.matchAll(STATUS_LINE)].map((match) => match[1]!.toUpperCase());
    const first = body.split(/\r?\n/).find((line) => line.trim());
    const word = lines.at(-1) ?? (first ? WORD.exec(first)?.[1]?.toUpperCase() : undefined);
    found.push({ at: head.index!, word });
  });
  return found;
}

/**
 * The AI reviewer's own verdict. The manifest phase result can read "passed" while this says WARN.
 * The newest verdict section in the report wins, whatever its layout; a newest section that cannot be read yields
 * undefined unless a STATUS line follows it (never an older round's verdict). Without any verdict section, the last
 * STATUS line is used.
 */
export function reviewVerdict(report: string | undefined): string | undefined {
  if (!report) return undefined;
  const sections = verdictSections(report);
  const newest = sections.at(-1);
  if (newest?.word) return newest.word;
  // An unfilled newest section falls back only to STATUS lines written after it, never to an older round.
  return [...report.matchAll(STATUS_LINE)].filter((match) => match.index! > (newest?.at ?? -1)).at(-1)?.[1]?.toUpperCase();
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
