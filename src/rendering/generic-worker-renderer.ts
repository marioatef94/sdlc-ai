import { FrameworkContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { localPath, renderTokens } from "../framework/paths.js";
import { firstSentence, getSection, parseContract } from "./contract-sections.js";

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

const GEMINI_TOOLS: Record<string, string[]> = {
  "context-validator": ["read_file", "search"],
  "readiness-validator": ["read_file", "search"],
  "independent-reviewer": ["read_file", "search"],
  "external-repo-explorer": ["read_file", "search"],
  "cross-repo-impact-analyst": ["read_file", "search"],
  "task-structure-validator": ["read_file", "search"],
  "test-failure-triager": ["read_file", "search"],
  "security-reviewer": ["read_file", "search"],
  "code-reviewer": ["read_file", "search"],
  "architecture-reviewer": ["read_file", "search"],
  "test-reviewer": ["read_file", "search"],
  "integration-agent": ["read_file", "search"],
  "requirements-source-reader": ["read_file", "write_file"],
  "evidence-runner": ["read_file", "search", "run_shell_command"],
};

const COPILOT_TOOLS: Record<string, string[]> = {
  "context-validator": ["read"],
  "readiness-validator": ["read"],
  "independent-reviewer": ["read"],
  "external-repo-explorer": ["read"],
  "cross-repo-impact-analyst": ["read"],
  "task-structure-validator": ["read"],
  "test-failure-triager": ["read"],
  "security-reviewer": ["read"],
  "code-reviewer": ["read"],
  "architecture-reviewer": ["read"],
  "test-reviewer": ["read"],
  "integration-agent": ["read"],
  "requirements-source-reader": ["read", "edit"],
  "evidence-runner": ["read", "terminal"],
};

export function renderGeminiWorker(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string): string {
  return renderMarkdownWorker(ctx, ns, sourceContract, {
    renderer: "gemini-cli/worker-rendering",
    titlePrefix: "Gemini CLI worker",
    frontmatter: (workerId, description) => [
      "---",
      `name: ${workerId}`,
      `description: ${JSON.stringify(description)}`,
      "kind: subagent",
      `tools: [${(GEMINI_TOOLS[workerId] ?? ["read_file", "search"]).map((t) => JSON.stringify(t)).join(", ")}]`,
      "max_turns: 8",
      "---",
    ],
  });
}

export function renderCopilotWorker(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string): string {
  return renderMarkdownWorker(ctx, ns, sourceContract, {
    renderer: "github-copilot/worker-rendering",
    titlePrefix: "GitHub Copilot custom agent",
    frontmatter: (workerId, description) => [
      "---",
      `name: ${workerId}`,
      `description: ${JSON.stringify(description)}`,
      `tools: [${(COPILOT_TOOLS[workerId] ?? ["read"]).map((t) => JSON.stringify(t)).join(", ")}]`,
      "---",
    ],
  });
}

interface WorkerFlavor {
  renderer: string;
  titlePrefix: string;
  frontmatter(workerId: string, description: string): string[];
}

function renderMarkdownWorker(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string, flavor: WorkerFlavor): string {
  const contract = parseContract(ctx.readText(sourceContract));
  const workerId = sourceContract.split("/").pop()!.replace(/\.md$/, "");
  const catalogEntry = ctx.workerCatalog[workerId];
  if (!catalogEntry) throw new Error(`Worker not in catalog: ${workerId}`);
  const purpose = getSection(contract, "Purpose");
  const permitted = getSection(contract, "Permitted workflows or phases");
  const description = `${firstSentence(purpose)} Use only in: ${firstSentence(permitted).replace(/\.$/, "")}.`;
  const writeBoundary = getSection(contract, "Write boundary");
  const readOnlyNote = READ_ONLY_WORKERS.has(workerId) ? "This worker is read-only and must not edit files." : "Follow the write boundary exactly.";

  const lines = [
    ...flavor.frontmatter(workerId, description),
    `<!-- poimen:generated source=${sourceContract} renderer=${flavor.renderer} -->`,
    "",
    `# ${flavor.titlePrefix}: ${workerId}`,
    "",
    `Capability profile: ${catalogEntry.default_capability}. Concrete model mapping is machine-local (${localPath(ns, "config.yaml")}) and never rendered here.`,
    "",
    readOnlyNote,
    "Reply to the parent with concise STATUS / SUMMARY / DETAILS fields; values may wrap and detailed findings go to the designated artifact.",
    "Read your CONTEXT ENVELOPE first (provided by the invoking phase — see Inputs) and operate strictly within it: never load the framework tree, bulk knowledge, or the guardrail catalog; request missing context via the escalation protocol instead of self-serving it.",
    "",
    section("Purpose", purpose),
    section("Permitted workflows or phases", permitted),
    section("Inputs", getSection(contract, "Inputs")),
    section("Allowed operation categories", getSection(contract, "Allowed operation categories")),
    section("Prohibited actions", getSection(contract, "Prohibited actions")),
    section("Write boundary", writeBoundary),
    section("Context boundary", getSection(contract, "Context boundary")),
    section("Context escalation", getSection(contract, "Context escalation")),
    section("Untrusted-input handling", getSection(contract, "Untrusted-input handling")),
    section("Output artifact", getSection(contract, "Output artifact")),
    section("Return contract", getSection(contract, "Return contract")),
    section("Failure behavior", getSection(contract, "Failure behavior")),
  ];
  return renderTokens(lines.join("\n"), ns, sourceContract);
}

function section(title: string, body: string): string {
  return `## ${title}\n\n${body}\n`;
}
