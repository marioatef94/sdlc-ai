import { FrameworkContext } from "../types/index.js";
import { firstSentence, getSection, parseContract } from "./contract-sections.js";
import { NamespaceContext } from "../framework/namespace.js";
import { renderTokens, runtimePath } from "../framework/paths.js";

/**
 * Deterministic neutral-workflow → Claude skill rendering, implementing
 * .poimen/adapters/claude-code/rendering/workflow-rendering.md.
 * Everything except the Procedure summary is copied verbatim. Contract
 * sections may contain namespace tokens (e.g. runtime file paths, the skill
 * prefix) — a single renderTokens() pass at the end resolves all of them.
 */
export function renderClaudeSkill(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string): string {
  const contract = parseContract(ctx.readText(sourceContract));
  const workflowId = sourceContract.split("/").pop()!.replace(/\.md$/, "");
  const catalogEntry = ctx.workflowCatalog[workflowId];
  if (!catalogEntry) throw new Error(`Workflow not in catalog: ${workflowId}`);
  const skillName = catalogEntry.claude_invocation.replace(/^\//, "");

  const purpose = getSection(contract, "Purpose");
  const label =
    catalogEntry.kind === "delivery"
      ? `${ns.displayName} phase ${catalogEntry.phase} (${workflowId})`
      : catalogEntry.kind === "maintenance"
        ? `${ns.displayName} project maintenance (${workflowId})`
        : `${ns.displayName} adoption (${workflowId})`;
  const description = `${label}: ${firstSentence(purpose)}`;

  const phaseTransitionBlock = extractPhaseResultBlock(ctx);
  const exitCriteria = getSection(contract, "Exit criteria");
  const acceptsArguments = workflowId === "init" || workflowId === "knowledge-approve";

  const lines: string[] = [
    "---",
    `name: ${skillName}`,
    `description: ${JSON.stringify(description)}`,
    "disable-model-invocation: true",
    ...(workflowId === "init"
      ? ['argument-hint: "[repo --id <repo-id> | --here] --scan <mode> [mode options]"']
      : workflowId === "knowledge-approve"
        ? ['argument-hint: "[repo --id <repo-id> | --here]"']
        : []),
    "---",
    // "poimen:generated" is engine provenance (like the poimen: key in
    // project.yaml) — always the engine id, never the project namespace.
    `<!-- poimen:generated source=${sourceContract} renderer=claude-code/workflow-rendering -->`,
    "",
    `# /${skillName} — ${workflowId}`,
    "",
    "## Purpose",
    "",
    purpose,
    "",
    ...(acceptsArguments ? [
      "## Invocation ownership", "", getSection(contract, "Invocation ownership"), "",
      "## Usage", "", getSection(contract, "Usage"), "",
      "## Inputs", "", getSection(contract, "Inputs"), "",
    ] : []),
    "## Preconditions",
    "",
    getSection(contract, "Preconditions"),
    "",
    "## Required context",
    "",
    "Load these framework files on invocation (paths only — never inline copies):",
    "",
    getSection(contract, "Required context"),
    "",
    "## Allowed actions",
    "",
    "### Reads",
    "",
    getSection(contract, "Allowed reads"),
    "",
    "### Writes",
    "",
    getSection(contract, "Allowed writes"),
    "",
    "## Prohibited actions",
    "",
    getSection(contract, "Prohibited actions"),
    "",
    "## Guardrail selection",
    "",
    getSection(contract, "Guardrail selection"),
    "",
    "## MCP readiness",
    "",
    "Inspect only integrations configured for the active AI coding agent. Render `MCP | STATUS | RECOMMENDATION | REASON`. Follow governance/mcp-readiness.md; never activate or disable an MCP automatically and never claim use without execution evidence.",
    "",
    ...(workflowId === "init" ? [
      "## Coverage rules", "", getSection(contract, "Coverage rules"), "",
      "## Required role", "", getSection(contract, "Required role"), "",
      "## Required workers", "", getSection(contract, "Required workers"), "",
    ] : []),
    "## Procedure",
    "",
    "1. Verify every precondition above; if any fails, stop and report BLOCKED.",
    `2. ${firstSentence(purpose)}`,
    "3. Satisfy every exit criterion:",
    "",
    indent(exitCriteria, "   "),
    "",
    "4. Record the approval gate outcome (below) before finishing.",
    "",
    "## Output artifact",
    "",
    getSection(contract, "Artifact ownership"),
    "",
    "## Approval gate",
    "",
    getSection(contract, "Approval gate"),
    "",
    ...(workflowId === "knowledge-approve"
      ? ["## Review summary", "", getSection(contract, "Review summary"), ""]
      : []),
    "## Phase transition",
    "",
    ...(workflowId === "init" ? [getSection(contract, "Phase-transition output"), ""] : []),
    `End with this structured block (${runtimePath(ns, "governance/lifecycle.md")}):`,
    "",
    "```yaml",
    phaseTransitionBlock,
    "```",
    "",
    "## Stop condition",
    "",
    getSection(contract, "Stop condition"),
    "",
    "Stop here. Do not begin the next phase and do not invoke any other workflow.",
    "",
    "## Failure behavior",
    "",
    getSection(contract, "Failure behavior"),
    "",
    "## Recommended next step",
    "",
    "Show every suitable configured AI coding agent, required neutral capability profile, verified machine-local model mapping when available, reason, and exact adapter-native command. If no verified mapping exists, say: `Model recommendation unavailable. Configure or verify model mappings through poimen config.` Never select or persist a preferred agent and never start the recommendation automatically.",
    "",
  ];
  return renderTokens(lines.join("\n"), ns, sourceContract);
}

/** Verbatim phase_result block from lifecycle.md. */
function extractPhaseResultBlock(ctx: FrameworkContext): string {
  const lifecycle = ctx.readText("governance/lifecycle.md");
  const heading = "## Phase-transition recommendation";
  const idx = lifecycle.indexOf(heading);
  if (idx === -1) throw new Error("lifecycle.md: phase-transition section not found");
  const rest = lifecycle.slice(idx);
  const m = rest.match(/```yaml\r?\n([\s\S]*?)```/);
  if (!m) throw new Error("lifecycle.md: phase_result yaml block not found");
  return m[1]!.replaceAll("\r\n", "\n").trimEnd();
}

function indent(text: string, pad: string): string {
  return text
    .split("\n")
    .map((l) => (l.length ? pad + l : l))
    .join("\n");
}
