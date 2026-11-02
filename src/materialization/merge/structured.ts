import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { normalizeEol } from "../../utils/eol.js";
import { mergeLines, OverlapRegion } from "./three-way.js";

/**
 * Hybrid reconciliation of one generated file: a line-level three-way merge
 * first, then format-aware reconciliation where it can resolve what lines
 * cannot (Markdown frontmatter and YAML merged key by key). Every candidate is
 * syntax-checked; TOML has no parser in this package, so its merges are
 * always flagged for individual review.
 */

export type MergeStrategy = "line" | "frontmatter+line" | "structured-yaml";

export interface KeyConflict { key: string; local: unknown; theirs: unknown }

export interface FileMergeResult {
  kind: "clean" | "overlap" | "invalid-input" | "invalid-result";
  content?: string;
  /** Candidate for overlaps that are pure same-point insertions (never group-approved). */
  proposal?: string;
  strategy?: MergeStrategy;
  overlaps: OverlapRegion[];
  keyConflicts: KeyConflict[];
  /** Format cannot be syntax-validated here; requires individual review. */
  unvalidatedFormat: boolean;
  problem?: string;
}

export function fileFormat(relPath: string): "markdown" | "yaml" | "toml" | "text" {
  const ext = path.posix.extname(relPath).toLowerCase();
  if (ext === ".md") return "markdown";
  if (ext === ".yaml" || ext === ".yml") return "yaml";
  if (ext === ".toml") return "toml";
  return "text";
}

interface SplitMarkdown { frontmatter: string; body: string }

export function splitFrontmatter(text: string): SplitMarkdown | undefined {
  const normalized = normalizeEol(text);
  if (!normalized.startsWith("---\n")) return undefined;
  const end = normalized.indexOf("\n---\n", 3);
  if (end < 0) return undefined;
  return { frontmatter: normalized.slice(4, end + 1), body: normalized.slice(end + 5) };
}

function parseMapping(text: string): Record<string, unknown> | undefined {
  try {
    const value = parseYaml(text) as unknown;
    if (value === null || value === undefined) return {};
    return typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Key-level three-way merge of parsed mappings; arrays and scalars are atomic. */
export function mergeMappings(base: Record<string, unknown>, local: Record<string, unknown>, theirs: Record<string, unknown>, prefix = ""): { value: Record<string, unknown>; conflicts: KeyConflict[] } {
  const value: Record<string, unknown> = {};
  const conflicts: KeyConflict[] = [];
  const keys = [...new Set([...Object.keys(theirs), ...Object.keys(local), ...Object.keys(base)])];
  for (const key of keys) {
    const b = base[key], l = local[key], t = theirs[key];
    const name = prefix ? `${prefix}.${key}` : key;
    let next: unknown;
    if (equal(l, t)) next = l;
    else if (equal(l, b)) next = t;
    else if (equal(t, b)) next = l;
    else if (isObject(b) && isObject(l) && isObject(t)) {
      const nested = mergeMappings(b, l, t, name);
      conflicts.push(...nested.conflicts);
      next = nested.value;
    } else {
      conflicts.push({ key: name, local: l, theirs: t });
      continue;
    }
    // defineProperty keeps a literal "__proto__" key as data instead of changing the prototype.
    if (next !== undefined) Object.defineProperty(value, key, { value: next, enumerable: true, writable: true, configurable: true });
  }
  return { value, conflicts };
}

function validSyntax(relPath: string, text: string): string | undefined {
  const format = fileFormat(relPath);
  if (format === "yaml") return parseMapping(text) ? undefined : "merged YAML does not parse to a mapping";
  if (format === "markdown" && normalizeEol(text).startsWith("---\n")) {
    const split = splitFrontmatter(text);
    if (!split || !parseMapping(split.frontmatter)) return "merged frontmatter does not parse";
  }
  return undefined;
}

function inputProblem(relPath: string, label: string, text: string): string | undefined {
  const format = fileFormat(relPath);
  if (format === "yaml" && !parseMapping(text)) return `${label} YAML does not parse to a mapping`;
  if (format === "markdown" && normalizeEol(text).startsWith("---\n")) {
    const split = splitFrontmatter(text);
    if (!split || !parseMapping(split.frontmatter)) return `${label} frontmatter is malformed`;
  }
  return undefined;
}

export function mergeGeneratedFile(relPath: string, baseText: string, localText: string, theirsText: string): FileMergeResult {
  const format = fileFormat(relPath);
  const unvalidatedFormat = format === "toml" || format === "text";
  const empty = { overlaps: [] as OverlapRegion[], keyConflicts: [] as KeyConflict[], unvalidatedFormat };
  const localProblem = inputProblem(relPath, "local", localText);
  if (localProblem) return { ...empty, kind: "invalid-input", problem: localProblem };
  const finish = (content: string, strategy: MergeStrategy): FileMergeResult => {
    const problem = validSyntax(relPath, content);
    return problem ? { ...empty, kind: "invalid-result", problem, strategy } : { ...empty, kind: "clean", content, strategy };
  };

  const lines = mergeLines(baseText, localText, theirsText);
  if (lines.clean) return finish(lines.text!, "line");

  if (format === "markdown") {
    const [b, l, t] = [splitFrontmatter(baseText), splitFrontmatter(localText), splitFrontmatter(theirsText)];
    const [bm, lm, tm] = [b && parseMapping(b.frontmatter), l && parseMapping(l.frontmatter), t && parseMapping(t.frontmatter)];
    if (b && l && t && bm && lm && tm) {
      const front = mergeMappings(bm, lm, tm);
      const body = mergeLines(b.body, l.body, t.body);
      if (!front.conflicts.length && body.clean) {
        const frontText = equal(front.value, tm) ? t.frontmatter : equal(front.value, lm) ? l.frontmatter : stringifyYaml(front.value, { lineWidth: 0 });
        return finish(`---\n${frontText}---\n${body.text}`, "frontmatter+line");
      }
      return { ...empty, kind: "overlap", overlaps: body.overlaps, keyConflicts: front.conflicts,
        ...(lines.proposalText !== undefined ? { proposal: lines.proposalText } : {}) };
    }
  }

  if (format === "yaml") {
    const [bm, lm, tm] = [parseMapping(baseText), parseMapping(localText), parseMapping(theirsText)];
    if (bm && lm && tm) {
      const merged = mergeMappings(bm, lm, tm);
      if (!merged.conflicts.length) {
        const content = equal(merged.value, tm) ? normalizeEol(theirsText) : equal(merged.value, lm) ? normalizeEol(localText) : stringifyYaml(merged.value, { lineWidth: 0 });
        return finish(content, "structured-yaml");
      }
      return { ...empty, kind: "overlap", overlaps: lines.overlaps, keyConflicts: merged.conflicts };
    }
  }

  return { ...empty, kind: "overlap", overlaps: lines.overlaps,
    ...(lines.proposalText !== undefined ? { proposal: lines.proposalText } : {}),
    ...(lines.tooLarge ? { problem: "file is too large for an automatic merge" } : {}) };
}
