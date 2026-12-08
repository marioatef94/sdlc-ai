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

const WORDS = ["PASS", "WARN", "UNAVAILABLE", "BLOCKED"] as const;
export type VerdictWord = typeof WORDS[number];
const rank = (word: VerdictWord): number => WORDS.indexOf(word);
const worst = (words: VerdictWord[]): VerdictWord | undefined => words.reduce<VerdictWord | undefined>((a, b) => (a && rank(a) >= rank(b) ? a : b), undefined);
const asWord = (value: string | undefined): VerdictWord | undefined => value?.toUpperCase() as VerdictWord | undefined;

/** The reviewer's verdict, or the reason none can be trusted. `problem` is set only for a report that exists. */
export interface ParsedVerdict {
  verdict?: VerdictWord;
  problem?: string;
}

// A verdict line: exactly one word, at most three spaces in (four is quoted code in Markdown).
const STATUS_LINE = /^ {0,3}[*_]*STATUS:?[*_]*:?[ \t]*[*_]*(PASS|WARN|BLOCKED|UNAVAILABLE)[*_]*[ \t]*$/;
const WORD_LINE = /^ {0,3}[*_`]*(PASS|WARN|BLOCKED|UNAVAILABLE)[*_`.]*[ \t]*$/i;
// Blocking signals are looked for loosely, on any line, quoted or not.
const BLOCKING_STATUS = /\bSTATUS\b[^A-Za-z0-9\r\n]{0,8}(BLOCKED|UNAVAILABLE)\b/i;
const BLOCKING_WORD = /^[\s>*_`#|.:-]*(BLOCKED|UNAVAILABLE)[\s*_`|.!]*$/i;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t#]*$/;

interface Line { raw: string; text: string; marker: boolean; heading?: { level: number; verdict: boolean; title: string } }

/**
 * Splits the report into lines and marks fences and HTML comments. `text` is the line as a reader sees it: the content
 * inside a fence, the part outside comments elsewhere, empty for a fence marker. Headings count only outside both.
 * A fence opened with an info string (```js) inside another fence is a nested snippet, so its bare closer does not end
 * the outer fence. Anything left open, or a stray "-->", is a structural problem.
 */
function scan(report: string): { lines: Line[]; problems: { line: number; text: string }[] } {
  const lines: Line[] = [];
  const problems: { line: number; text: string }[] = [];
  let fence: { char: string; length: number; depth: number; line: number } | undefined;
  let comment: number | undefined;
  report.split(/\r?\n/).forEach((raw, index) => {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(raw)?.[1];
      const nested = /^ {0,3}(`{3,}|~{3,})[ \t]*[^\s`~]/.exec(raw)?.[1];
      if (close && close[0] === fence.char && (fence.depth > 0 || close.length >= fence.length)) {
        if (fence.depth > 0) fence.depth -= 1; else fence = undefined;
        lines.push({ raw, text: "", marker: true });
      } else {
        if (nested && nested[0] === fence.char) fence.depth += 1;
        lines.push({ raw, text: raw, marker: false });
      }
      return;
    }
    const startsInComment = comment !== undefined;
    let text = "";
    let rest = raw;
    for (;;) {
      if (comment !== undefined) {
        const end = rest.indexOf("-->");
        if (end < 0) { rest = ""; break; }
        rest = rest.slice(end + 3);
        comment = undefined;
      }
      const open = rest.indexOf("<!--");
      if (open < 0) { text += rest; break; }
      text += rest.slice(0, open);
      rest = rest.slice(open + 4);
      comment = index;
    }
    if (text.includes("-->")) problems.push({ line: index + 1, text: `line ${index + 1} has "-->" outside an HTML comment` });
    const open = startsInComment ? undefined : /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(text)?.[1];
    if (open) {
      fence = { char: open[0]!, length: open.length, depth: 0, line: index + 1 };
      lines.push({ raw, text: "", marker: true });
      return;
    }
    const heading = HEADING.exec(text);
    const title = heading?.[2]?.replace(/[*_`]/g, "").trim() ?? "";
    lines.push({ raw, text, marker: false, heading: heading ? { level: heading[1]!.length, verdict: /\bverdict\b/i.test(title) || /^status$/i.test(title), title } : undefined });
  });
  if (fence) problems.push({ line: fence.line, text: `a code fence opened on line ${fence.line} is never closed` });
  if (comment !== undefined) problems.push({ line: comment + 1, text: `an HTML comment opened on line ${comment + 1} is never closed` });
  return { lines, problems };
}

function lastIndex<T>(items: T[], test: (item: T) => boolean): number {
  for (let index = items.length - 1; index >= 0; index -= 1) if (test(items[index]!)) return index;
  return -1;
}

const blockingSignals = (lines: Line[], offset: number): { word: VerdictWord; line: number }[] => lines.flatMap((line, index) => {
  const match = BLOCKING_STATUS.exec(line.raw) ?? BLOCKING_WORD.exec(line.raw);
  return match ? [{ word: asWord(match[1])!, line: offset + index + 1 }] : [];
});

// The layout reviewer.md prescribes. Only these headings start a round; other "verdict" headings never hide one.
const ROUND_HEADING = /^verdict(?:\s*\(.*\))?$/i;

/** Indexes of the round headings, and the first later one that is not marked as a newer round (usually quoted text). */
function rounds(lines: Line[]): { found: number[]; unmarked?: number } {
  const found = lines.flatMap((line, index) => (line.heading?.level === 2 && ROUND_HEADING.test(line.heading.title) ? [index] : []));
  let highest = 1;
  for (const [position, index] of found.entries()) {
    const title = lines[index]!.heading!.title;
    const number = /\bround\s+(\d+)/i.exec(title)?.[1];
    if (position > 0 && !(number ? Number(number) > highest : /\brerun\b/i.test(title))) return { found, unmarked: index };
    highest = Math.max(highest, Number(number ?? 1));
  }
  return { found };
}

/** The lines under a heading, up to the next heading of the same or a higher level. */
function bodyOf(lines: Line[], start: number): Line[] {
  const level = lines[start]!.heading!.level;
  const end = lines.findIndex((line, index) => index > start && line.heading && line.heading.level <= level);
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

function declaredWords(body: Line[]): VerdictWord[] {
  const first = body.find((line) => !line.marker && line.text.trim());
  return [
    ...body.filter((line) => !line.marker).map((line) => asWord(STATUS_LINE.exec(line.text)?.[1])),
    asWord(first ? WORD_LINE.exec(first.text)?.[1] : undefined),
  ].filter((word): word is VerdictWord => word !== undefined);
}

/**
 * The AI reviewer's own verdict, failing closed. The manifest phase result can read "passed" while this says WARN.
 * - The newest round is the last `## Verdict` heading. A later round must be marked `(round N)` with a higher number
 *   (or `(rerun)`); otherwise the rounds are ambiguous. Without any `## Verdict`, the last heading naming a verdict
 *   or `Status` is used, else the last `STATUS:` line.
 * - Any `STATUS: BLOCKED`/`UNAVAILABLE` or bare BLOCKED/UNAVAILABLE line at or after that heading wins, even inside
 *   a fence or comment and even with text after it.
 * - An unclosed fence or comment, a stray "-->", or a newest round without a readable verdict is a problem: the result
 *   is then never PASS or WARN, and callers must not approve.
 */
export function parseReviewVerdict(report: string | undefined): ParsedVerdict {
  if (report === undefined) return {};
  const { lines, problems } = scan(report);
  const { found, unmarked } = rounds(lines);
  let start = found.at(-1) ?? lastIndex(lines, (line) => line.heading?.verdict === true);
  if (unmarked !== undefined) {
    start = found[found.indexOf(unmarked) - 1]!;
    problems.push({ line: unmarked + 1, text: `the verdict heading on line ${unmarked + 1} is not marked as a newer round; number it "## Verdict (round N)", or remove the quoted heading` });
  }
  let body: Line[];
  if (start >= 0) body = bodyOf(lines, start);
  else {
    start = lastIndex(lines, (line) => !line.marker && STATUS_LINE.test(line.text));
    body = start >= 0 ? [lines[start]!] : [];
  }
  // With a broken structure the rounds cannot be told apart, so blocking text from the first problem on also counts.
  const from = Math.max(0, Math.min(start < 0 ? lines.length : start, ...problems.map((problem) => problem.line - 1)));
  const signals = blockingSignals(lines.slice(from), from);
  const blocking = worst(signals.map((signal) => signal.word));
  if (problems.length) return { verdict: blocking, problem: problems.map((problem) => problem.text).join("; ") };
  if (start < 0) return { verdict: blocking, problem: "no \"## Verdict\" section or STATUS line was found" };
  const words = declaredWords(body);
  const verdict = worst([...words, ...(blocking ? [blocking] : [])]);
  if (!verdict) return { problem: `the newest verdict section (line ${start + 1}) has no "STATUS: PASS", "STATUS: WARN" or "STATUS: BLOCKED" line` };
  const unread = lines.findIndex((line, index) => index > start && line.heading?.verdict && line.heading.level <= 2 && declaredWords(bodyOf(lines, index)).length === 0);
  if (unread >= 0) return { verdict: blocking, problem: `the verdict heading on line ${unread + 1} has no readable verdict` };
  // The block comes from a line outside the declared verdict: name it so the reviewer can find it.
  if (blocking && !words.includes(blocking)) {
    const line = signals.find((signal) => signal.word === blocking)!.line;
    return { verdict, problem: `line ${line} reads as a ${blocking} status; if it is not the verdict, reword that line` };
  }
  return { verdict };
}

/** The verdict alone, for display. Approval must use `parseReviewVerdict` so an ambiguous report blocks. */
export function reviewVerdict(report: string | undefined): VerdictWord | undefined {
  return parseReviewVerdict(report).verdict;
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
