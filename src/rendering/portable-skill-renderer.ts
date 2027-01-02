import { FrameworkContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { renderTokens, runtimePath } from "../framework/paths.js";
import {
  firstSentence,
  getSection,
  parseContract,
  renderThinWorkflowSkillBody,
} from "./contract-sections.js";
import { MAINTENANCE_ARGUMENT_HINT } from "../workflows/maintenance-scope.js";
import { routingStartup } from "../models/native-dispatch.js";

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
      : catalogEntry.kind === "outcome"
        ? `${ns.displayName} bounded outcome (${workflowId})`
      : catalogEntry.kind === "maintenance"
        ? `${ns.displayName} project maintenance (${workflowId})`
        : catalogEntry.kind === "utility"
          ? `${ns.displayName} standalone utility (${workflowId})`
        : catalogEntry.kind === "router"
          ? `${ns.displayName} lifecycle command family`
        : `${ns.displayName} adoption (${workflowId})`;
  const invocationRule = workflowId === "iterate"
    ? "Require explicit human activation and an isolated Guarded launch. Never infer activation from intent."
    : catalogEntry.kind === "delivery"
    ? "Use only when the human explicitly invokes this entry point, or when neutral orchestration continues a task already authorized with --mode auto. Never infer automatic authorization."
    : "Use only when the human explicitly invokes or explicitly requests this workflow. Do not infer or begin another workflow automatically.";
  const description = `${label}: ${firstSentence(purpose)} ${invocationRule}`;
  const authoritativeContractPath = runtimePath(ns, sourceContract.replace(/^\.poimen\//, ""));
  const invocation = workflowId === "requirements"
    ? [
        `Codex: $${skillName} [--mode <manual|auto>] [--phase <full|custom>] [--repo <repo-id> ...] ["<request>" | --file <path>]`,
        `Slash-command agents: /${skillName} [--mode <manual|auto>] [--phase <full|custom>] [--repo <repo-id> ...] ["<request>" | --file <path>]`,
      ]
    : ["add-guardrail", "add-role", "add-profile"].includes(workflowId)
      ? [
          `Codex: $${skillName} ${MAINTENANCE_ARGUMENT_HINT}`,
          `Slash-command agents: /${skillName} ${MAINTENANCE_ARGUMENT_HINT}`,
        ]
    : workflowId === "workspace-lifecycle"
      ? [`Codex: $${skillName} <command> [command arguments]`, `Slash-command agents: /${skillName} <command> [command arguments]`]
    : workflowId === "standalone-test"
      ? [`Codex: $${skillName} <type> [--scope <area>] [--repo <id> ...]`, `Slash-command agents: /${skillName} <type> [--scope <area>] [--repo <id> ...]`]
    : workflowId === "reviewer"
      ? [
          `Codex: $${skillName} [--reviewers full|auto|<id[,id...]>] [--resume | --cancel]`,
          `Slash-command agents: /${skillName} [--reviewers full|auto|<id[,id...]>] [--resume | --cancel]`,
        ]
      : workflowId === "workspace-knowledge"
        ? [
            `Codex: $${skillName} [repo --id <repo-id> | --here] [--scan <mode>] [mode options]`,
            `Slash-command agents: /${skillName} [repo --id <repo-id> | --here] [--scan <mode>] [mode options]`,
          ]
        : [`Codex: $${skillName}`, `Slash-command agents: /${skillName}`];

  const lines = [
    "---",
    `name: ${skillName}`,
    `description: ${JSON.stringify(description)}`,
    "---",
    `<!-- poimen:generated source=${sourceContract} renderer=core/portable-skill-rendering -->`,
    "",
    ...renderThinWorkflowSkillBody(contract, {
      heading: `${skillName} - ${workflowId}`,
      invocation,
      authoritativeContractPath,
      automaticEligible: catalogEntry.kind === "delivery",
      lifecycleRouter: catalogEntry.kind === "router",
    }),
  ];
  return renderTokens(lines.join("\n") + (catalogEntry.kind === "delivery" && !contract.sections.has("Before startup") ? "\n" + routingStartup : ""), ns, sourceContract);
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
