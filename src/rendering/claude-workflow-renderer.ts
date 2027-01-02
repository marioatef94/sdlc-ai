import { FrameworkContext } from "../types/index.js";
import {
  firstSentence,
  getSection,
  parseContract,
  renderThinWorkflowSkillBody,
} from "./contract-sections.js";
import { NamespaceContext } from "../framework/namespace.js";
import { renderTokens, runtimePath } from "../framework/paths.js";
import { MAINTENANCE_ARGUMENT_HINT } from "../workflows/maintenance-scope.js";
import { routingStartup } from "../models/native-dispatch.js";

/**
 * Deterministic neutral-workflow → Claude skill rendering.
 * The generated skill is a thin launcher; the materialized workflow remains
 * authoritative.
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
      : catalogEntry.kind === "outcome"
        ? `${ns.displayName} bounded outcome (${workflowId})`
      : catalogEntry.kind === "maintenance"
        ? `${ns.displayName} project maintenance (${workflowId})`
      : catalogEntry.kind === "utility"
          ? `${ns.displayName} standalone utility (${workflowId})`
        : catalogEntry.kind === "router"
          ? `${ns.displayName} lifecycle command family`
        : `${ns.displayName} adoption (${workflowId})`;
  const description = `${label}: ${firstSentence(purpose)}`;
  const authoritativeContractPath = runtimePath(ns, sourceContract.replace(/^\.poimen\//, ""));

  const lines: string[] = [
    "---",
    `name: ${skillName}`,
    `description: ${JSON.stringify(description)}`,
    "disable-model-invocation: true",
    ...(workflowId === "workspace-knowledge"
      ? ['argument-hint: "[repo --id <repo-id> | --here] [--scan <mode>] [mode options]"']
      : workflowId === "requirements"
        ? ['argument-hint: \'[--mode <manual|auto>] [--phase <full|custom>] [--repo <repo-id> ...] ["<request>" | --file <path>]\'']
      : workflowId === "iterate"
        ? ['argument-hint: "<request>"']
      : workflowId === "goal"
        ? ['argument-hint: "[<request> | --from-file <path> | --resume <goal-id>] [--dry-run] [--risk low|medium|high|critical]"']
      : workflowId === "standalone-test"
        ? ['argument-hint: "<smoke|sanity|regression|feature|full|custom> [--scope <area>] [--repo <id> ...] [custom objective]"']
      : workflowId === "workspace-lifecycle"
        ? ['argument-hint: "<command> [command arguments]"']
      : workflowId === "approve"
        ? ['argument-hint: "--task <task-id>"']
      : ["add-guardrail", "add-role", "add-profile"].includes(workflowId)
        ? [`argument-hint: "${MAINTENANCE_ARGUMENT_HINT}"`]
      : workflowId === "reviewer"
        ? ['argument-hint: "[--reviewers full|auto|<id[,id...]>] [--resume | --cancel]"']
      : catalogEntry.kind === "delivery"
        ? ['argument-hint: "[--resume | --cancel]"']
      : workflowId === "knowledge-approve"
        ? ['argument-hint: "[repo --id <repo-id> | --here]"']
      : workflowId === "refresh-knowledge"
        ? ['argument-hint: "[repo --id <repo-id> | --all]"']
        : []),
    "---",
    `<!-- poimen:generated source=${sourceContract} renderer=claude-code/workflow-rendering -->`,
    "",
    ...renderThinWorkflowSkillBody(contract, {
      heading: `/${skillName} — ${workflowId}`,
      invocation: [`/${skillName}`],
      authoritativeContractPath,
      automaticEligible: catalogEntry.kind === "delivery",
      lifecycleRouter: catalogEntry.kind === "router",
    }),
  ];
  return renderTokens(lines.join("\n") + (catalogEntry.kind === "delivery" && !contract.sections.has("Before startup") ? "\n" + routingStartup : ""), ns, sourceContract);
}
