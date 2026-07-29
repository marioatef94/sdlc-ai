import { FrameworkContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { renderTokens, runtimePath } from "../framework/paths.js";
import { firstSentence, getSection, parseContract } from "./contract-sections.js";

export function renderPortableSkill(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string): string {
  const contract = parseContract(ctx.readText(sourceContract));
  const workflowId = sourceContract.split("/").pop()!.replace(/\.md$/, "");
  const catalogEntry = ctx.workflowCatalog[workflowId];
  if (!catalogEntry) throw new Error(`Workflow not in catalog: ${workflowId}`);
  const skillName = renderTokens(catalogEntry.codex_invocation, ns, `workflow catalog ${workflowId}.codex_invocation`).replace(/^\$/, "");
  const purpose = getSection(contract, "Purpose");
  const label =
    catalogEntry.kind === "delivery"
      ? `${ns.displayName} phase ${catalogEntry.phase} (${workflowId})`
      : catalogEntry.kind === "maintenance"
        ? `${ns.displayName} project maintenance (${workflowId})`
        : `${ns.displayName} adoption (${workflowId})`;
  const description = `${label}: ${firstSentence(purpose)} Use only when the human explicitly invokes or explicitly requests this workflow. Do not infer or begin another workflow automatically.`;
  const phaseTransitionBlock = extractPhaseResultBlock(ctx);
  const acceptsArguments = workflowId === "init" || workflowId === "knowledge-approve";

  const lines = [
    "---",
    `name: ${skillName}`,
    `description: ${JSON.stringify(description)}`,
    "---",
    `<!-- poimen:generated source=${sourceContract} renderer=core/portable-skill-rendering -->`,
    "",
    `# ${skillName} - ${workflowId}`,
    "",
    "## Invocation",
    "",
    `Codex: $${skillName}`,
    `Slash-command agents: /${skillName}`,
    "",
    `Use this workflow only when a human explicitly invokes or explicitly requests ${skillName}.`,
    "Do not auto-start this workflow from another workflow.",
    "",
    "## Purpose",
    "",
    purpose,
    "",
    ...(acceptsArguments ? [
      "## Invocation ownership",
      "",
      getSection(contract, "Invocation ownership"),
      "",
      "## Usage",
      "",
      getSection(contract, "Usage"),
      "",
      "## Inputs",
      "",
      getSection(contract, "Inputs"),
      "",
    ] : []),
    "## Preconditions",
    "",
    getSection(contract, "Preconditions"),
    "",
    "## Required context",
    "",
    "Load these framework files on invocation (paths only - never inline copies):",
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
      "## Coverage rules",
      "",
      getSection(contract, "Coverage rules"),
      "",
      "## Required role",
      "",
      getSection(contract, "Required role"),
      "",
      "## Required workers",
      "",
      getSection(contract, "Required workers"),
      "",
    ] : []),
    "## Procedure",
    "",
    "1. Verify every precondition above; if any fails, stop and report BLOCKED.",
    `2. ${firstSentence(purpose)}`,
    "3. Satisfy every exit criterion:",
    "",
    indent(getSection(contract, "Exit criteria"), "   "),
    "",
    "4. Record the approval gate outcome before finishing.",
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

export function portableSkillPath(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string): string {
  const workflowId = sourceContract.split("/").pop()!.replace(/\.md$/, "");
  const catalogEntry = ctx.workflowCatalog[workflowId];
  if (!catalogEntry) throw new Error(`Workflow not in catalog: ${workflowId}`);
  const skillName = renderTokens(catalogEntry.codex_invocation, ns, `workflow catalog ${workflowId}.codex_invocation`).replace(/^\$/, "");
  return `.agents/skills/${skillName}/SKILL.md`;
}

export function portableWorkflowContracts(ctx: FrameworkContext): string[] {
  return Object.values(ctx.workflowCatalog).map((entry) => entry.contract);
}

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
