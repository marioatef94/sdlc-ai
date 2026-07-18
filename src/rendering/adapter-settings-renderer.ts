import { FrameworkContext } from "../types/index.js";
import { extractTemplateSection, TOKEN_MARKDOWN_MARKERS } from "../materialization/managed-sections.js";
import { Json } from "../materialization/merge-engine.js";
import { NamespaceContext } from "../framework/namespace.js";
import { renderTokens } from "../framework/paths.js";

export function renderManagedMarkdownSection(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string): string {
  return renderTokens(extractTemplateSection(ctx.readText(sourceContract), TOKEN_MARKDOWN_MARKERS), ns, sourceContract);
}

export function ownedJsonTemplate(ctx: FrameworkContext, sourceContract: string): Record<string, Json> {
  const parsed = JSON.parse(ctx.readText(sourceContract)) as Record<string, Json>;
  delete parsed["$comment"];
  return parsed;
}

export function renderTextTemplate(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string): string {
  return renderTokens(ctx.readText(sourceContract), ns, sourceContract);
}
