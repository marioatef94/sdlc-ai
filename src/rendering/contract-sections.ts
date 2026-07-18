/** Parse a neutral contract markdown file into heading → body sections. */

export interface ParsedContract {
  frontmatter: string;
  title: string;
  sections: Map<string, string>;
}

export function parseContract(text: string): ParsedContract {
  let body = text;
  let frontmatter = "";
  if (body.startsWith("---\n")) {
    const end = body.indexOf("\n---", 4);
    frontmatter = body.slice(4, end);
    body = body.slice(body.indexOf("\n", end + 1) + 1);
  }
  const lines = body.split("\n");
  const sections = new Map<string, string>();
  let title = "";
  let current: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    if (current !== null) sections.set(current, buf.join("\n").trim());
    buf = [];
  };
  for (const line of lines) {
    if (line.startsWith("# ") && !title) {
      title = line.slice(2).trim();
    } else if (line.startsWith("## ")) {
      flush();
      current = normalizeHeading(line.slice(3).trim());
    } else if (current !== null) {
      buf.push(line);
    }
  }
  flush();
  return { frontmatter, title, sections };
}

/** Section lookups ignore parenthetical qualifiers, e.g. "Allowed writes (previewed…)". */
function normalizeHeading(h: string): string {
  return h.replace(/\s*\(.*\)\s*$/, "").trim();
}

export function getSection(c: ParsedContract, heading: string): string {
  const v = c.sections.get(heading);
  if (v === undefined) throw new Error(`Contract section missing: "## ${heading}"`);
  return v;
}

export function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const m = flat.match(/^(.+?[.!?])(\s|$)/);
  return (m ? m[1]! : flat).trim();
}
