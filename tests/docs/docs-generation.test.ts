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
  it("is deterministic and validates against executable and catalog sources", () => {
    const first = buildDocsData(root);
    const second = buildDocsData(root);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(validateDocsData(root, first)).toBe(true);
    expect(first.commands.map((entry: any) => entry.id)).toEqual([
      "poimen",
      "poimen setup",
      "poimen config",
      "poimen knowledge",
      "poimen knowledge validate",
      "poimen repo",
      "poimen repo list",
      "poimen repo add",
      "poimen integration",
      "poimen integration list",
      "poimen integration add",
      "poimen integration remove",
      "poimen integration status",
    ]);
    const config = first.commands.find((entry: any) => entry.id === "poimen config");
    expect(config.options.find((option: any) => option.flags === "--namespace <id>").default)
      .toBeUndefined();
    expect(config.options.find((option: any) => option.flags === "--agent <agent-id>").repeatable)
      .toBe(true);
  });

  it("fails duplicate IDs, missing contracts, invalid commands, and invented invocations", () => {
    expect(() => assertUniqueIds([{ id: "same" }, { id: "same" }], "fixture"))
      .toThrow(/Duplicate fixture ID/);
    expect(() => assertReferencedFile(root, "fixture.yaml", ".poimen/workers/missing.md"))
      .toThrow(/Missing referenced contract/);
    expect(() => validateNamespaceTemplate("/poimen-requirements", "fixture-adapter.yaml"))
      .toThrow(/namespace placeholder/);

    const data = buildDocsData(root);
    data.commands[0].syntax = "poimen invented";
    expect(() => validateDocsData(root, data)).toThrow(/conflict with src\/cli\.ts/);
  });

  it("escapes untrusted content and emits no local paths or secret-like values", () => {
    expect(escapeHtml("<img src=x onerror=alert(1)>"))
      .toBe("&lt;img src=x onerror=alert(1)&gt;");
    const serialized = JSON.stringify(buildDocsData(root));
    expect(serialized).not.toMatch(/[A-Z]:[\\/](?:Users|Windows|Program Files|Grace Code)/i);
    expect(serialized).not.toMatch(/api[_-]?key\s*[:=]\s*["'][^"']+/i);
  });

  it("keeps lifecycle order manual and human review final", () => {
    const data = buildDocsData(root);
    expect(data.lifecycle.map((phase: any) => phase.id)).toEqual([
      "requirements", "analysis", "clarification", "plan",
      "implementation", "testing", "review", "human-review",
    ]);
    expect(data.lifecycle.every((phase: any) => phase.automatic === false)).toBe(true);
    expect(data.product.humanReviewFinal).toBe(true);
  });

  it("renders accessible no-JavaScript content and strict static security", () => {
    const html = renderDocsHtml(buildDocsData(root));
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('<a class="skip-link" href="#main-content">');
    expect(html).toContain('<main id="main-content"');
    expect(html).toContain('<nav class="left-nav"');
    expect(html).toContain('<aside class="right-toc"');
    expect(html).toContain("<dialog");
    expect(html).toContain("No commands are executed.");
    expect(html).toContain("frame-ancestors 'none'");
    expect(html).not.toMatch(/<style\b/);
    expect(html).not.toMatch(/<script(?![^>]+src=|[^>]+type="application\/json")/);
  });

  it("keeps internal links, IDs, local assets, and external-link protections valid", () => {
    const html = renderDocsHtml(buildDocsData(root));
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    const idSet = new Set(ids);
    for (const match of html.matchAll(/href="#([^"]+)"/g)) expect(idSet.has(match[1])).toBe(true);
    for (const match of html.matchAll(/(?:href|src)="(assets\/[^"]+)"/g)) {
      expect(fs.existsSync(path.join(root, "docs", match[1]))).toBe(true);
    }
    for (const match of html.matchAll(/<a[^>]+target="_blank"[^>]*>/g)) {
      expect(match[0]).toContain('rel="noopener noreferrer"');
    }
    expect(html).not.toMatch(/<(?:script|link)[^>]+(?:src|href)="https?:/i);
  });

  it("meets WCAG AA contrast for primary and muted text in both themes", () => {
    const pairs = [
      ["#f1f0eb", "#071018"], ["#a7b6c3", "#071018"],
      ["#54d6f2", "#071018"], ["#6da8ff", "#071018"],
      ["#a98cff", "#071018"], ["#58d79d", "#071018"],
      ["#ffc46b", "#071018"], ["#ff7b88", "#071018"],
      ["#14212b", "#f5f7f8"], ["#506574", "#f5f7f8"],
      ["#006f89", "#f5f7f8"], ["#275fd2", "#f5f7f8"],
      ["#6546bc", "#f5f7f8"], ["#087c4d", "#f5f7f8"],
      ["#8c5b00", "#f5f7f8"], ["#b52e3c", "#f5f7f8"],
    ];
    for (const [foreground, background] of pairs) {
      expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("ships keyboard, history, theme, responsive, and reduced-motion interaction contracts", () => {
    const js = fs.readFileSync(path.join(root, "docs/assets/docs.js"), "utf8");
    const css = fs.readFileSync(path.join(root, "docs/assets/docs.css"), "utf8");
    for (const behavior of [
      "ctrlKey", "ArrowDown", "ArrowUp", "pushState", "popstate",
      "showModal", "clipboard.writeText", "data-phase", "is-open",
    ]) expect(js).toContain(behavior);
    expect(js).not.toMatch(/(?:^|[^\w.])(?:eval|exec|spawn)\s*\(/);
    expect(js).not.toContain("innerHTML");
    expect(css).toContain("@media (max-width: 860px)");
    expect(css).toContain("@media (max-width: 640px)");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("min-height: 44px");
  });
});
