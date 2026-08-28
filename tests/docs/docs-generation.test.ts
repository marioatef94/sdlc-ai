import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertReferencedFile,
  assertUniqueIds,
  buildDocsData,
  escapeHtml,
  renderDocsHtml,
  validateDocsData,
  validateNamespaceTemplate,
} from "../../scripts/docs-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const docsAssets = path.join(root, "docs-src", "assets");
const brandAssets = path.join(root, ".github", "assets", "brand");
const expectedSections = [
  "overview", "installation", "setup-journey", "manage-after-setup", "initialize-repo-knowledge", "init-outputs", "goal",
  "lifecycle", "branch-provisioning", "why-poimen", "cli-reference", "context-strategy", "workspaces", "knowledge-placement", "profiles-roles", "skills-guardrails",
  "workers", "integrations", "state-boundaries", "security", "configuration-files", "vocabulary",
  "supported-agents", "troubleshooting",
];

function section(html: string, id: string): string {
  const start = html.lastIndexOf("<section", html.indexOf(`id="${id}"`));
  const next = html.indexOf("<section", start + 20);
  return html.slice(start, next < 0 ? html.indexOf("<footer", start) : next);
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const channels = hex.match(/[a-f\d]{2}/gi)!.map((value) => Number.parseInt(value, 16) / 255)
      .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("generated documentation", () => {
  it("is deterministic and validates against executable sources", () => {
    const first = buildDocsData(root);
    const second = buildDocsData(root);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(renderDocsHtml(first)).toBe(renderDocsHtml(second));
    expect(validateDocsData(root, first)).toBe(true);
    expect(first.commands.map((entry: any) => entry.id)).toEqual([
      "poimen", "poimen setup", "poimen status", "poimen config", "poimen config validate",
      "poimen agent", "poimen agent list", "poimen agent add", "poimen agent remove", "poimen agent status", "poimen agent verify",
      "poimen knowledge", "poimen knowledge validate", "poimen knowledge status", "poimen knowledge refresh",
      "poimen context", "poimen context resolve", "poimen context phase-start", "poimen context phase-end",
      "poimen repo", "poimen repo list", "poimen repo add", "poimen repo update", "poimen repo enable", "poimen repo disable", "poimen repo remove", "poimen integration",
      "poimen integration list", "poimen integration add", "poimen integration remove", "poimen integration status", "poimen integration enable", "poimen integration disable",
      "poimen model", "poimen model list", "poimen model set", "poimen model remove",
      "poimen profile", "poimen profile list", "poimen profile recommend", "poimen profile enable", "poimen profile disable",
      "poimen skill", "poimen skill add", "poimen skill list", "poimen skill remove",
      "poimen approve",
    ]);
  });

  it("fails duplicate IDs, missing contracts, invalid commands, and invented invocations", () => {
    expect(() => assertUniqueIds([{ id: "same" }, { id: "same" }], "fixture")).toThrow(/Duplicate fixture ID/);
    expect(() => assertReferencedFile(root, "fixture.yaml", ".poimen/workers/missing.md")).toThrow(/Missing referenced contract/);
    expect(() => validateNamespaceTemplate("/poimen-requirements", "fixture-adapter.yaml")).toThrow(/namespace placeholder/);
    const data = buildDocsData(root);
    data.commands[0].syntax = "poimen invented";
    expect(() => validateDocsData(root, data)).toThrow(/conflict with src\/cli\.ts/);
  });

  it("escapes untrusted content and preserves static security", () => {
    expect(escapeHtml("<img src=x onerror=alert(1)>")).toBe("&lt;img src=x onerror=alert(1)&gt;");
    const data = buildDocsData(root);
    const serialized = JSON.stringify(data);
    const html = renderDocsHtml(data);
    expect(serialized).not.toMatch(/[A-Z]:[\\/](?:Users|Windows|Program Files|Grace Code)/i);
    expect(serialized).not.toMatch(/api[_-]?key\s*[:=]\s*["'][^"']+/i);
    expect(html).toContain("frame-ancestors 'none'");
    expect(html).not.toMatch(/<style\b|<(?:script|link)[^>]+(?:src|href)="https?:/i);
    expect(html).not.toMatch(/<script(?![^>]+src=|[^>]+type="application\/json")/);
  });

  it("keeps lifecycle order and final human authority", () => {
    const data = buildDocsData(root);
    expect(data.lifecycle.map((phase: any) => phase.id)).toEqual([
      "requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "review", "human-review",
    ]);
    expect(data.lifecycle.slice(0, -1).every((phase: any) => phase.automatic === "conditional-auto")).toBe(true);
    expect(data.lifecycle.at(-1).automatic).toBe(false);
    expect(data.lifecycle.some((phase: any) => phase.id === "goal")).toBe(false);
  });

  it("uses one accessible shared inline SVG icon system and two real themes", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const css = fs.readFileSync(path.join(docsAssets, "docs.css"), "utf8");
    expect(html).toContain('class="docs-icon"');
    expect(html).toContain('data-theme-icon="light"');
    expect(html).toContain('aria-label="Poimen repository on GitHub"');
    expect(html).toMatch(/class="search-box"><svg class="docs-icon"/);
    expect(html).toMatch(/data-search-close[^>]*aria-label="Close search">\s*<svg class="docs-icon"/);
    expect(html).toContain("data-copy-icon");
    expect(section(html, "security")).toContain("shieldCheck".replace("shieldCheck", "docs-icon"));
    const iconOnly = [...html.matchAll(/<(?:button|a)[^>]*class="[^"]*icon-only[^"]*"[^>]*>/g)];
    expect(iconOnly.length).toBeGreaterThan(3);
    expect(iconOnly.every((match) => /aria-label="[^"]+"/.test(match[0]))).toBe(true);
    expect(css).toContain('[data-theme="light"]');
    expect(css).toContain("--bg: #071018");
    expect(css).toContain("--bg: #f5f7f8");
    expect(css).toContain(".docs-icon");
    expect(css).toMatch(/\.check-list li\s*\{[^}]*grid-template-columns: 1\.15rem minmax\(0, 1fr\);[^}]*gap: 0\.7rem;/s);
    expect(css).toContain(".search-box > .docs-icon");
    expect(css).toMatch(/\.search-box\s*\{[^}]*display: grid;[^}]*align-items: center;/s);
    expect(css).toMatch(/\.search-box > \.docs-icon\s*\{[^}]*grid-area: 1 \/ 1;[^}]*align-self: center;[^}]*margin-inline-start: 1rem;/s);
    expect(css).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.search-box > \.docs-icon\s*\{[^}]*margin-inline-start: 0\.875rem;/);
    expect(css).toContain("padding: 0.7rem 2.75rem 0.7rem 3rem");
    expect(css).toContain("--cursor-tech: url(\"data:image/svg+xml");
    expect(css).toContain("cursor: var(--cursor-tech)");
    expect(css).toContain('[role="button"]:not([aria-disabled="true"])');
    expect(css).toContain("cursor: not-allowed");
    expect(css).not.toContain("cursor: pointer");
    for (const asset of [
      "assets/brand/poimen-favicon.png",
      "assets/brand/poimen-wordmark-on-dark.png",
      "assets/brand/poimen-wordmark-on-light.png",
    ]) {
      expect(html).toContain(asset);
      expect(fs.existsSync(path.join(brandAssets, path.basename(asset)))).toBe(true);
    }
    expect(html).not.toContain("Logo-Icons");
  });

  it("renders the namespace customizer and keeps executable commands agent-neutral", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const js = fs.readFileSync(path.join(docsAssets, "docs.js"), "utf8");
    expect(section(html, "overview")).toContain("Customize the documentation");
    expect(html).not.toContain("$ poimen repo list");
    expect(html).toContain('data-namespace-command="goal"');
    expect(html).toContain('data-namespace-path="-project"');
    expect(html).toContain('data-namespace-pattern');
    expect(js).toContain("poimen-docs-namespace");
    expect(js).toContain("The executable remains");
    expect(js).toContain("localStorage.setItem");
    expect(js).not.toContain("`${namespace} setup");
  });

  it("separates installation, setup, initialization, and Goal content", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const installation = section(html, "installation");
    const setup = section(html, "setup-journey");
    const initialization = section(html, "initialize-repo-knowledge");
    const goal = section(html, "goal");
    expect(installation).toContain("<h2>Build the CLI, then leave its checkout</h2>");
    expect(installation).toContain("npm link");
    expect(installation).toContain("cd /path/to/your-project");
    expect(installation).toContain("poimen setup --dry-run");
    expect(setup.match(/<details class="setup-step">/g)).toHaveLength(6);
    expect(setup).not.toMatch(/<details class="setup-step"[^>]*open/);
    expect(initialization).toContain("<h2>Initialize repo knowledge</h2>");
    expect(initialization).toContain("/poimen-init --here --scan full");
    expect(initialization).toContain("Standalone vs workspace or monorepo");
    expect(initialization).toContain("Scan the current repository");
    expect(initialization).toContain("Select a registered repository");
    expect(initialization).toContain("/poimen-init repo --id api-service --scan full");
    expect(initialization).toContain("The ID must match a repository registered in the workspace");
    expect(initialization).toContain('aria-label="Initialize repository target forms"');
    const css = fs.readFileSync(path.join(docsAssets, "docs.css"), "utf8");
    expect(css).toContain(".knowledge-target-grid");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(css).toContain("grid-template-columns: 1rem minmax(0, 1fr) 40px");
    expect(css).toContain("@media (max-width: 1500px)");
    expect(initialization).toContain("Scan modes and options");
    expect(initialization).toContain("Required · no default");
    expect(initialization).toContain('aria-label="Initialize repository knowledge scan modes and options"');
    for (const mode of ["full", "business", "technical", "feature", "changed", "paths"]) {
      expect(initialization).toContain(`<td><code>${mode}</code></td>`);
      expect(fs.readFileSync(path.join(root, "framework/workflows/init.md"), "utf8")).toContain(`| \`${mode}\` |`);
    }
    expect(initialization).toContain("--feature &lt;name&gt; (required)");
    expect(initialization).toContain("--path &lt;path&gt; (required, repeatable)");
    expect(initialization).toContain("repo --id &lt;repo-id&gt;");
    expect(initialization).toContain("Approve knowledge");
    expect(initialization).toContain("Review later");
    expect(initialization).toContain("Request revisions");
    expect(html).not.toContain('id="knowledge-review"');
    expect(goal).toContain('/poimen-goal &quot;fix the parser regression&quot;');
    for (const adapter of buildDocsData(root).adapters) expect(goal).not.toContain(adapter.product);
  });

  it("states the deterministic federated context runtime and its honest enforcement boundary", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const placement = section(html, "knowledge-placement");
    expect(html).toContain("Poimen uses deterministic index-first context selection and records task-scoped context decisions.");
    expect(placement).toContain("reference-only");
    expect(placement).toContain("Implemented");
    expect(placement).toContain("Agent-guided");
    expect(placement).toContain("Adapter-dependent");
    expect(placement).toContain("Not yet proven");
  });

  it("documents scan scope, context strategy, and execution mode as three independent controls", () => {
    const strategy = section(renderDocsHtml(buildDocsData(root)), "context-strategy");
    expect(strategy).toContain("Knowledge Scan Scope vs Context Strategy vs Execution Mode");
    for (const label of ["Knowledge scan scope", "Context strategy", "Execution mode"]) expect(strategy).toContain(label);
    expect(strategy).toContain("--scan full</code> is not a context strategy");
    expect(strategy).toContain("/poimen-init --here --scan full");
    expect(strategy).toContain("$poimen-init --here --scan full");
    expect(strategy).not.toContain("<code>poimen init --here");
    expect(strategy).toContain("poimen config --context-strategy knowledge-aware");
    expect(strategy).toContain("poimen config --context-strategy cost-optimized");
    expect(strategy.match(/class="command-prompt"/g)).toHaveLength(4);
    expect(strategy).toContain("Controls how much optional project knowledge Poimen loads during lifecycle work.");
    expect(strategy).toContain("project.yaml</code> → <code>context.mode");
    expect(strategy).toContain("Neither strategy weakens mandatory guardrails");
  });

  it("generates an accessible browser-only setup simulator from canonical setup sources", () => {
    const data = buildDocsData(root);
    const html = renderDocsHtml(data);
    const setup = section(html, "setup-journey");
    const js = fs.readFileSync(path.join(docsAssets, "docs.js"), "utf8");
    const css = fs.readFileSync(path.join(docsAssets, "docs.css"), "utf8");
    expect(setup).toContain("data-setup-simulator-open>Try interactive setup</button>");
    expect(setup).toContain("Browser-only simulation · No files are written");
    expect(setup.match(/<details class="setup-step">/g)).toHaveLength(6);
    expect(html).toContain('class="setup-simulator" data-setup-simulator aria-labelledby="setup-simulator-title" aria-describedby="setup-simulator-description"');
    expect(html).toContain('class="simulation-badge">SIMULATION</span>');
    expect(html).toContain("No files are written");
    expect(html).toContain('aria-label="Close setup simulation"');
    expect(html).toContain("DEMO ENVIRONMENT");
    expect(data.setupSimulator.stages.map((item: any) => item.title)).toEqual([
      "Namespace", "Workspace", "AI coding agents", "Repos", "Integrations", "Review and apply",
    ]);
    expect(data.setupSimulator.validators.namespacePattern).toBe("^[a-z][a-z0-9-]{1,31}$");
    expect(data.setupSimulator.validators.identifierPattern).toBe("^[a-z][a-z0-9-]{1,31}$");
    expect(data.setupSimulator.validators.reservedNamespaces).toContain("codex");
    expect(data.setupSimulator.agents.map((item: any) => item.id).sort()).toEqual(["claude-code", "codex", "gemini-cli"]);
    expect(data.adapters.every((item: any) => item.releaseSupport === "beta")).toBe(true);
    expect(JSON.stringify(data)).not.toContain("antigravity-cli");
    expect(JSON.stringify(data)).not.toContain("github-copilot");
    expect(data.setupSimulator.integrations.map((item: any) => item.id)).toEqual(data.integrations.providers.map((item: any) => item.id));
    expect(data.setupSimulator.repoTypes.map((item: any) => item.value)).toEqual([
      "service", "api-gateway", "web-application", "mobile-application", "desktop-application", "cli-tooling",
      "library", "infrastructure", "design-system", "documentation", "monolith", "unspecified",
    ]);
    for (const source of ["src/commands/setup-command.ts", "src/framework/namespace.ts", "src/config/scope.ts", "framework/adapters/catalog.yaml"]) {
      expect(data.setupSimulator.sources).toContain(source);
    }
    expect(js).toContain('setupDialog.showModal()');
    expect(js).toContain('setupLauncher?.focus()');
    expect(js).toContain('document.body.classList.add("has-modal-open")');
    expect(js).toContain('document.body.classList.remove("has-modal-open")');
    expect(js).toContain('event.ctrlKey && event.key.toLocaleLowerCase("en-US") === "c"');
    expect(js).toContain('event.key === "Escape"');
    expect(js).toContain('["ArrowDown", "ArrowUp", " ", "Enter"]');
    expect(js).toContain('aria-multiselectable');
    expect(js).toContain('value !== answers.mode');
    expect(js).toContain('answers.addRepo = false');
    expect(js).toContain('label: "Repo path (demo value; not inspected)"');
    expect(js).toContain('label: "Display name"');
    expect(js).toContain('label: "Select the knowledge placement"');
    expect(js).toContain('label: "Enable this repo"');
    expect(js).toContain('label: "Base branch"');
    expect(js).toContain('SIMULATED MUTATION PREVIEW');
    expect(js).toContain('✓ Setup simulation completed');
    expect(js).toContain('No project files were written. Run the following inside your repository:');
    expect(js).toContain('copy.dataset.copy = "poimen setup"');
    expect(js).toContain('Restart simulation');
    expect(js).not.toMatch(/fetch\(|XMLHttpRequest|WebSocket|sendBeacon|analytics/i);
    expect(css).toContain(".setup-simulator::backdrop");
    expect(css).toContain("body.has-modal-open");
    expect(css).toContain("@media (max-width: 860px)");
    expect(css).toContain("@media (max-width: 640px)");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });

  it("renders the lifecycle introduction before modes and a vertical keyboard explorer", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const lifecycle = section(html, "lifecycle");
    const js = fs.readFileSync(path.join(docsAssets, "docs.js"), "utf8");
    expect(lifecycle).toContain("The Poimen delivery lifecycle");
    expect(lifecycle.indexOf("Poimen moves a software change")).toBeLessThan(lifecycle.indexOf("Manual mode is the default"));
    expect(lifecycle).toContain("Default mode");
    expect(lifecycle).toContain("Manual <span>Human-led</span>");
    expect(lifecycle).toContain("Explicit opt-in");
    expect(lifecycle).toContain("Auto <span>Policy-constrained</span>");
    expect(lifecycle).toContain('/poimen-requirements --mode auto &quot;&lt;request&gt;&quot;');
    expect(lifecycle).toContain('aria-label="Example Auto Mode CLI progress"');
    expect(lifecycle).toContain("Auto Mode progress — running");
    expect(lifecycle).toContain('class="is-done">Requirements');
    expect(lifecycle).toContain('aria-orientation="vertical"');
    for (const key of ["ArrowDown", "ArrowUp", "Home", "End", "Enter", "popstate", "pushState"]) expect(js).toContain(key);
    expect(lifecycle.indexOf("Requirements")).toBeLessThan(lifecycle.indexOf("Human review"));
  });

  it("documents local-only Requirements branch provisioning", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const content = section(html, "branch-provisioning");
    expect(content).toContain("EXAMPLE-42");
    expect(content).toContain('data-namespace-branch="fix-search-icons"');
    expect(content).toContain("poimen-fix-search-icons");
    expect(content).not.toContain("acme-fix-search-icons");
    expect(fs.readFileSync(path.join(docsAssets, "docs.js"), "utf8")).toContain("data-namespace-branch");
    expect(content).toContain("Uncommitted changes need your decision");
    expect(content).toContain("Pressing Enter never selects a default");
    expect(content).toContain("Use an isolated worktree");
    expect(content).toContain("even in Auto Mode");
    expect(content).toContain("route every later phase to that same worktree");
    expect(content).toContain("git worktree list");
    expect(content).toContain("never auto-stashes, commits, resets, cleans, discards, fetches, pulls, pushes");
    expect(html).toContain("poimen repo update");
    expect(html).toContain("--base-branch");
  });

  it("documents every worker in one approachable two-column Sub-agents table", () => {
    const data = buildDocsData(root);
    const html = renderDocsHtml(data);
    const workers = section(html, "workers");
    expect(html.indexOf('id="workers"')).toBeGreaterThan(html.indexOf('id="skills-guardrails"'));
    expect(workers).toContain("Sub-agents (workers)");
    expect(workers).toContain("Each worker handles one clear responsibility");
    expect(workers.match(/<table>/g)).toHaveLength(1);
    expect(workers).toContain("<th>Worker</th><th>Details</th>");
    for (const worker of data.workers) expect(workers.match(new RegExp(`<tr><td><code>${worker.id}</code>`, "g"))).toHaveLength(1);
    for (const legacy of ["atlassian-context-agent", "github-repo-agent", "aws-evidence-agent", "figma-design-agent", "playwright-test-agent"]) expect(workers).not.toContain(legacy);
    for (const technicalContent of ["Phase activation", "Await", "Write mode", "Parallelism", "Adapter compatibility", "Runtime-verified", "Native discovery", "Materialization"]) expect(workers).not.toContain(technicalContent);
  });

  it("documents identity-aware task storage and the workspace portability trade-off", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const workspaces = section(html, "workspaces");
    expect(workspaces).toContain('data-namespace-path="-project/tasks"');
    expect(workspaces).toContain('data-namespace-path="-local/tasks"');
    expect(workspaces).toContain("complete task directory");
    expect(workspaces).toContain("No tracked task index or completion summary");
    expect(workspaces).toContain("Workspace task history is machine-local");
    expect(workspaces).toContain("Run Requirements from the workspace control repo");
    expect(workspaces).toContain("ignored without migration or deletion");
  });

  it("keeps sidebar and section order identical and removes presentation duplicates", () => {
    const data = buildDocsData(root);
    const html = renderDocsHtml(data);
    const main = html.slice(html.indexOf('<main id="main-content"'), html.indexOf("<footer"));
    const sectionIds = [...main.matchAll(/<section class="[^"]*doc-section[^"]*" id="([^"]+)"/g)].map((match) => match[1]);
    const nav = html.slice(html.indexOf('<nav class="left-nav"'), html.indexOf("</nav>"));
    const navIds = [...nav.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
    const navGroups = [...nav.matchAll(/<section class="nav-group" data-nav-group="([^"]+)"/g)].map((match) => match[1]);
    expect(sectionIds).toEqual(expectedSections);
    expect(navIds).toEqual(expectedSections);
    expect(navGroups).toEqual(["welcome", "get-started", "delivery-lifecycle", "framework", "governance", "reference"]);
    const getStartedStart = nav.indexOf('data-nav-group="get-started"');
    const getStarted = nav.slice(getStartedStart, nav.indexOf("</section>", getStartedStart));
    expect([...getStarted.matchAll(/href="#([^"]+)"/g)].map((match) => match[1])).toEqual(["installation", "setup-journey", "manage-after-setup"]);
    expect(getStarted).toContain(">Get Started</h3>");
    expect(sectionIds.indexOf("init-outputs")).toBeLessThan(sectionIds.indexOf("cli-reference"));
    expect(sectionIds.indexOf("supported-agents")).toBe(sectionIds.length - 2);
    expect(sectionIds.at(-1)).toBe("troubleshooting");
    expect(navIds.at(-1)).toBe("troubleshooting");
    expect(html).not.toContain('id="adapters"');
    expect(section(html, "integrations")).not.toContain("provider-");
    expect(data.searchIndex.some((entry: any) => entry.type === "Provider")).toBe(false);
    expect(html).not.toContain('id="status-vocabulary"');
    expect(html).not.toContain('id="glossary"');
    expect(html).toContain('id="vocabulary"');
  });

  it("groups post-setup commands into accurate accessible category tables", () => {
    const document = renderDocsHtml(buildDocsData(root));
    const start = document.indexOf('<section class="doc-section" id="manage-after-setup">');
    const end = document.indexOf('<section class="doc-section"', start + 1);
    const html = document.slice(start, end);
    for (const category of [
      "configuration-management", "repo-management", "agent-management",
      "integration-management", "model-management", "profile-management",
      "extension-authoring", "configuration-troubleshooting",
    ]) expect(html).toContain(`id="${category}"`);
    for (const command of [
      "poimen repo add", "poimen repo update &lt;repo-id&gt;", "poimen repo remove &lt;repo-id&gt;",
      "poimen agent verify [agent-id]", "poimen integration add [integration-id]",
      "poimen model set [agent-id] [capability] [model]",
      "poimen profile enable &lt;profile-id&gt;", "poimen config validate --json",
    ]) expect(html).toContain(command);
    expect(html).toContain("Check readiness");
    expect(html).toContain("Initialize repository knowledge once");
    expect(html).toContain("Start the first task");
    expect(html).not.toContain("Task command cards");
    expect((html.match(/class="table-region management-command-table"/g) ?? []).length).toBe(7);
    expect((html.match(/aria-label="Copy poimen repo add to clipboard"/g) ?? []).length).toBe(1);
  });

  it("keeps the overview technical and explains the integrated design after task branches", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const overview = section(html, "overview");
    const why = section(html, "why-poimen");
    expect(overview.match(/class="button(?: [^"]*)?"/g)).toHaveLength(2);
    expect(overview).toContain('class="button primary" href="#installation">Get started</a>');
    expect(overview).toContain('class="button" href="#lifecycle">See how Poimen works</a>');
    expect(overview).toContain('class="supported-agents-link" href="#supported-agents">View supported AI agents →</a>');
    expect(overview).not.toMatch(/supported-agents-link[^>]*button|button[^>]*supported-agents-link/);
    expect(overview).not.toContain("Explore commands");
    expect(overview).not.toContain("Create skills and guardrails");
    expect(overview).not.toContain("Generated directories");
    expect(why.match(/class="why-poimen-card"/g)).toHaveLength(6);
    expect(why).toContain("always-loaded context small");
    expect(why).toContain("loads phase, path, topic, task, integration, or worker context only when required");
    expect(why).not.toMatch(/native (?:model|provider) feature|guaranteed? (?:token|cost) (?:saving|reduction)/i);
    expect(why).toContain('href="#skills-guardrails">Explore skills and guardrails →</a>');
  });

  it("highlights scope-aware skill and guardrail authoring in one namespace-aware section", () => {
    const data = buildDocsData(root);
    const html = renderDocsHtml(data);
    const content = section(html, "skills-guardrails");
    expect(html.match(/id="skills-guardrails"/g)).toHaveLength(1);
    expect(html).not.toMatch(/id="guardrails"|href="#guardrails"/);
    expect(content).toContain("Framework extension");
    expect(content).toContain("<h2>Skills and guardrails</h2>");
    expect(content).toContain("Global is the default.");
    expect(content).toContain("not machine-wide config");
    expect(content).toContain("Skills define reusable agent behavior or workflows");
    expect(content).toContain("Guardrails constrain behavior and authority");
    expect(content).toContain("Catalog declarations document intent; they do not prove technical enforcement");
    expect(content).toContain('data-namespace-path="-project/skills"');
    expect(content).toContain('data-namespace-path="-project/guardrails.md"');
    expect(content).toContain('data-namespace-command="add-guardrail"');
    expect(content).toContain("/poimen-add-guardrail --scope project");
    expect(content).not.toContain("/poimen-add-guard ");
    expect(content).toContain("poimen skill add");
    expect(content).toContain("poimen skill list");
    expect(content).toContain("poimen skill remove");
    expect(content).toContain("neither Global nor Project is a silent default");
    expect(content).toContain("POIMEN_HOME");
    for (const item of data.searchIndex.filter((entry: any) => entry.type === "Guardrail" || entry.title.replace(/^Workflow contract:\s*/i, "") === "add-guardrail")) {
      expect(item.location).toBe("#skills-guardrails");
    }
  });

  it("does not advertise the retired /poimen-add-skill agent workflow as supported (D-060)", () => {
    const data = buildDocsData(root);
    const html = renderDocsHtml(data);
    expect(html).not.toContain("/poimen-add-skill");
    expect(html).not.toContain("$poimen-add-skill");
    expect(html).not.toContain('data-namespace-command="add-skill"');
    expect(data.workflows.some((w: any) => w.id === "add-skill")).toBe(false);
    expect(data.searchIndex.some((entry: any) => entry.id === "Workflow:add-skill")).toBe(false);
  });

  it("ships exact clipboard, state-boundary, agent-table, responsive, and contrast contracts", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const js = fs.readFileSync(path.join(docsAssets, "docs.js"), "utf8");
    const css = fs.readFileSync(path.join(docsAssets, "docs.css"), "utf8");
    expect(js).toContain('"Copied to clipboard"');
    expect(js).toContain("1600");
    expect(js).toContain("Select the command text manually");
    expect(section(html, "state-boundaries")).toContain("data-namespace-path");
    const agents = section(html, "supported-agents");
    expect(agents).toContain("<th>Agent</th><th>Release support</th><th>Materializer</th><th>Native prefix</th><th>AI coding-agent command</th>");
    for (const removed of ["Goal command", "Tasks command", "Lifecycle parity", "Runtime-validation"]) expect(agents).not.toContain(removed);
    expect(agents).toContain("does not prove local installation, authentication, availability, or native runtime verification");
    expect(css).toContain("@media (max-width: 860px)");
    expect(css).toContain("@media (max-width: 640px)");
    expect(css).toContain("prefers-reduced-motion: reduce");
    for (const [foreground, background] of [["#f1f0eb", "#071018"], ["#a7b6c3", "#071018"], ["#14212b", "#f5f7f8"], ["#506574", "#f5f7f8"]]) {
      expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
