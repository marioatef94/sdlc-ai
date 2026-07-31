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
console.log("Documentation validation passed: sources, references, commands, lifecycle, accessibility structure, deterministic outputs, and public-path safety.");
