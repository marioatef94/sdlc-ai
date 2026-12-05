import { diffOps, splitLines } from "../../utils/text-diff.js";
import { normalizeEol } from "../../utils/eol.js";

/**
 * Deterministic line-level three-way merge (diff3 semantics, conservative).
 * Changes from `local` and `theirs` relative to `base` are combined when they
 * touch disjoint base regions; identical changes on both sides merge cleanly.
 * Any regions that intersect or touch are an overlap and are never resolved
 * automatically. Line endings are normalized to LF.
 */

interface Chunk { start: number; end: number; lines: string[]; side: "local" | "theirs" }

export interface OverlapRegion {
  /** 1-based first base line of the region (an insertion point when the base range is empty). */
  baseLine: number;
  base: string[];
  local: string[];
  theirs: string[];
  /** Candidate for pure insertions at the same point: Poimen lines first, then local lines. */
  proposal?: string[];
}

export interface LineMergeResult {
  clean: boolean;
  /** Merged text; only meaningful when `clean`. */
  text?: string;
  /** Text that applies each overlap's proposal; present only when every overlap has one. */
  proposalText?: string;
  overlaps: OverlapRegion[];
  /** True when the inputs exceed the diff size limit and no merge was attempted. */
  tooLarge?: boolean;
}

function chunksOf(base: string[], side: string[], name: Chunk["side"]): Chunk[] | undefined {
  const ops = diffOps(base, side);
  if (!ops) return undefined;
  const out: Chunk[] = [];
  let index = 0;
  let current: Chunk | undefined;
  for (const op of ops) {
    if (op.kind === " ") {
      if (current) { out.push(current); current = undefined; }
      index++;
    } else if (op.kind === "-") {
      current ??= { start: index, end: index, lines: [], side: name };
      current.end = index + 1;
      index++;
    } else {
      current ??= { start: index, end: index, lines: [], side: name };
      current.lines.push(op.text);
    }
  }
  if (current) out.push(current);
  return out;
}

function apply(base: string[], start: number, end: number, chunks: Chunk[]): string[] {
  const out: string[] = [];
  let cursor = start;
  for (const chunk of chunks) {
    out.push(...base.slice(cursor, chunk.start), ...chunk.lines);
    cursor = chunk.end;
  }
  out.push(...base.slice(cursor, end));
  return out;
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((line, i) => line === b[i]);

export function mergeLines(baseText: string, localText: string, theirsText: string): LineMergeResult {
  const base = splitLines(baseText), local = splitLines(localText), theirs = splitLines(theirsText);
  const localChunks = chunksOf(base, local, "local");
  const theirChunks = chunksOf(base, theirs, "theirs");
  if (!localChunks || !theirChunks) return { clean: false, overlaps: [], tooLarge: true };
  const all = [...localChunks, ...theirChunks].sort((a, b) => a.start - b.start || a.end - b.end || (a.side === "theirs" ? -1 : 1));

  const groups: Chunk[][] = [];
  let groupEnd = -1;
  for (const chunk of all) {
    const last = groups[groups.length - 1];
    // Conservative: intersecting or touching regions form one group.
    if (last && chunk.start <= groupEnd) { last.push(chunk); groupEnd = Math.max(groupEnd, chunk.end); }
    else { groups.push([chunk]); groupEnd = chunk.end; }
  }

  const merged: string[] = [];
  const proposal: string[] = [];
  const overlaps: OverlapRegion[] = [];
  let cursor = 0;
  let proposalComplete = true;
  for (const group of groups) {
    const start = Math.min(...group.map((c) => c.start));
    const end = Math.max(...group.map((c) => c.end));
    const between = base.slice(cursor, start);
    merged.push(...between); proposal.push(...between);
    const localSide = group.filter((c) => c.side === "local");
    const theirSide = group.filter((c) => c.side === "theirs");
    const localResult = apply(base, start, end, localSide);
    const theirResult = apply(base, start, end, theirSide);
    if (!localSide.length) { merged.push(...theirResult); proposal.push(...theirResult); }
    else if (!theirSide.length) { merged.push(...localResult); proposal.push(...localResult); }
    else if (same(localResult, theirResult)) { merged.push(...localResult); proposal.push(...localResult); }
    else {
      const insertionOnly = start === end;
      const region: OverlapRegion = { baseLine: start + 1, base: base.slice(start, end), local: localResult, theirs: theirResult };
      if (insertionOnly) { region.proposal = [...theirResult, ...localResult]; proposal.push(...region.proposal); }
      else proposalComplete = false;
      overlaps.push(region);
    }
    cursor = end;
  }
  merged.push(...base.slice(cursor)); proposal.push(...base.slice(cursor));

  const trailing = normalizeEol(localText).endsWith("\n") !== normalizeEol(baseText).endsWith("\n")
    ? normalizeEol(localText).endsWith("\n")
    : normalizeEol(theirsText).endsWith("\n");
  const finish = (lines: string[]): string => lines.join("\n") + (trailing && lines.length ? "\n" : "");
  if (!overlaps.length) return { clean: true, text: finish(merged), overlaps };
  return { clean: false, overlaps, ...(proposalComplete ? { proposalText: finish(proposal) } : {}) };
}
