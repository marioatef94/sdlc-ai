import { FrameworkContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { renderTokens, runtimePath } from "../framework/paths.js";
import {
  firstSentence,
  getSection,
  parseContract,
  renderThinWorkflowSkillBody,
} from "./contract-sections.js";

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
  const authoritativeContractPath = runtimePath(ns, sourceContract.replace(/^\.poimen\//, ""));

  const lines = [
    "---",
    `name: ${skillName}`,
    `description: ${JSON.stringify(description)}`,
    "---",
    `<!-- poimen:generated source=${sourceContract} renderer=core/portable-skill-rendering -->`,
    "",
    ...renderThinWorkflowSkillBody(contract, {
      heading: `${skillName} - ${workflowId}`,
      invocation: [`Codex: $${skillName}`, `Slash-command agents: /${skillName}`],
      authoritativeContractPath,
    }),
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
