import { FrameworkContext } from "../types/index.js";
import { firstSentence, getSection, parseContract } from "./contract-sections.js";
import { NamespaceContext } from "../framework/namespace.js";
import { localPath, renderTokens } from "../framework/paths.js";

/**
 * Deterministic neutral-worker → Claude subagent rendering, implementing
 * .poimen/adapters/claude-code/rendering/worker-rendering.md.
 *
 * Tool allowlists follow that contract's derivation table:
 *  - read-only workers get read/search tools only;
 *  - evidence-runner and playwright-test-agent add command execution but no
 *    file-editing tools (evidence goes to raw logs / designated artifact rows);
 *  - integration context/design workers get artifact-edit tools;
 *  - integration workers reference the provider's MCP server BY NAME only.
 */
const READ_ONLY = ["Read", "Grep", "Glob"];
const TOOL_TABLE: Record<string, string[]> = {
  "context-validator": READ_ONLY,
  "readiness-validator": READ_ONLY,
  "independent-reviewer": READ_ONLY,
  "external-repo-explorer": READ_ONLY,
  "cross-repo-impact-analyst": READ_ONLY,
  "requirements-source-reader": [...READ_ONLY, "Edit", "Write"],
  "evidence-runner": [...READ_ONLY, "Bash"],
  "playwright-test-agent": [...READ_ONLY, "Bash"],
  "atlassian-context-agent": [...READ_ONLY, "Edit", "Write"],
  "github-repo-agent": [...READ_ONLY, "Edit", "Write", "Bash"],
  "aws-evidence-agent": [...READ_ONLY, "Bash"],
  "figma-design-agent": [...READ_ONLY, "Edit", "Write"],
};

export interface WorkerMaterializationDocuments {
  project?: Record<string, any>;
  local?: Record<string, any>;
}

const ATLASSIAN_READ_TOOLS = [
  "searchJiraIssuesUsingJql",
  "getJiraIssue",
  "searchConfluence",
  "getConfluenceContent",
] as const;

export function renderClaudeWorker(
  ctx: FrameworkContext,
  ns: NamespaceContext,
  sourceContract: string,
  documents: WorkerMaterializationDocuments = {},
): string {
  const contract = parseContract(ctx.readText(sourceContract));
  const workerId = sourceContract.split("/").pop()!.replace(/\.md$/, "");
  const catalogEntry = ctx.workerCatalog[workerId];
  if (!catalogEntry) throw new Error(`Worker not in catalog: ${workerId}`);
  const baseTools = TOOL_TABLE[workerId] ?? [];
  const tools = workerId === "atlassian-context-agent"
    ? [...baseTools, ...resolveAtlassianTools(documents)]
    : baseTools;

  const purpose = getSection(contract, "Purpose");
  const permitted = getSection(contract, "Permitted workflows or phases");
  const description = `${firstSentence(purpose)} Use only in: ${firstSentence(permitted).replace(/\.$/, "")}.`;

  const fm: string[] = ["---", `name: ${workerId}`, `description: ${JSON.stringify(description)}`, `tools: ${tools.join(", ")}`];
  const mcpServer = workerId === "atlassian-context-agent"
    ? resolveAtlassianServer(documents)
    : catalogEntry.provider;
  if (mcpServer) fm.push(`mcpServers: [${mcpServer}]`);
  fm.push("---");

  const bodySections: Array<[string, string]> = [
    ["Purpose", purpose],
    ["Permitted workflows or phases", permitted],
    ["Inputs", getSection(contract, "Inputs")],
    ["Allowed operation categories", getSection(contract, "Allowed operation categories")],
    ["Prohibited actions", getSection(contract, "Prohibited actions")],
    ["Write boundary", getSection(contract, "Write boundary")],
    ["Context boundary", getSection(contract, "Context boundary")],
    ["Context escalation", getSection(contract, "Context escalation")],
    ["Untrusted-input handling", getSection(contract, "Untrusted-input handling")],
    ["Output artifact", getSection(contract, "Output artifact")],
    ["Return contract", getSection(contract, "Return contract")],
    ["Failure behavior", getSection(contract, "Failure behavior")],
  ];

  const lines: string[] = [
    ...fm,
    `<!-- poimen:generated source=${sourceContract} renderer=claude-code/worker-rendering -->`,
    "",
    `# Worker: ${workerId}`,
    "",
    `Capability profile: ${catalogEntry.default_capability} — concrete model mapping is`,
    `machine-local (${localPath(ns, "config.yaml")}) and never rendered here.`,
    "",
    "Reply to the parent with concise STATUS / SUMMARY / DETAILS fields; values may wrap.",
    "Detailed findings go to the designated artifact. You never approve on behalf",
    "of a human and never start a lifecycle phase.",
    "",
    "Read your CONTEXT ENVELOPE first (provided by the invoking phase — see the",
    "Inputs section) and operate strictly within it: never load the framework",
    "tree, bulk knowledge, or the guardrail catalog; request missing context via",
    "the escalation protocol instead of self-serving it.",
    "",
  ];
  if (workerId === "atlassian-context-agent" && !mcpServer) {
    lines.push(
      "Atlassian MCP capability is unavailable in the resolved local connection state. Do not claim external context was retrieved; the parent may retrieve it directly when it has access.",
      "",
    );
  }
  for (const [h, body] of bodySections) {
    lines.push(`## ${h}`, "", body, "");
  }
  return renderTokens(lines.join("\n"), ns, sourceContract);
}

function resolveAtlassianServer(documents: WorkerMaterializationDocuments): string | undefined {
  const projectConnections = documents.project?.integrations?.connections ?? {};
  const localRecords = documents.local?.mcp_discovery?.agents?.["claude-code"] ?? {};
  const readiness = documents.local?.integration_readiness ?? {};
  for (const [connectionId, policy] of Object.entries<any>(projectConnections)) {
    if (policy?.enabled === false || !(policy?.allowed_agents ?? []).includes("claude-code")) continue;
    const isAtlassian = connectionId === "atlassian" || policy?.classification === "issue-tracker" || (policy?.capabilities ?? []).includes("issue-tracker");
    if (!isAtlassian) continue;
    const record = Object.values<any>(localRecords).find((candidate) =>
      candidate?.status === "available" &&
      (!candidate.verification?.result || candidate.verification.result === "available") &&
      (candidate.logical_connection_id === connectionId || candidate.native_id === connectionId),
    );
    const readinessStatus = readiness[connectionId]?.agents?.["claude-code"]?.status;
    if (readinessStatus && ["pending", "failed", "unavailable", "unsupported", "manual-review-required"].includes(readinessStatus)) continue;
    if (record?.native_id) return String(record.native_id);
    const binding = documents.local?.integrations?.["issue-tracker"]?.bindings?.["claude-code"];
    const bindingStatus = binding?.verification_status;
    if (binding?.connection_reference && binding.available !== false && binding.authenticated !== false && binding.connected !== false && ["configured", "verified", "passed"].includes(String(bindingStatus))) {
      return String(binding.connection_reference);
    }
  }
  return undefined;
}

function resolveAtlassianTools(documents: WorkerMaterializationDocuments): string[] {
  const server = resolveAtlassianServer(documents);
  return server ? ATLASSIAN_READ_TOOLS.map((tool) => `mcp__${server}__${tool}`) : [];
}
