import { describe, expect, it } from "vitest";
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
const expectedSections = [
  "overview", "installation", "setup-journey", "initialize-repo-knowledge", "init-outputs", "goal",
  "lifecycle", "branch-provisioning", "cli-reference", "workspaces", "knowledge-placement", "profiles-roles", "skills-guardrails",
  "workers", "integrations", "state-boundaries", "security", "configuration-files", "vocabulary",
  "troubleshooting", "supported-agents",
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
      "poimen", "poimen setup", "poimen config", "poimen knowledge", "poimen knowledge validate",
      "poimen repo", "poimen repo list", "poimen repo add", "poimen repo update", "poimen integration",
      "poimen integration list", "poimen integration add", "poimen integration remove", "poimen integration status",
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
    const css = fs.readFileSync(path.join(root, "docs/assets/docs.css"), "utf8");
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
    expect(css).toContain(".search-box > .docs-icon");
    expect(css).toContain("padding: 0.7rem 2.75rem 0.7rem 3rem");
    for (const asset of [
      "assets/brand/poimen-favicon.png",
      "assets/brand/poimen-wordmark-on-dark.png",
      "assets/brand/poimen-wordmark-on-light.png",
    ]) {
      expect(html).toContain(asset);
      expect(fs.existsSync(path.join(root, "docs", asset))).toBe(true);
    }
    expect(html).not.toContain("Logo-Icons");
  });

  it("renders the namespace customizer and keeps executable commands agent-neutral", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const js = fs.readFileSync(path.join(root, "docs/assets/docs.js"), "utf8");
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
    expect(installation).toContain("<h2>Installation</h2>");
    expect(installation).toContain("npm install --global .");
    expect(installation).not.toContain("poimen setup</code>");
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
    const css = fs.readFileSync(path.join(root, "docs/assets/docs.css"), "utf8");
    expect(css).toContain("#initialize-repo-knowledge");
    expect(css).toContain(".knowledge-target-grid");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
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

  it("renders the lifecycle introduction before modes and a vertical keyboard explorer", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const lifecycle = section(html, "lifecycle");
    const js = fs.readFileSync(path.join(root, "docs/assets/docs.js"), "utf8");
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
    expect(content).toContain("IGNITE-739");
    expect(content).toContain("konovo-fix-search-icons");
    expect(content).toContain("never fetches, pushes");
    expect(html).toContain("poimen repo update");
    expect(html).toContain("--base-branch");
  });

  it("keeps sidebar and section order identical and removes presentation duplicates", () => {
    const data = buildDocsData(root);
    const html = renderDocsHtml(data);
    const main = html.slice(html.indexOf('<main id="main-content"'), html.indexOf("<footer"));
    const sectionIds = [...main.matchAll(/<section class="[^"]*doc-section[^"]*" id="([^"]+)"/g)].map((match) => match[1]);
    const nav = html.slice(html.indexOf('<nav class="left-nav"'), html.indexOf("</nav>"));
    const navIds = [...nav.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
    expect(sectionIds).toEqual(expectedSections);
    expect(navIds).toEqual(expectedSections);
    expect(sectionIds.indexOf("init-outputs")).toBeLessThan(sectionIds.indexOf("cli-reference"));
    expect(sectionIds.at(-1)).toBe("supported-agents");
    expect(html).not.toContain('id="adapters"');
    expect(section(html, "integrations")).not.toContain("provider-");
    expect(data.searchIndex.some((entry: any) => entry.type === "Provider")).toBe(false);
    expect(html).not.toContain('id="status-vocabulary"');
    expect(html).not.toContain('id="glossary"');
    expect(html).toContain('id="vocabulary"');
  });

  it("highlights scope-aware skill and guardrail authoring in one namespace-aware section", () => {
    const data = buildDocsData(root);
    const html = renderDocsHtml(data);
    const content = section(html, "skills-guardrails");
    expect(html.match(/id="skills-guardrails"/g)).toHaveLength(1);
    expect(html).not.toMatch(/id="guardrails"|href="#guardrails"/);
    expect(section(html, "overview")).toContain('class="feature-cta" href="#skills-guardrails"');
    expect(section(html, "overview")).toContain("Create skills and guardrails");
    expect(content).toContain("Framework extension");
    expect(content).toContain("<h2>Skills and guardrails</h2>");
    expect(content).toContain("Global is the default.");
    expect(content).toContain("not machine-wide configuration");
    expect(content).toContain("Skills define reusable agent behavior or workflows");
    expect(content).toContain("Guardrails constrain behavior and authority");
    expect(content).toContain("Catalog declarations document intent; they do not prove technical enforcement");
    expect(content).toContain('data-namespace-path="-project/skills"');
    expect(content).toContain('data-namespace-path="-project/guardrails.md"');
    expect(content).toContain('data-namespace-command="add-skill"');
    expect(content).toContain('data-namespace-command="add-guardrail"');
    expect(content).toContain("/poimen-add-guardrail --scope project");
    expect(content).not.toContain("/poimen-add-guard ");
    for (const item of data.searchIndex.filter((entry: any) => entry.type === "Guardrail" || ["add-skill", "add-guardrail"].includes(entry.title.replace(/^Workflow contract:\s*/i, "")))) {
      expect(item.location).toBe("#skills-guardrails");
    }
  });

  it("ships exact clipboard, state-boundary, agent-table, responsive, and contrast contracts", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const js = fs.readFileSync(path.join(root, "docs/assets/docs.js"), "utf8");
    const css = fs.readFileSync(path.join(root, "docs/assets/docs.css"), "utf8");
    expect(js).toContain('"Copied to clipboard"');
    expect(js).toContain("1600");
    expect(js).toContain("Select the command text manually");
    expect(section(html, "state-boundaries")).toContain("data-namespace-path");
    const agents = section(html, "supported-agents");
    expect(agents).toContain("<th>Agent</th><th>Native prefix</th><th>Command</th>");
    for (const removed of ["Goal command", "Tasks command", "Lifecycle parity", "Materializer", "Runtime-validation"]) expect(agents).not.toContain(removed);
    expect(agents).toContain("does not prove the agent is installed, authenticated, or verified");
    expect(css).toContain("@media (max-width: 860px)");
    expect(css).toContain("@media (max-width: 640px)");
    expect(css).toContain("prefers-reduced-motion: reduce");
    for (const [foreground, background] of [["#f1f0eb", "#071018"], ["#a7b6c3", "#071018"], ["#14212b", "#f5f7f8"], ["#506574", "#f5f7f8"]]) {
      expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
