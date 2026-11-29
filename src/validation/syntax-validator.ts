import { parse as parseYaml } from "yaml";
import { normalizeEol } from "../utils/eol.js";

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

export function splitFrontmatter(text: string): { frontmatter: string; body: string } | undefined {
  const normalized = normalizeEol(text);
  if (!normalized.startsWith("---\n")) return undefined;
  const rest = normalized.slice(4);
  const end = /^---(?:\n|$)/m.exec(rest);
  if (!end) return undefined;
  return { frontmatter: rest.slice(0, end.index), body: rest.slice(end.index + end[0].length) };
}

/** Validate generated Markdown frontmatter (--- yaml ---) parses. */
export function assertFrontmatterParses(text: string, label: string): void {
  if (!normalizeEol(text).startsWith("---\n")) throw new Error(`Missing YAML frontmatter (${label})`);
  const split = splitFrontmatter(text);
  if (!split) throw new Error(`Unterminated YAML frontmatter (${label})`);
  assertYamlParses(split.frontmatter, `${label} frontmatter`);
}
