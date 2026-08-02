import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocsData, renderDocsHtml, validateDocsData } from "./docs-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const generatedDataFile = path.join(root, "docs/data/poimen-docs.json");
const generatedHtmlFile = path.join(root, "docs/index.html");
if (!fs.existsSync(generatedDataFile) || !fs.existsSync(generatedHtmlFile)) {
  throw new Error("Generated docs are missing. Run npm run docs:generate.");
}
const current = buildDocsData(root);
validateDocsData(root, current);
const expectedJson = `${JSON.stringify(current, null, 2)}\n`;
const expectedHtml = `${renderDocsHtml(current)}\n`;
if (fs.readFileSync(generatedDataFile, "utf8") !== expectedJson) {
  throw new Error("docs/data/poimen-docs.json is stale or was edited manually.");
}
if (fs.readFileSync(generatedHtmlFile, "utf8") !== expectedHtml) {
  throw new Error("docs/index.html is stale or was edited manually.");
}
const html = expectedHtml;
for (const required of [
  "<main id=\"main-content\"",
  "<nav class=\"left-nav\"",
  "<aside class=\"right-toc\"",
  "<dialog class=\"search-dialog\"",
  "No commands are executed.",
  "Human review is final",
]) {
  if (!html.includes(required)) throw new Error(`Generated HTML is missing required accessible content: ${required}`);
}
if ((html.match(/<h1\b/g) ?? []).length !== 1) throw new Error("Generated HTML must contain exactly one h1.");
if (/<script(?![^>]+src=|[^>]+type="application\/json")/i.test(html)) throw new Error("Unexpected inline executable script.");
if (/<style\b/i.test(html)) throw new Error("Unexpected inline style block.");
if (/<native-poimen-|\{\{[^}]+\}\}|With namespace acme/i.test(html)) {
  throw new Error("Generated documentation contains an unresolved or hardcoded namespace placeholder.");
}
const misspelledAnalysisSuffix = "an" + "aylze";
if (new RegExp(`(?:/|\\$)[a-z][a-z0-9-]*-(?:analyze|${misspelledAnalysisSuffix})\\b`, "i").test(html)) {
  throw new Error("Generated documentation exposes a non-canonical analysis command.");
}
if ([...html.matchAll(/<button[^>]*class="[^"]*icon-only[^"]*"[^>]*>/gi)].some((match) => !/aria-label="[^"]+"/i.test(match[0]))) {
  throw new Error("Every icon-only control must have an accessible label.");
}
if (/data-preview-command=|class="[^"]*preview-button/i.test(html)) {
  throw new Error("Deprecated preview controls remain in generated documentation.");
}
if (!html.includes("Supported AI coding agents") || !html.includes("data-namespace-command")) {
  throw new Error("Generated documentation is missing supported-agent or namespace-dependent command content.");
}
if (!html.includes("Manual (default)") || !html.includes("Human review is final in manual and auto modes")) {
  throw new Error("Generated documentation lost lifecycle execution-mode boundaries.");
}
console.log("Documentation validation passed: sources, references, commands, lifecycle, accessibility structure, deterministic outputs, and public-path safety.");
