import { parse as parseYaml } from "yaml";
import { normalizeEol } from "../../utils/eol.js";
import { splitFrontmatter } from "../../validation/syntax-validator.js";
import { fileFormat } from "./structured.js";

/**
 * Guardrail invariants for a proposed generated-file result. A merge may keep
 * local additions, but it must not silently weaken what the current render
 * enforces: Poimen-owned native frontmatter (for example
 * `disable-model-invocation: true` or a skill `name`), the generated-ownership
 * marker, approval/guardrail/pause wording, or Poimen-owned policy keys.
 * Any violation removes the file from group approval; a human must decide it.
 */

const PROTECTED_LINE = /\b(PG-\d{3}|approv\w*|guardrail\w*|human review|never|must not|do not|stop|pause\w*|block\w*|cannot|explicit\w*)\b/i;
const PROTECTED_CONFIG_KEY = /(approval|sandbox|permission|policy|invocation|model|effort|network|trust)/i;

function lineSet(text: string): Set<string> {
  return new Set(normalizeEol(text).split("\n").map((line) => line.trim()).filter(Boolean));
}

function leaves(value: unknown, prefix = ""): Array<[string, unknown]> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [[prefix, value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leaves(child, prefix ? `${prefix}.${key}` : key));
}

export function checkInvariants(relPath: string, render: string, proposed: string): string[] {
  const violations: string[] = [];
  const format = fileFormat(relPath);
  const proposedLines = lineSet(proposed);

  if (format === "markdown") {
    const renderSplit = splitFrontmatter(render);
    if (renderSplit) {
      const proposedSplit = splitFrontmatter(proposed);
      const renderFm = parseYaml(renderSplit.frontmatter) as Record<string, unknown>;
      let proposedFm: Record<string, unknown> | undefined;
      try { proposedFm = proposedSplit ? parseYaml(proposedSplit.frontmatter) as Record<string, unknown> : undefined; } catch { proposedFm = undefined; }
      if (!proposedFm) violations.push("native frontmatter is missing or malformed");
      else {
        for (const [key, value] of Object.entries(renderFm ?? {})) {
          if (JSON.stringify(proposedFm[key]) !== JSON.stringify(value)) violations.push(`Poimen-owned frontmatter "${key}" differs from the current render`);
        }
      }
    }
  }

  if (format === "yaml") {
    let renderDoc: unknown, proposedDoc: unknown;
    try { renderDoc = parseYaml(render); proposedDoc = parseYaml(proposed); } catch { violations.push("YAML does not parse"); }
    if (!violations.length) {
      const proposedLeaves = new Map(leaves(proposedDoc));
      for (const [key, value] of leaves(renderDoc)) {
        if (PROTECTED_CONFIG_KEY.test(key) && JSON.stringify(proposedLeaves.get(key)) !== JSON.stringify(value)) {
          violations.push(`Poimen-owned policy key "${key}" differs from the current render`);
        }
      }
    }
  }

  for (const line of lineSet(render)) {
    if (line.includes("poimen:generated") && !proposedLines.has(line)) violations.push("generated-ownership marker was removed or changed");
    else if (format === "toml" && /^[A-Za-z0-9_.-]+\s*=/.test(line) && PROTECTED_CONFIG_KEY.test(line.split("=")[0]!) && !proposedLines.has(line)) {
      violations.push(`Poimen-owned setting changed: ${line.length > 100 ? `${line.slice(0, 97)}...` : line}`);
    } else if (format !== "yaml" && PROTECTED_LINE.test(line) && !proposedLines.has(line)) {
      violations.push(`approval or guardrail wording from the current render is missing: "${line.length > 100 ? `${line.slice(0, 97)}...` : line}"`);
    }
  }
  return [...new Set(violations)];
}
