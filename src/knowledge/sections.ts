/**
 * Section model for knowledge documents. Pure text processing: no I/O and no interpretation of
 * meaning. A section is an ATX heading (`#` .. `######`) and everything up to the next heading of
 * the same or a higher level, so a section includes its sub-sections.
 *
 * Section ids are stable slugs of the heading text (see `slugifyHeading`).
 */

export interface KnowledgeSection {
  /** Stable slug of the heading, unique within the document. */
  id: string;
  title: string;
  level: number;
  /** 0-based line range of the whole section (heading through its sub-sections), end exclusive. */
  startLine: number;
  endLine: number;
  /** End (exclusive) of the section's own text, before its first sub-section. */
  ownEndLine: number;
}

/**
 * Heading text -> slug, deterministic and independent of the rest of the document:
 *  1. inline links `[text](url)` become `text`; backticks are dropped;
 *  2. lower-cased (locale-independent);
 *  3. every character that is not a Unicode letter, digit, space or hyphen is removed
 *     (so `_` and `*` emphasis markers, punctuation and emoji disappear);
 *  4. runs of whitespace/hyphens become one `-`; leading/trailing `-` are trimmed;
 *  5. an empty result becomes `section`.
 * Duplicate slugs in one document get `-2`, `-3`, ... in document order (see `parseSections`).
 */
export function slugifyHeading(title: string): string {
  const slug = title
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replaceAll("`", "")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/[\s-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "section";
}

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/** Splits a body into lines using `\n` (callers normalise CRLF first). */
export function bodyLines(body: string): string[] { return body.split("\n"); }

export function parseSections(lines: string[]): KnowledgeSection[] {
  const headings: Array<{ level: number; title: string; line: number }> = [];
  let fence: string | null = null;
  lines.forEach((line, index) => {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (fence === null) { fence = marker; return; }
      // A closing fence uses the same character, is at least as long, and has nothing after it.
      if (marker[0] === fence[0] && marker.length >= fence.length && !fenceMatch[2]!.trim()) { fence = null; return; }
    }
    if (fence !== null) return;
    const match = HEADING.exec(line);
    if (match) headings.push({ level: match[1]!.length, title: match[2]!.trim(), line: index });
  });
  const used = new Set<string>();
  const nextSuffix = new Map<string, number>();
  return headings.map((heading, position) => {
    const base = slugifyHeading(heading.title);
    let id = base;
    let suffix = nextSuffix.get(base) ?? 2;
    for (; used.has(id); suffix += 1) id = `${base}-${suffix}`;
    nextSuffix.set(base, suffix);
    used.add(id);
    let endLine = lines.length;
    for (let next = position + 1; next < headings.length; next += 1) {
      if (headings[next]!.level <= heading.level) { endLine = headings[next]!.line; break; }
    }
    const ownEndLine = headings[position + 1]?.line ?? lines.length;
    return { id, title: heading.title, level: heading.level, startLine: heading.line, endLine, ownEndLine };
  });
}

export function sectionText(lines: string[], section: KnowledgeSection): string {
  return lines.slice(section.startLine, section.endLine).join("\n").replace(/\n+$/, "");
}

export function sectionOwnText(lines: string[], section: KnowledgeSection): string {
  return lines.slice(section.startLine, section.ownEndLine).join("\n");
}
