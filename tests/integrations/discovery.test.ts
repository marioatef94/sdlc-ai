import { describe, expect, it } from "../test-api.js";
import {
  discoverMcpConnections,
  logicalMcpConnections,
  parseDiscoveryOutput,
  sanitizeEvidence,
} from "../../src/integrations/discovery.js";
import type { AdapterDescriptor, FrameworkContext } from "../../src/types/index.js";

const now = "2026-07-30T10:00:00.000Z";
const catalog = {
  integrationCatalog: {
    "source-control": {
      default_permissions: { "read-repository": "allowed", push: "prohibited" },
      providers: [{ id: "github" }],
    },
  },
} as unknown as FrameworkContext;

function adapter(id: string, parser?: "claude-mcp-list-v1" | "codex-mcp-list-v1"): AdapterDescriptor {
  return {
    adapter: { id, product: id, provider: "test" },
    generated_files: [],
    mcp_discovery: parser
      ? { supported: true, command: id, args: ["mcp", "list"], parser }
      : { supported: false },
  };
}

describe("adapter-driven MCP discovery", () => {
  it("discovers one supported agent and distinguishes availability evidence", () => {
    const reports = discoverMcpConnections(
      [adapter("claude-code", "claude-mcp-list-v1")],
      () => ({ ok: true, output: "github (GitHub): ✓ Connected\natlassian: Needs authentication" }),
      now,
    );
    expect(reports[0]?.status).toBe("completed");
    expect(reports[0]?.connections.map((entry) => entry.status)).toEqual([
      "available",
      "pending-authentication",
    ]);
  });

  it("isolates one agent failure while another succeeds", () => {
    const reports = discoverMcpConnections(
      [adapter("claude-code", "claude-mcp-list-v1"), adapter("codex", "codex-mcp-list-v1")],
      (command) => command === "claude-code"
        ? { ok: true, output: "github: connected" }
        : { ok: false, output: "failed" },
      now,
    );
    expect(reports.map((entry) => entry.status)).toEqual(["completed", "discovery-failed"]);
  });

  it("reports unsupported adapters honestly", () => {
    const reports = discoverMcpConnections([adapter("github-copilot")], () => {
      throw new Error("must not execute");
    }, now);
    expect(reports[0]).toMatchObject({ status: "unsupported-by-agent", connections: [] });
  });

  it("does not call configured-only Codex rows available", () => {
    const rows = parseDiscoveryOutput(
      "codex",
      "codex-mcp-list-v1",
      "Name  Command  Status  Auth\ngithub  npx server  enabled  unsupported",
      now,
    );
    expect(rows[0]?.status).toBe("unavailable");
    expect(rows[0]?.verification?.result).toBe("unavailable");
  });

  it("allows an unknown MCP without any catalog entry and assigns restrictive defaults", () => {
    const report = {
      agent_id: "codex",
      status: "completed" as const,
      evidence: "one",
      connections: parseDiscoveryOutput(
        "codex",
        "codex-mcp-list-v1",
        "internal-documentation  command  connected",
        now,
      ),
    };
    const logical = logicalMcpConnections([report], catalog);
    expect(logical[0]).toMatchObject({
      connection_id: "internal-documentation",
      classification: "unclassified",
      classification_source: "none",
      activation: "manual-only",
      permissions: {
        "read-external": "approval-required",
        "write-external": "prohibited",
      },
    });
  });

  it("uses trusted catalog classification and defaults for a known MCP", () => {
    const report = {
      agent_id: "claude-code",
      status: "completed" as const,
      evidence: "one",
      connections: parseDiscoveryOutput("claude-code", "claude-mcp-list-v1", "github: connected", now),
    };
    expect(logicalMcpConnections([report], catalog)[0]).toMatchObject({
      classification: "source-control",
      classification_source: "poimen-catalog",
      activation: "on-demand",
      permissions: { "read-repository": "allowed", push: "prohibited" },
    });
  });

  it("merges matching native IDs only when display identity also agrees", () => {
    const a = parseDiscoveryOutput("claude-code", "claude-mcp-list-v1", "github (GitHub): connected", now)[0]!;
    const b = parseDiscoveryOutput("codex", "codex-mcp-list-v1", "github  command  connected", now)[0]!;
    expect(logicalMcpConnections([
      { agent_id: "claude-code", status: "completed", evidence: "", connections: [a] },
      { agent_id: "codex", status: "completed", evidence: "", connections: [b] },
    ], catalog)).toHaveLength(1);

    b.display_name = "Different";
    expect(logicalMcpConnections([
      { agent_id: "claude-code", status: "completed", evidence: "", connections: [a] },
      { agent_id: "codex", status: "completed", evidence: "", connections: [b] },
    ], catalog)).toHaveLength(2);
  });

  it("keeps duplicate display names with different native IDs separate", () => {
    const first = parseDiscoveryOutput("claude-code", "claude-mcp-list-v1", "github-one (GitHub): connected", now)[0]!;
    const second = parseDiscoveryOutput("codex", "codex-mcp-list-v1", "github-two  connected", now)[0]!;
    second.display_name = "GitHub";
    expect(logicalMcpConnections([
      { agent_id: "claude-code", status: "completed", evidence: "", connections: [first] },
      { agent_id: "codex", status: "completed", evidence: "", connections: [second] },
    ], catalog)).toHaveLength(2);
  });

  it("preserves organization management evidence without granting mutation authority", () => {
    const row = parseDiscoveryOutput(
      "claude-code",
      "claude-mcp-list-v1",
      "internal: connected organization managed",
      now,
    )[0];
    expect(row?.managed_by).toBe("organization");
  });

  it("redacts credential-like evidence and caps its length", () => {
    const safe = sanitizeEvidence(`token=secret password=hunter2 ${"x".repeat(400)}`);
    expect(safe).not.toContain("secret");
    expect(safe).not.toContain("hunter2");
    expect(safe.length).toBeLessThanOrEqual(240);
  });
});
