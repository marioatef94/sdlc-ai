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
// Four or more spaces (or a tab) is quoted code in Markdown, so such a line is never a verdict.
const STATUS_LINE = /^ {0,3}[*_]*STATUS:?[*_]*:?[ \t]*[*_]*(PASS|WARN|BLOCKED|UNAVAILABLE)[*_]*[ \t\r]*$/gm;
const BLOCKING = new Set(["BLOCKED", "UNAVAILABLE"]);

/**
 * The report without quoted material: fenced blocks and HTML comments are removed. The one exception is a fence that
 * is the first thing under a Verdict heading, which is where the review template puts the verdict. Returns undefined
 * for an unclosed fence or comment, because it could hide a newer verdict.
 */
function unquoted(report: string): string | undefined {
  const kept: string[] = [];
  let fence: { marker: string; verdict: boolean } | undefined;
  let comment = false;
  let underVerdict = false;
  for (let line of report.split(/\r?\n/)) {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close[0] === fence.marker[0] && close.length >= fence.marker.length) fence = undefined;
      else if (fence.verdict && !/^ {0,3}#/.test(line)) kept.push(line);
      continue;
    }
    if (comment) {
      const end = line.indexOf("-->");
      if (end < 0) continue;
      line = line.slice(end + 3);
      comment = false;
    }
    line = line.replace(/<!--.*?-->/g, "");
    const open = line.indexOf("<!--");
    if (open >= 0 && !line.slice(0, open).trim()) { comment = true; continue; }
    const marker = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1];
    if (marker) { fence = { marker, verdict: underVerdict }; underVerdict = false; continue; }
    if (line.trim()) underVerdict = /^#{2,6}[ \t]+verdict\b/i.test(line);
    kept.push(line);
  }
  return fence || comment ? undefined : kept.join("\n");
}

const statusWords = (text: string): string[] => [...text.matchAll(STATUS_LINE)].map((match) => match[1]!.toUpperCase());
const firstWord = (body: string): string | undefined => WORD.exec(body.split("\n").find((line) => line.trim()) ?? "")?.[1]?.toUpperCase();

/**
 * The AI reviewer's own verdict. The manifest phase result can read "passed" while this says WARN.
 * A rerun appends `## Verdict (round N)`; the newest `## Verdict` or `## STATUS` section decides, and an unreadable one
 * never falls back to an older round. Anything blocking written in or after that section wins, whatever its layout.
 * Without any verdict section, the last STATUS line is used. Quoted and fenced text is ignored.
 */
export function reviewVerdict(report: string | undefined): string | undefined {
  const text = report ? unquoted(report) : undefined;
  if (!text) return undefined;
  const newest = [...text.matchAll(/^##[ \t]+(?:verdict\b.*|status[ \t]*)$/gim)].at(-1);
  if (!newest) return statusWords(text).at(-1);
  const tail = text.slice(newest.index);
  const body = tail.slice(newest[0].length).split(/^## /m)[0]!;
  const nested = [...tail.matchAll(/^#{3,6}[ \t]+verdict\b.*$/gim)].map((head) => firstWord(tail.slice(head.index + head[0].length)));
  const blocking = [firstWord(body), ...statusWords(tail), ...nested].filter((word) => word && BLOCKING.has(word)).at(-1);
  // Within the newest section the reviewer's own line comes first; a filled line after an unfilled section also counts.
  return blocking ?? statusWords(body)[0] ?? firstWord(body) ?? statusWords(tail).at(-1);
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
