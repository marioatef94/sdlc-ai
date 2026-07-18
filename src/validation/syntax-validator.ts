import { parse as parseYaml } from "yaml";

/** Layer 1: syntax. Throws with a clear message on failure. */
export function assertYamlParses(text: string, label: string): unknown {
  try {
    return parseYaml(text);
  } catch (e) {
    throw new Error(`Invalid YAML (${label}): ${String(e)}`);
  }
}

export function assertJsonParses(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`Invalid JSON (${label}): ${String(e)}`);
  }
}

/** Validate generated Markdown frontmatter (--- yaml ---) parses. */
export function assertFrontmatterParses(text: string, label: string): void {
  if (!text.startsWith("---\n")) throw new Error(`Missing YAML frontmatter (${label})`);
  const end = text.indexOf("\n---", 4);
  if (end === -1) throw new Error(`Unterminated YAML frontmatter (${label})`);
  assertYamlParses(text.slice(4, end), `${label} frontmatter`);
}
