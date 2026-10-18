/**
 * Line-ending helpers. Framework sources are normalized to LF when read so a
 * render is identical on every OS and checkout (core.autocrlf, npm tarballs).
 * Comparisons of existing files against renders ignore line endings, so an
 * autocrlf checkout of an otherwise identical file is never reported as drift.
 */

export function normalizeEol(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

export function sameText(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a === b || normalizeEol(a) === normalizeEol(b);
}
