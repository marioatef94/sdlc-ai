import { FrameworkContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { renderTokens, runtimePath } from "../framework/paths.js";
import { firstSentence, getSection, parseContract } from "./contract-sections.js";

export function renderGeminiCommand(ctx: FrameworkContext, ns: NamespaceContext, sourceContract: string): string {
  const contract = parseContract(ctx.readText(sourceContract));
  const workflowId = sourceContract.split("/").pop()!.replace(/\.md$/, "");
  const catalogEntry = ctx.workflowCatalog[workflowId];
  if (!catalogEntry) throw new Error(`Workflow not in catalog: ${workflowId}`);
  const commandName = renderTokens(catalogEntry.codex_invocation, ns, `workflow catalog ${workflowId}.codex_invocation`).replace(/^\$/, "");
  const skillPath = `.agents/skills/${commandName}/SKILL.md`;
  const description = `${ns.displayName} ${workflowId}: ${firstSentence(getSection(contract, "Purpose"))}`;
  const prompt = workflowId === "iterate" ? [
    "POIMEN_ITERATE_START {{args}}",
    `The human invoked /${commandName}. If the first line contains no request after the marker, show /${commandName} <request> and stop.`,
    "Before any other tool, run exactly poimen iterate probe --token <token> using this turn's prompt hook token. Stop before changes if missing or unsuccessful.",
    `After success load ${skillPath} and the authoritative contract ${runtimePath(ns, sourceContract.replace(/^\.poimen\//, ""))}. Follow it without starting any other workflow.`,
  ].join("\n") : [
    `Run the ${ns.displayName} ${workflowId} workflow only because the human invoked /${commandName}.`,
    ...(workflowId === "workspace-knowledge" ? ["The scan mode defaults to full when --scan is omitted. A missing target, invalid --scan value, or missing required mode option still blocks before analysis. Show the effective full scope for human approval."] : []),
    ...(workflowId === "requirements" ? ["Accept --phase full (default) or --phase custom with either --mode manual or --mode auto. Custom selection is interactive and must be confirmed before task creation."] : []),
    ...(workflowId === "workspace-knowledge" || workflowId === "knowledge-approve" || workflowId === "refresh-knowledge" || catalogEntry.kind === "delivery" || catalogEntry.kind === "outcome" || catalogEntry.kind === "maintenance" || catalogEntry.kind === "utility" || catalogEntry.kind === "router" ? [
      "Treat {{args}} as the human-supplied arguments. If they are missing or invalid, show the skill usage and stop before analysis.",
    ] : []),
    `Load ${skillPath}, then load ${runtimePath(ns, sourceContract.replace(/^\.poimen\//, ""))} as the authoritative workflow contract.`,
    "Use the skill as a launcher and follow the loaded workflow exactly, including its context, guardrail, mandatory-check, artifact, and failure requirements.",
    "Do not execute shell commands merely to load Poimen context.",
    ...(catalogEntry.kind === "router"
      ? ["The selected workflow owns all phase transitions. This router creates no separate authorization; preserve the selected workflow's manual or authorized-auto stop behavior."]
      : catalogEntry.kind === "delivery"
      ? ["For manual mode, stop after this workflow. For persisted auto mode, let neutral lifecycle orchestration evaluate and perform only an authorized transition; never invoke another native command implicitly."]
      : ["Stop after this one workflow and do not invoke another workflow."]),
  ].join(" ");

  return [
    `# poimen:generated source=${sourceContract} renderer=gemini-cli/command-rendering`,
    `name = ${JSON.stringify(commandName)}`,
    `description = ${JSON.stringify(renderTokens(description, ns, sourceContract))}`,
    `prompt = ${tomlMultiline(renderTokens(prompt.replaceAll("{{args}}", "__POIMEN_NATIVE_ARGS__"), ns, sourceContract).replaceAll("__POIMEN_NATIVE_ARGS__", "{{args}}"))}`,
    "",
  ].join("\n");
}

function tomlMultiline(value: string): string {
  return `"""\n${value.replace(/"""/g, '\\"\\"\\"')}\n"""`;
}
