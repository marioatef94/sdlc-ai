import { FrameworkContext } from "../types/index.js";
import { extractTemplateSection, TOKEN_MARKDOWN_MARKERS } from "../materialization/managed-sections.js";
import { Json } from "../materialization/merge-engine.js";
import { NamespaceContext } from "../framework/namespace.js";
import { renderTokens } from "../framework/paths.js";

/**
 * Claude root/settings rendering, implementing
 * .poimen/adapters/claude-code/rendering/settings-rendering.md.
 */

/** The Poimen-managed CLAUDE.md section (markers + @AGENTS.md import). */
export function renderClaudeRootSection(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string): string {
  const section = extractTemplateSection(ctx.readText(sourceContract), TOKEN_MARKDOWN_MARKERS);
  return renderTokens(section, ns, sourceContract);
}

/**
 * Poimen-owned settings.json key inventory from the adapter template.
 * The template's "$comment" is template documentation, not an owned key.
 */
export function ownedSettingsKeys(ctx: FrameworkContext, sourceContract: string): Record<string, Json> {
  const parsed = JSON.parse(ctx.readText(sourceContract)) as Record<string, Json>;
  delete parsed["$comment"];
  return parsed;
}
