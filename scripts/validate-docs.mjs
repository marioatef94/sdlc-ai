import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocsData, renderDocsHtml, validateDocsData } from "./docs-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const generatedDataFile = path.join(root, "docs/data/poimen-docs.json");
const generatedHtmlFile = path.join(root, "docs/index.html");
const jsFile = path.join(root, "docs/assets/docs.js");
const cssFile = path.join(root, "docs/assets/docs.css");
if (!fs.existsSync(generatedDataFile) || !fs.existsSync(generatedHtmlFile)) {
  throw new Error("Generated docs are missing. Run npm run docs:generate.");
}

const current = buildDocsData(root);
validateDocsData(root, current);
const expectedJson = `${JSON.stringify(current, null, 2)}\n`;
const expectedHtml = `${renderDocsHtml(current)}\n`;
const html = fs.readFileSync(generatedHtmlFile, "utf8");
const js = fs.readFileSync(jsFile, "utf8");
const css = fs.readFileSync(cssFile, "utf8");
if (fs.readFileSync(generatedDataFile, "utf8") !== expectedJson) throw new Error("docs/data/poimen-docs.json is stale or was edited manually.");
if (html !== expectedHtml) throw new Error("docs/index.html is stale or was edited manually.");

const sectionOrder = [
  "overview", "installation", "setup-journey", "initialize-repo-knowledge", "init-outputs", "goal",
  "lifecycle", "branch-provisioning", "cli-reference", "workspaces", "knowledge-placement", "profiles-roles", "skills-guardrails",
  "workers", "integrations", "state-boundaries", "security", "configuration-files", "vocabulary",
  "troubleshooting", "supported-agents",
];
const main = html.slice(html.indexOf('<main id="main-content"'), html.indexOf("<footer"));
const actualSections = [...main.matchAll(/<section class="[^"]*doc-section[^"]*" id="([^"]+)"/g)].map((match) => match[1]);
const nav = html.slice(html.indexOf('<nav class="left-nav"'), html.indexOf("</nav>"));
const actualNav = [...nav.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
if (JSON.stringify(actualSections) !== JSON.stringify(sectionOrder)) throw new Error("Main documentation section order is invalid.");
if (JSON.stringify(actualNav) !== JSON.stringify(sectionOrder)) throw new Error("Sidebar and main documentation order differ.");

for (const required of [
  "<main id=\"main-content\"", "<nav class=\"left-nav\"", "<aside class=\"right-toc\"",
  "Customize the documentation", "<h2>Installation</h2>", "<h2>Initialize repo knowledge</h2>",
  "Copied to clipboard", "aria-orientation=\"vertical\"", "data-namespace-path", "id=\"vocabulary\"",
  "Human review is final", "View supported AI agents",
]) {
  const source = required === "Copied to clipboard" ? js : html;
  if (!source.includes(required)) throw new Error(`Generated documentation is missing required content: ${required}`);
}
if ((html.match(/<h1\b/g) ?? []).length !== 1) throw new Error("Generated HTML must contain exactly one h1.");
if ((html.match(/<details class="setup-step">/g) ?? []).length !== 6) throw new Error("Setup must contain six initially collapsed stages.");
if (/<details class="setup-step"[^>]*open/i.test(html)) throw new Error("Setup stages must be collapsed initially.");
if (/<script(?![^>]+src=|[^>]+type="application\/json")/i.test(html) || /<style\b/i.test(html)) throw new Error("Unexpected inline executable asset.");
if (/<(?:script|link)[^>]+(?:src|href)="https?:/i.test(html)) throw new Error("Remote documentation asset detected.");
if (/<native-poimen-|\{\{[^}]+\}\}|With namespace acme/i.test(html)) throw new Error("Unresolved or hardcoded namespace placeholder detected.");
if ((html.match(/id="skills-guardrails"/g) ?? []).length !== 1 || /id="guardrails"|href="#guardrails"/.test(html)) throw new Error("Skills and Guardrails must replace the standalone Guardrails destination exactly once.");
if (!html.includes('class="feature-cta" href="#skills-guardrails"') || !html.includes("Global is the default.")) throw new Error("Scope-aware authoring highlight or default-scope documentation is missing.");
if (current.searchIndex.some((entry) => (entry.type === "Guardrail" || ["add-skill", "add-guardrail"].includes(entry.title?.replace(/^Workflow contract:\s*/i, ""))) && entry.location !== "#skills-guardrails")) throw new Error("Skill/guardrail search destinations are stale.");
if (/\$ poimen repo list|id="knowledge-review"|id="adapters"|id="status-vocabulary"|id="glossary"/i.test(html)) throw new Error("Removed documentation UI remains rendered.");
if (current.searchIndex.some((entry) => entry.type === "Provider")) throw new Error("Provider cards remain in the search index.");
if ([...html.matchAll(/<(?:button|a)[^>]*class="[^"]*icon-only[^"]*"[^>]*>/gi)].some((match) => !/aria-label="[^"]+"/i.test(match[0]))) {
  throw new Error("Every icon-only control must have an accessible label.");
}
if (!html.includes('class="docs-icon"') || !html.includes('data-theme-icon="light"') || !html.includes('aria-label="Poimen repository on GitHub"')) {
  throw new Error("Shared theme, GitHub, copy, or security icons are missing.");
}
if (!/class="search-box"><svg class="docs-icon"/.test(html) || !/data-search-close[^>]*aria-label="Close search">\s*<svg class="docs-icon"/.test(html)) {
  throw new Error("Search input or close icons are missing.");
}
if (!css.includes(".search-box > .docs-icon") || !css.includes("padding: 0.7rem 2.75rem 0.7rem 3rem")) {
  throw new Error("Search input icon layout is missing.");
}
if (!css.includes('[data-theme="light"]') || !css.includes("--bg: #071018") || !css.includes("--bg: #f5f7f8")) throw new Error("Complete dark and light theme tokens are required.");
for (const asset of [
  "assets/brand/poimen-favicon.png",
  "assets/brand/poimen-wordmark-on-dark.png",
  "assets/brand/poimen-wordmark-on-light.png",
]) {
  if (!html.includes(asset) || !fs.existsSync(path.join(root, "docs", asset))) throw new Error(`Required curated brand asset is missing: ${asset}`);
}
if (html.includes("Logo-Icons")) throw new Error("Generated documentation references the uncurated source asset folder.");
if (!js.includes("ArrowDown") || !js.includes("ArrowUp") || !js.includes("Home") || !js.includes("End") || !js.includes("popstate")) throw new Error("Vertical lifecycle keyboard/history behavior is incomplete.");
if (/[A-Z]:[\\/](?:Users|Windows|Program Files|Grace Code)/i.test(expectedJson + html)) throw new Error("Generated documentation leaks a machine-local path.");
if (/(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*["'][^"']+/i.test(expectedJson + html)) throw new Error("Generated documentation contains secret-like data.");

console.log("Documentation validation passed: deterministic generation, ordered sections, namespace behavior, shared icons, themes, lifecycle accessibility, and public-path safety.");
