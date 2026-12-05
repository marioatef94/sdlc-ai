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
 *  - evidence-runner adds command execution but no
 *    file-editing tools (evidence goes to raw logs / designated artifact rows);
 *  - integration-agent receives no static MCP access. A validated invocation-local
 *    binding must be rendered as an internal scoped execution profile by the host.
 */
const READ_ONLY = ["Read", "Grep", "Glob"];
const TOOL_TABLE: Record<string, string[]> = {
  "context-validator": READ_ONLY,
  "readiness-validator": READ_ONLY,
  "independent-reviewer": READ_ONLY,
  "external-repo-explorer": READ_ONLY,
  "cross-repo-impact-analyst": READ_ONLY,
  "task-structure-validator": READ_ONLY,
  "test-failure-triager": READ_ONLY,
  "security-reviewer": READ_ONLY,
  "code-reviewer": READ_ONLY,
  "architecture-reviewer": READ_ONLY,
  "test-reviewer": READ_ONLY,
  "integration-agent": READ_ONLY,
  "requirements-source-reader": [...READ_ONLY, "Edit", "Write"],
  "evidence-runner": [...READ_ONLY, "Bash"],
  "lifecycle-phase-executor": [...READ_ONLY, "Edit", "Write", "Bash"],
};

export interface WorkerMaterializationDocuments {
  project?: Record<string, any>;
  local?: Record<string, any>;
}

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
  const tools = TOOL_TABLE[workerId] ?? [];

  const purpose = getSection(contract, "Purpose");
  const permitted = getSection(contract, "Permitted workflows or phases");
  const description = `${firstSentence(purpose)} Use only in: ${firstSentence(permitted).replace(/\.$/, "")}.`;

  const fm: string[] = ["---", `name: ${workerId}`, `description: ${JSON.stringify(description)}`, `tools: ${tools.join(", ")}`];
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
  if (workerId === "integration-agent") {
    lines.push(
      "No MCP server or external tool is granted by this static definition. Run only through a fresh, validated invocation-local scoped profile; otherwise return BLOCKED. Never inherit the parent's broader MCP access.",
      "",
    );
  }
  for (const [h, body] of bodySections) {
    lines.push(`## ${h}`, "", body, "");
  }
  return renderTokens(lines.join("\n"), ns, sourceContract);
}
