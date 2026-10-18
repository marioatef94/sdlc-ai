import { describe, expect, it } from "../test-api.js";
import { groupNativeIntegrations, renderNativeIntegrationSummary } from "../../src/ui/views/integration-summary.js";
import { integrationRows, renderIntegrationsTable, renderIntegrationReviewTable } from "../../src/ui/views/integrations.js";
import { renderCommandBrand, shouldShowCommandBrand } from "../../src/ui/command-brand.js";
import type { FrameworkContext } from "../../src/types/index.js";

const rows = [
  { id: "github", agent: "Claude", status: "pending" },
  { id: "atlassian", agent: "Codex", status: "verified" },
  { id: "github", agent: "Codex", status: "not-configured" },
  { id: "atlassian", agent: "Claude", status: "verified" },
];
function capture(fn: (out: (line: string) => void) => void): string[] {
  const lines: string[] = [];
  fn(line => lines.push(line));
  return lines;
}

describe("consolidated native integration CLI UX", () => {
  it("retains one agent-local fact per connection while grouping by ID", () => {
    expect(groupNativeIntegrations(rows)).toEqual([
      { id: "atlassian", agents: [{ agent: "Claude", status: "verified" }, { agent: "Codex", status: "verified" }], verified: 2, total: 2 },
      { id: "github", agents: [{ agent: "Claude", status: "pending" }, { agent: "Codex", status: "not-configured" }], verified: 0, total: 2 },
    ]);
  });

  it("uses a matrix for a sufficiently wide terminal", () => {
    const lines = capture(out => renderNativeIntegrationSummary(rows, out, { width: 120 }));
    expect(lines.join("\n")).toContain("CLAUDE");
    expect(lines.join("\n")).toContain("CODEX");
    expect(lines.filter(line => /^atlassian\s/.test(line))).toHaveLength(1);
    expect(lines.filter(line => /^github\s/.test(line))).toHaveLength(1);
    expect(lines.join("\n")).toContain("Not configured");
    expect(lines.join("\n")).toContain("1/2 integrations verified for all applicable agents.");
    expect(lines.join("\n")).toContain("poimen integration status");
  });

  it("uses one row per integration at narrow widths or with 4+ agents", () => {
    const narrow = capture(out => renderNativeIntegrationSummary(rows, out, { width: 72 }));
    expect(narrow.join("\n")).toContain("VERIFIED AGENTS");
    expect(narrow.join("\n")).toContain("0/2");
    const more = [...rows, ...["Gemini", "Copilot"].map(agent => ({ id: "github", agent, status: "pending" }))];
    const compact = capture(out => renderNativeIntegrationSummary(more, out, { width: 140 }));
    expect(compact.join("\n")).toContain("VERIFIED AGENTS");
    expect(compact.filter(line => /^github\s/.test(line))).toHaveLength(1);
    expect(compact.join("\n")).toContain("0/4");
  });

  it("does not merge separate logical connections sharing a display name in config", () => {
    const ctx = { adapterCatalog: { "claude-code": { release_support: "beta" }, codex: { release_support: "beta" } } } as unknown as FrameworkContext;
    const project = { integrations: { connections: {
      "github-work": { display_name: "GitHub", allowed_agents: ["claude-code", "codex"], enabled: true, capabilities: ["source-control"] },
      "github-personal": { display_name: "GitHub", allowed_agents: ["claude-code"], enabled: true, capabilities: ["source-control"] },
    } } };
    const local = { integration_readiness: {
      "github-work": { agents: { "claude-code": { status: "verified" }, codex: { status: "pending" } } },
    } };
    expect(integrationRows(ctx, project, local)).toHaveLength(3);
    const dashboard = capture(out => renderIntegrationsTable(ctx, project, local, out));
    expect(dashboard.filter(line => /^GitHub\s/.test(line))).toHaveLength(2);
    expect(dashboard.join("\n")).toContain("GitHub (github-work)");
    expect(dashboard.join("\n")).toContain("GitHub (github-personal)");
    expect(dashboard.join("\n")).toContain("1/2");
    expect(dashboard.join("\n")).toContain("0/1");
    const review = capture(out => renderIntegrationReviewTable(ctx, project, local, out));
    expect(review.filter(line => /^GitHub\s/.test(line))).toHaveLength(2);
  });
  it("keeps an integration visible even with no configured beta agents", () => {
    const ctx = { adapterCatalog: {} } as unknown as FrameworkContext;
    const project = { integrations: { connections: {
      slack: { display_name: "Slack", allowed_agents: [], enabled: true, capabilities: [] },
    } } };
    const lines = capture(out => renderIntegrationsTable(ctx, project, {}, out));
    expect(lines.join("\n")).toContain("Slack");
    expect(lines.join("\n")).toContain("—");
    expect(lines.join("\n")).not.toContain("No integrations selected.");
  });

});

describe("terminal-only branding", () => {
  const base = { isTty: true, env: {}, columns: 100, color: false, unicode: true, platform: "linux" as const };
  it("shows the Poimen wordmark, description and version for human terminal commands", () => {
    const banner = renderCommandBrand(["status"], base).join("\n");
    expect(banner).toContain("poimen");
    expect(banner).toContain("AI-assisted engineering delivery");
    expect(banner).toContain("Workspace readiness and next action");
    expect(banner).toContain("v0.1.0-beta.1");
  });
  it("does not contaminate redirected streams, structured output, or agent-native commands", () => {
    for (const [args, config] of [
      [["status"], { ...base, isTty: false }],
      [["status", "--json"], base],
      [["task", "dashboard", "--format", "json"], base],
      [["lifecycle", "select"], base],
      [["context", "resolve"], base],
      [["--version"], base],
      [["status", "--help"], base],
      [["status"], { ...base, env: { CI: "1" } }],
    ] as const) {
      expect(shouldShowCommandBrand(args, config)).toBe(false);
      expect(renderCommandBrand(args, config)).toEqual([]);
    }
  });
});
