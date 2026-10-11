import { FrameworkContext } from "../types/index.js";
import { firstSentence, getSection, parseContract } from "./contract-sections.js";
import { NamespaceContext } from "../framework/namespace.js";
import { localPath, renderTokens } from "../framework/paths.js";
import type { WorkerMaterializationDocuments } from "./claude-worker-renderer.js";

const READ_ONLY_WORKERS = new Set([
  "context-validator",
  "readiness-validator",
  "independent-reviewer",
  "external-repo-explorer",
  "cross-repo-impact-analyst",
  "task-structure-validator",
  "test-failure-triager",
  "security-reviewer",
  "code-reviewer",
  "architecture-reviewer",
  "test-reviewer",
  "integration-agent",
]);

const EFFORT_BY_CAPABILITY: Record<string, string> = {
  "frontier-long-horizon": "high",
  "deep-reasoning": "high",
  "balanced-engineering": "medium",
  "fast-bounded-worker": "low",
};

export function renderCodexWorker(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string, documents: WorkerMaterializationDocuments = {}): string {
  const contract = parseContract(ctx.readText(sourceContract));
  const workerId = sourceContract.split("/").pop()!.replace(/\.md$/, "");
  const catalogEntry = ctx.workerCatalog[workerId];
  if (!catalogEntry) throw new Error(`Worker not in catalog: ${workerId}`);

  const purpose = getSection(contract, "Purpose");
  const permitted = getSection(contract, "Permitted workflows or phases");
  const name = workerId.replace(/-/g, "_");
  const sandbox = READ_ONLY_WORKERS.has(workerId) ? "read-only" : "workspace-write";
  const effort = EFFORT_BY_CAPABILITY[catalogEntry.default_capability] ?? "medium";
  const instructions = [
    `Capability profile: ${catalogEntry.default_capability}. Concrete model mapping is machine-local (${localPath(ns, "config.yaml")}) and never rendered here.`,
    "",
    "Reply to the parent with concise STATUS / SUMMARY / DETAILS fields; values may wrap and detailed findings go to the designated artifact.",
    "",
    "Read your CONTEXT ENVELOPE first (provided by the invoking phase — see Inputs) and operate strictly within it: never load the framework tree, bulk knowledge, or the guardrail catalog; request missing context via the escalation protocol instead of self-serving it.",
    "",
    section("Purpose", purpose),
    section("Permitted workflows or phases", permitted),
    section("Inputs", getSection(contract, "Inputs")),
    section("Allowed operation categories", getSection(contract, "Allowed operation categories")),
    section("Prohibited actions", getSection(contract, "Prohibited actions")),
    section("Write boundary", getSection(contract, "Write boundary")),
    section("Context boundary", getSection(contract, "Context boundary")),
    section("Context escalation", getSection(contract, "Context escalation")),
    section("Untrusted-input handling", getSection(contract, "Untrusted-input handling")),
    section("Output artifact", getSection(contract, "Output artifact")),
    section("Return contract", getSection(contract, "Return contract")),
    section("Failure behavior", getSection(contract, "Failure behavior")),
  ].join("\n");

  const lines = [
    `# poimen:generated source=${sourceContract} renderer=codex/worker-rendering`,
    `name = ${JSON.stringify(name)}`,
    `description = ${JSON.stringify(renderTokens(
      `${firstSentence(purpose)} Use only in: ${firstSentence(permitted).replace(/\.$/, "")}.`,
      ns,
      sourceContract,
    ))}`,
    `sandbox_mode = ${JSON.stringify(sandbox)}`,
    ...(Object.keys(documents.local?.agents?.codex?.model_mapping ?? {}).length ? [] : [`model_reasoning_effort = ${JSON.stringify(effort)}`]),
    ...(workerId === "integration-agent" ? ["mcp_servers = {}", "# Static parent MCP inheritance is disabled; use only a validated invocation-local scoped profile."] : []),
    `developer_instructions = ${tomlMultiline(renderTokens(instructions, ns, sourceContract))}`,
    "",
  ];
  return lines.join("\n");
}

function section(title: string, body: string): string {
  return `## ${title}\n\n${body}\n`;
}

function tomlMultiline(value: string): string {
  return `"""\n${value.replace(/"""/g, '\\"\\"\\"')}\n"""`;
}
