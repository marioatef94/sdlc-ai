/**
 * Minimal, dependency-free line diff for human review of generated-file
 * conflicts. Line endings are normalized for comparison; an EOL-only change is
 * reported as such instead of as a whole-file rewrite.
 */

export interface DiffStats { added: number; removed: number; lineEndingsOnly: boolean }

export type Op = { kind: " " | "+" | "-"; text: string };

const MAX_LINES = 4000;

export function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function diffOps(a: string[], b: string[]): Op[] | undefined {
  if (a.length > MAX_LINES || b.length > MAX_LINES) return undefined;
  const n = a.length, m = b.length;
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const ops: Op[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ kind: " ", text: a[i]! }); i++; j++; }
    else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) ops.push({ kind: "-", text: a[i++]! });
    else ops.push({ kind: "+", text: b[j++]! });
  }
  while (i < n) ops.push({ kind: "-", text: a[i++]! });
  while (j < m) ops.push({ kind: "+", text: b[j++]! });
  return ops;
}

export function diffStats(oldText: string, newText: string): DiffStats {
  const a = splitLines(oldText), b = splitLines(newText);
  const ops = diffOps(a, b);
  const added = ops ? ops.filter((op) => op.kind === "+").length : b.length;
  const removed = ops ? ops.filter((op) => op.kind === "-").length : a.length;
  return { added, removed, lineEndingsOnly: oldText !== newText && added === 0 && removed === 0 };
}

/** Unified diff (3 lines of context) from `oldLabel` to `newLabel`. */
export function unifiedDiff(oldText: string, newText: string, oldLabel: string, newLabel: string, context = 3): string[] {
  const a = splitLines(oldText), b = splitLines(newText);
  const ops = diffOps(a, b);
  if (!ops) return [`(diff omitted: file exceeds ${MAX_LINES} lines)`];
  if (!ops.some((op) => op.kind !== " ")) return oldText === newText ? [] : ["(line endings differ only)"];
  const out = [`--- ${oldLabel}`, `+++ ${newLabel}`];
  const changed = ops.map((op, index) => (op.kind !== " " ? index : -1)).filter((index) => index >= 0);
  let cursor = 0;
  while (cursor < changed.length) {
    const start = Math.max(0, changed[cursor]! - context);
    let end = changed[cursor]!;
    while (cursor + 1 < changed.length && changed[cursor + 1]! - end <= context * 2) end = changed[++cursor]!;
    end = Math.min(ops.length - 1, end + context);
    cursor++;
    let oldLine = 1, newLine = 1;
    for (let k = 0; k < start; k++) { if (ops[k]!.kind !== "+") oldLine++; if (ops[k]!.kind !== "-") newLine++; }
    const hunk = ops.slice(start, end + 1);
    const oldCount = hunk.filter((op) => op.kind !== "+").length;
    const newCount = hunk.filter((op) => op.kind !== "-").length;
    out.push(`@@ -${oldLine},${oldCount} +${newLine},${newCount} @@`);
    for (const op of hunk) out.push(`${op.kind}${op.text}`);
  }
  return out;
}
