/**
 * @deprecated Legacy MCP discovery compatibility surface. Production commands do not
 * import this module; the canonical forward model is logical connection intent plus
 * per-agent readiness reported through the agent-owned access mechanism.
 */
import type {
  AdapterDescriptor,
  AgentMcpDiscoveryReport,
  FrameworkContext,
  LogicalMcpConnection,
  McpDiscoveryStatus,
  McpManagementSource,
  NativeMcpDiscovery,
} from "../types/index.js";

export interface DiscoveryExecutor {
  (command: string, args: readonly string[]): { ok: boolean; output: string };
}

export function discoverMcpConnections(
  descriptors: readonly AdapterDescriptor[],
  execute: DiscoveryExecutor,
  now: string,
): AgentMcpDiscoveryReport[] {
  return descriptors.map((descriptor) => discoverForAdapter(descriptor, execute, now));
}

export function discoverForAdapter(
  descriptor: AdapterDescriptor,
  execute: DiscoveryExecutor,
  now: string,
): AgentMcpDiscoveryReport {
  const agentId = descriptor.adapter.id;
  const contract = descriptor.mcp_discovery;
  if (!contract?.supported || !contract.command || !contract.parser) {
    return {
      agent_id: agentId,
      status: "unsupported-by-agent",
      connections: [],
      evidence: "This adapter does not define a reliable non-mutating MCP discovery parser.",
    };
  }
  try {
    const result = execute(contract.command, contract.args ?? []);
    if (!result.ok) {
      return {
        agent_id: agentId,
        status: "discovery-failed",
        connections: [],
        evidence: "Native agent MCP discovery command failed.",
      };
    }
    const connections = parseDiscoveryOutput(agentId, contract.parser, result.output, now);
    return {
      agent_id: agentId,
      status: "completed",
      connections,
      evidence: `${connections.length} configured MCP${connections.length === 1 ? "" : "s"} reported by the native agent.`,
    };
  } catch {
    return {
      agent_id: agentId,
      status: "discovery-failed",
      connections: [],
      evidence: "Native agent MCP discovery could not be executed.",
    };
  }
}

export function parseDiscoveryOutput(
  agentId: string,
  parser: "claude-mcp-list-v1" | "codex-mcp-list-v1",
  output: string,
  now: string,
): NativeMcpDiscovery[] {
  const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const parsed = parser === "claude-mcp-list-v1"
    ? lines.map(parseClaudeLine).filter(isParsed)
    : lines.map(parseCodexLine).filter(isParsed);
  return parsed.map((entry) => ({
    agent_id: agentId,
    native_id: entry.nativeId,
    display_name: entry.displayName,
    status: entry.status,
    managed_by: entry.managedBy,
    discovered_at: now,
    discovery_source: "native-agent",
    evidence: sanitizeEvidence(entry.evidence),
    verification: {
      result: entry.status === "available"
        ? "available"
        : entry.status === "pending-authentication"
          ? "pending-authentication"
          : entry.status === "unavailable" ? "unavailable" : "not-proven",
      verified_at: entry.status === "available" ? now : null,
      evidence: sanitizeEvidence(entry.evidence),
    },
  }));
}

interface ParsedLine {
  nativeId: string;
  displayName: string;
  status: McpDiscoveryStatus;
  managedBy: McpManagementSource;
  evidence: string;
}

function parseClaudeLine(line: string): ParsedLine | undefined {
  const match = /^(?:[-*]\s*)?([a-zA-Z0-9._-]+)(?:\s+\(([^)]+)\))?\s*[:\-]\s*(.+)$/.exec(line);
  if (!match || /^(checking|name|server)$/i.test(match[1]!)) return undefined;
  const detail = match[3]!;
  return {
    nativeId: match[1]!,
    displayName: match[2]?.trim() || displayName(match[1]!),
    status: explicitStatus(detail),
    managedBy: /\b(?:organization|managed)\b/i.test(detail) ? "organization" : "user",
    evidence: `Claude MCP list reported ${statusEvidence(detail)}.`,
  };
}

function parseCodexLine(line: string): ParsedLine | undefined {
  if (/^(name|no mcp servers|configured mcp)/i.test(line)) return undefined;
  const columns = line.split(/\s{2,}|\t+/).map((value) => value.trim()).filter(Boolean);
  if (columns.length < 2 || !/^[a-zA-Z0-9._-]+$/.test(columns[0]!)) return undefined;
  const detail = columns.slice(1).join(" ");
  return {
    nativeId: columns[0]!,
    displayName: displayName(columns[0]!),
    status: explicitStatus(detail),
    managedBy: /\b(?:organization|managed)\b/i.test(detail) ? "organization" : "unknown",
    evidence: `Codex MCP list reported ${statusEvidence(detail)}.`,
  };
}

function explicitStatus(detail: string): McpDiscoveryStatus {
  if (/\b(?:pending authentication|needs authentication|not authenticated|login required|oauth required)\b/i.test(detail)) {
    return "pending-authentication";
  }
  if (/(?:\u2713|\u2714|\bconnected\b|\bavailable\b)/i.test(detail) && !/\b(?:not connected|unavailable)\b/i.test(detail)) {
    return "available";
  }
  return "unavailable";
}

function statusEvidence(detail: string): string {
  if (explicitStatus(detail) === "available") return "an explicit connected or available status";
  if (explicitStatus(detail) === "pending-authentication") return "authentication is still required";
  return "configuration without sufficient availability evidence";
}

function isParsed(value: ParsedLine | undefined): value is ParsedLine {
  return value !== undefined;
}

export function logicalMcpConnections(
  reports: readonly AgentMcpDiscoveryReport[],
  ctx: Pick<FrameworkContext, "integrationCatalog">,
): LogicalMcpConnection[] {
  const groups: NativeMcpDiscovery[][] = [];
  for (const connection of reports.flatMap((report) => report.connections)) {
    const group = groups.find((candidate) =>
      candidate[0]!.native_id === connection.native_id &&
      normalizeName(candidate[0]!.display_name) === normalizeName(connection.display_name));
    if (group) group.push(connection);
    else groups.push([connection]);
  }
  const used = new Set<string>();
  return groups.map((connections) => {
    const first = connections[0]!;
    let connectionId = slug(first.native_id);
    if (used.has(connectionId)) connectionId = `${slug(first.agent_id)}-${connectionId}`;
    used.add(connectionId);
    const trusted = trustedClassification(ctx, first.native_id);
    for (const nativeConnection of connections) nativeConnection.logical_connection_id = connectionId;
    return {
      connection_id: connectionId,
      display_name: first.display_name,
      agents: [...new Set(connections.map((entry) => entry.agent_id))],
      native_connections: connections,
      classification: trusted?.classification ?? "unclassified",
      classification_source: trusted ? "poimen-catalog" : "none",
      activation: trusted ? "on-demand" : "manual-only",
      permissions: trusted?.permissions ?? {
        "read-external": "approval-required",
        "write-external": "prohibited",
      },
    };
  });
}

function trustedClassification(
  ctx: Pick<FrameworkContext, "integrationCatalog">,
  nativeId: string,
): { classification: string; permissions: LogicalMcpConnection["permissions"] } | undefined {
  const normalized = normalizeName(nativeId);
  for (const [classification, capability] of Object.entries(ctx.integrationCatalog)) {
    if (capability.providers.some((provider) => normalizeName(provider.id) === normalized)) {
      return { classification, permissions: structuredClone(capability.default_permissions ?? {}) };
    }
  }
  return undefined;
}

export function sanitizeEvidence(value: string): string {
  return value
    .replace(/\b(?:token|password|client_secret|private_key|authorization)\s*[:=]\s*\S+/gi, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

function slug(value: string): string {
  const result = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return result || "mcp";
}

function displayName(value: string): string {
  return value.split(/[-_]/).filter(Boolean)
    .map((part) => part.length <= 3 ? part.toUpperCase() : `${part[0]!.toUpperCase()}${part.slice(1)}`)
    .join(" ");
}
