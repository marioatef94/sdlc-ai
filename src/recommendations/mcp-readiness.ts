export type McpRecommendation = "Required" | "Recommended" | "Optional" | "Not needed" | "Unavailable";

export interface ConfiguredMcp {
  capability: string;
  provider: string;
  agents: string[];
  enabled: boolean;
  available: boolean;
  required: boolean;
  fallback?: string | null;
}

export interface McpReadinessRow {
  mcp: string;
  status: string;
  recommendation: McpRecommendation;
  reason: string;
}

export interface McpReadinessResult {
  rows: McpReadinessRow[];
  blocked: boolean;
  warnings: string[];
}

const TASK_RELEVANCE: Record<string, string[]> = {
  "source-control": ["pr", "pull request", "issue", "branch", "remote", "external repo", "github"],
  "issue-tracker": ["jira", "confluence", "ticket", "issue tracker", "atlassian"],
  design: ["figma", "design", "token", "component", "mockup"],
  "browser-testing": ["browser", "e2e", "end-to-end", "playwright"],
  cloud: ["cloud", "aws", "deployment", "infrastructure", "current state"],
  documentation: ["documentation", "knowledge", "docs"],
};

export function assessMcpReadiness(
  task: string,
  activeAgent: string,
  configured: readonly ConfiguredMcp[],
): McpReadinessResult {
  const text = task.toLocaleLowerCase("en-US");
  const rows: McpReadinessRow[] = [];
  const warnings: string[] = [];
  let blocked = false;
  for (const mcp of configured.filter((entry) => entry.agents.includes(activeAgent))) {
    const relevant = (TASK_RELEVANCE[mcp.capability] ?? []).some((signal) => text.includes(signal));
    let recommendation: McpRecommendation;
    let reason: string;
    if (!mcp.enabled) {
      recommendation = "Unavailable";
      reason = "Disabled by persistent project policy.";
    } else if (!relevant) {
      recommendation = "Not needed";
      reason = "Not needed for this task. You may disable it for this session or restrict its tool allowlist to reduce exposed tool surface and potential runtime overhead.";
    } else if (!mcp.available && mcp.required && !mcp.fallback) {
      recommendation = "Unavailable";
      reason = "Required for this task and no valid fallback is configured.";
      blocked = true;
    } else if (!mcp.available && mcp.fallback) {
      recommendation = "Optional";
      reason = `Unavailable; continue only with the configured fallback: ${mcp.fallback}.`;
      warnings.push(`${mcp.provider}: unavailable; fallback required.`);
    } else {
      recommendation = mcp.required ? "Required" : "Recommended";
      reason = mcp.required ? "Required by configured project policy for this relevant task." : "Relevant to the current task.";
    }
    rows.push({
      mcp: `${display(mcp.provider)} MCP`,
      status: mcp.available ? "Available" : mcp.enabled ? "Unavailable" : "Disabled",
      recommendation,
      reason,
    });
  }
  return { rows, blocked, warnings };
}

function display(value: string): string {
  return value.split("-").map((word) => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`).join(" ");
}
