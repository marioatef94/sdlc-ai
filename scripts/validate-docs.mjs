import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocsData, renderDocsHtml, validateDocsData } from "./docs-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputRoot = path.join(root, ".docs-dist");
const generatedDataFile = path.join(outputRoot, "data", "poimen-docs.json");
const generatedHtmlFile = path.join(outputRoot, "index.html");
const jsFile = path.join(outputRoot, "assets", "docs.js");
const cssFile = path.join(outputRoot, "assets", "docs.css");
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
if (fs.readFileSync(generatedDataFile, "utf8") !== expectedJson) throw new Error(".docs-dist/data/poimen-docs.json is stale or was edited manually.");
if (html !== expectedHtml) throw new Error(".docs-dist/index.html is stale or was edited manually.");

const sectionOrder = [
  "overview", "installation", "setup-journey", "manage-after-setup", "initialize-repo-knowledge", "init-outputs", "goal",
  "lifecycle", "branch-provisioning", "why-poimen", "cli-reference", "context-strategy", "workspaces", "knowledge-placement", "profiles-roles", "skills-guardrails",
  "workers", "integrations", "state-boundaries", "security", "configuration-files", "vocabulary",
  "supported-agents", "troubleshooting",
];
const main = html.slice(html.indexOf('<main id="main-content"'), html.indexOf("<footer"));
const actualSections = [...main.matchAll(/<section class="[^"]*doc-section[^"]*" id="([^"]+)"/g)].map((match) => match[1]);
const nav = html.slice(html.indexOf('<nav class="left-nav"'), html.indexOf("</nav>"));
const actualNav = [...nav.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
const actualNavGroups = [...nav.matchAll(/<section class="nav-group" data-nav-group="([^"]+)"/g)].map((match) => match[1]);
if (JSON.stringify(actualSections) !== JSON.stringify(sectionOrder)) throw new Error("Main documentation section order is invalid.");
if (JSON.stringify(actualNav) !== JSON.stringify(sectionOrder)) throw new Error("Sidebar and main documentation order differ.");
if (JSON.stringify(actualNavGroups) !== JSON.stringify(["welcome", "get-started", "delivery-lifecycle", "framework", "governance", "reference"])) throw new Error("Sidebar documentation groups are invalid.");
const getStartedStart = nav.indexOf('data-nav-group="get-started"');
const getStarted = nav.slice(getStartedStart, nav.indexOf("</section>", getStartedStart));
if (JSON.stringify([...getStarted.matchAll(/href="#([^"]+)"/g)].map((match) => match[1])) !== JSON.stringify(["installation", "setup-journey", "manage-after-setup"])) throw new Error("Get Started must contain Installation, setup, and post-setup management.");

for (const required of [
  "<main id=\"main-content\"", "<nav class=\"left-nav\"", "<aside class=\"right-toc\"",
  "Customize the documentation", "<h2>Build the CLI, then leave its checkout</h2>", "<h2>Initialize repo knowledge</h2>",
  "Copied to clipboard", "aria-orientation=\"vertical\"", "data-namespace-path", "id=\"vocabulary\"",
  "Human review is final", "View supported AI agents", "<h2>Why Poimen</h2>", "always-loaded context small",
  "Sub-agents (workers)", "Each worker handles one clear responsibility",
  "Try interactive setup", "Browser-only simulation · No files are written", "DEMO ENVIRONMENT",
]) {
  const source = required === "Copied to clipboard" ? js : html;
  if (!source.includes(required)) throw new Error(`Generated documentation is missing required content: ${required}`);
}
if ((html.match(/<h1\b/g) ?? []).length !== 1) throw new Error("Generated HTML must contain exactly one h1.");
const workersStart = html.indexOf('<section class="doc-section subagents-section" id="workers">');
const workersEnd = html.indexOf("</section>", workersStart);
const workersSection = html.slice(workersStart, workersEnd);
if ((workersSection.match(/<table>/g) ?? []).length !== 1 || !workersSection.includes("<th>Worker</th><th>Details</th>")) throw new Error("Sub-agents must use one Worker and Details table.");
for (const technicalContent of ["Phase activation", "Await", "Write mode", "Parallelism", "Adapter compatibility", "Runtime-verified", "Native discovery", "Materialization"]) {
  if (workersSection.includes(technicalContent)) throw new Error(`Sub-agents contains technical presentation content: ${technicalContent}`);
}
if ((html.match(/<details class="setup-step">/g) ?? []).length !== 6) throw new Error("Setup must contain six initially collapsed stages.");
if (/<details class="setup-step"[^>]*open/i.test(html)) throw new Error("Setup stages must be collapsed initially.");
if ((html.match(/data-setup-simulator-open/g) ?? []).length !== 1) throw new Error("Setup simulator must expose exactly one launch control.");
if ((html.match(/class="setup-simulator" data-setup-simulator/g) ?? []).length !== 1) throw new Error("Setup simulator dialog is missing or duplicated.");
if (!html.includes('aria-labelledby="setup-simulator-title" aria-describedby="setup-simulator-description"') || !html.includes('aria-label="Close setup simulation"')) throw new Error("Setup simulator dialog semantics are incomplete.");
if (!html.includes('class="simulation-badge">SIMULATION</span>') || !html.includes("No files are written")) throw new Error("Setup simulator safety labels are incomplete.");
const simulator = current.setupSimulator;
if (JSON.stringify(simulator?.stages?.map((item) => item.title)) !== JSON.stringify(["Namespace", "Workspace", "AI coding agents", "Repos", "Integrations", "Review and apply"])) throw new Error("Setup simulator stages drifted from the setup contract.");
if (simulator.validators?.namespacePattern !== "^[a-z][a-z0-9-]{1,31}$" || simulator.validators?.identifierPattern !== "^[a-z][a-z0-9-]{1,31}$") throw new Error("Setup simulator validators drifted from canonical CLI validation.");
const betaAdapterIds = current.adapters.filter((item) => item.releaseSupport === "beta").map((item) => item.id);
if (JSON.stringify(simulator.agents.map((item) => item.id)) !== JSON.stringify(betaAdapterIds)) throw new Error("Setup simulator agents drifted from beta release-support metadata.");
if (fs.readFileSync(path.join(root, "scripts/docs-lib.mjs"), "utf8").includes("index < 3")) throw new Error("Setup simulator must not infer release support from adapter order.");
if (JSON.stringify(simulator.integrations.map((item) => item.id)) !== JSON.stringify(current.integrations.providers.map((item) => item.id))) throw new Error("Setup simulator integrations drifted from the provider catalog.");
for (const behavior of ["setupDialog.showModal()", "setupLauncher?.focus()", "setupPreviousStage", "aria-multiselectable", "SIMULATED MUTATION PREVIEW", "Setup simulation completed", 'copy.dataset.copy = "poimen setup"']) {
  if (!js.includes(behavior)) throw new Error(`Setup simulator behavior is missing: ${behavior}`);
}
if (/fetch\(|XMLHttpRequest|WebSocket|sendBeacon|analytics/i.test(js)) throw new Error("Documentation JavaScript contains a prohibited network or analytics surface.");
if (!css.includes(".setup-simulator::backdrop") || !css.includes("body.has-modal-open") || !css.includes("prefers-reduced-motion: reduce")) throw new Error("Setup simulator responsive, modal, or reduced-motion styling is incomplete.");
if (!css.includes('--cursor-tech: url("data:image/svg+xml') || !css.includes("cursor: var(--cursor-tech)") || !css.includes("cursor: not-allowed")) throw new Error("Technical interactive cursor styling is missing or incomplete.");
if (css.includes("cursor: pointer")) throw new Error("Native pointer styling bypasses the shared technical cursor.");
if (/<script(?![^>]+src=|[^>]+type="application\/json")/i.test(html) || /<style\b/i.test(html)) throw new Error("Unexpected inline executable asset.");
if (/<(?:script|link)[^>]+(?:src|href)="https?:/i.test(html)) throw new Error("Remote documentation asset detected.");
if (/<native-poimen-|\{\{[^}]+\}\}|With namespace acme/i.test(html)) throw new Error("Unresolved or hardcoded namespace placeholder detected.");
if ((html.match(/id="skills-guardrails"/g) ?? []).length !== 1 || /id="guardrails"|href="#guardrails"/.test(html)) throw new Error("Skills and Guardrails must replace the standalone Guardrails destination exactly once.");
if (!html.includes("Global is the default.")) throw new Error("Default skill and guardrail scope documentation is missing.");
const overviewStart = html.indexOf('<section class="hero doc-section" id="overview">');
const overviewEnd = html.indexOf("</section>", overviewStart);
const overview = html.slice(overviewStart, overviewEnd);
const whyStart = html.indexOf('<section class="doc-section" id="why-poimen">');
const whyEnd = html.indexOf("</section>", whyStart);
const whyPoimen = html.slice(whyStart, whyEnd);
if ((overview.match(/class="button(?: [^"]*)?"/g) ?? []).length !== 2) throw new Error("Overview must contain exactly two button-style actions.");
if (!overview.includes('class="button primary" href="#installation">Get started</a>') || !overview.includes('class="button" href="#lifecycle">See how Poimen works</a>')) throw new Error("Overview primary actions are invalid.");
if (!overview.includes('class="supported-agents-link" href="#supported-agents">View supported AI agents →</a>')) throw new Error("Overview supported-agent contextual link is missing.");
if ((html.match(/id="why-poimen"/g) ?? []).length !== 1 || (whyPoimen.match(/class="why-poimen-card"/g) ?? []).length !== 6) throw new Error("Why Poimen must contain exactly six technical cards.");
if (!whyPoimen.includes("always-loaded context small") || !whyPoimen.includes("loads phase, path, topic, task, integration, or worker context only when required")) throw new Error("Why Poimen context-loading language is incomplete.");
if (overview.includes("Explore commands") || overview.includes("Create skills and guardrails") || overview.includes("Generated directories") || html.includes('class="feature-cta"')) throw new Error("Removed Overview promotion remains rendered.");
if (current.searchIndex.some((entry) => (entry.type === "Guardrail" || entry.title?.replace(/^Workflow contract:\s*/i, "") === "add-guardrail") && entry.location !== "#skills-guardrails")) throw new Error("Skill/guardrail search destinations are stale.");
if (/\$ poimen repo list|id="knowledge-review"|id="adapters"|id="status-vocabulary"|id="glossary"/i.test(html)) throw new Error("Removed documentation UI remains rendered.");
if (current.searchIndex.some((entry) => entry.type === "Provider")) throw new Error("Provider cards remain in the search index.");
if ([...html.matchAll(/<(?:button|a)[^>]*class="[^"]*icon-only[^"]*"[^>]*>/gi)].some((match) => !/aria-label="[^"]+"/i.test(match[0]))) {
  throw new Error("Every icon-only control must have an accessible label.");
}
if (!html.includes('class="docs-icon"') || !html.includes('data-theme-icon="light"') || !html.includes('aria-label="Poimen repository on GitHub"')) {
  throw new Error("Shared theme, GitHub, copy, or security icons are missing.");
}
if (!html.includes('href="https://github.com/marioatef94/sdlc-ai"')) throw new Error("Documentation GitHub link is missing or incorrect.");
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
  if (!html.includes(asset) || !fs.existsSync(path.join(outputRoot, asset))) throw new Error(`Required curated brand asset is missing: ${asset}`);
}
if (html.includes("Logo-Icons")) throw new Error("Generated documentation references the uncurated source asset folder.");
if (!js.includes("ArrowDown") || !js.includes("ArrowUp") || !js.includes("Home") || !js.includes("End") || !js.includes("popstate")) throw new Error("Vertical lifecycle keyboard/history behavior is incomplete.");
if (/[A-Z]:[\\/](?:Users|Windows|Program Files|Grace Code)/i.test(expectedJson + html)) throw new Error("Generated documentation leaks a machine-local path.");
if (/(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*["'][^"']+/i.test(expectedJson + html)) throw new Error("Generated documentation contains secret-like data.");

console.log("Documentation validation passed: deterministic generation, ordered sections, namespace behavior, shared icons, themes, lifecycle accessibility, and public-path safety.");
