import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { runConfigurationCommand, detectAdapterRuntime } from "./config-command.js";
import { loadAdapterDescriptor, loadFramework } from "../config/framework-loader.js";
import { DEFAULT_NAMESPACE_ID, validateNamespaceId } from "../framework/namespace.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { inferRepositoryId, inferWorkspaceId, readNormalizedOperatingIdentity, workspaceInference } from "../config/scope.js";
import { CliError, Deps, FrameworkContext } from "../types/index.js";
import { interactiveSetupPrompts, SetupPrompts } from "../ui/setup-prompts.js";
import { createTerminalPresentation } from "../ui/terminal.js";

export interface SetupOptions { dryRun: boolean; }

export async function runSetupCommand(
  cwd: string,
  opts: SetupOptions,
  deps: Deps,
  prompts: SetupPrompts = interactiveSetupPrompts,
  ctxOverride?: FrameworkContext,
): Promise<number> {
  try {
    return await runSetupWizard(cwd, opts, deps, prompts, ctxOverride);
  } catch (error) {
    if (!isPromptCancellation(error)) throw error;
    deps.out("Setup cancelled.");
    deps.out("No files were changed.");
    return 1;
  }
}

async function runSetupWizard(
  cwd: string,
  opts: SetupOptions,
  deps: Deps,
  prompts: SetupPrompts,
  ctxOverride?: FrameworkContext,
): Promise<number> {
  if (!deps.isInteractive()) {
    deps.err("poimen setup requires an interactive terminal.");
    deps.err("Use poimen config --agent <agent-id> --yes for deterministic or automated configuration.");
    return 1;
  }
  const ctx = ctxOverride ?? loadFramework();
  const root = path.resolve(cwd);
  const terminal = createTerminalPresentation();
  deps.out(terminal.wordmark());
  deps.out(terminal.line("muted", "AI-assisted engineering delivery"));
  deps.out("");

  const discovery = discoverNamespace(root);
  if (discovery.status === "conflict") throw new CliError(`Namespace conflict: ${discovery.reason}`);
  const existingProject = discovery.status === "configured"
    ? readYaml(path.join(root, projectPath(discovery.ns, "project.yaml")))
    : undefined;
  const existingLocal = discovery.status === "configured"
    ? readYaml(path.join(root, localPath(discovery.ns, "config.yaml")))
    : undefined;
  const existingIdentity = readNormalizedOperatingIdentity(existingProject);
  const descriptors = Object.entries(ctx.adapterCatalog).map(([id]) => loadAdapterDescriptor(ctx, id));
  const detections = descriptors.map((descriptor) => ({ descriptor, detection: detectAdapterRuntime(descriptor, deps) }));
  for (const { descriptor, detection } of detections) {
    const text = detection.installed
      ? `✓ ${descriptor.adapter.product} ${detection.version ?? ""} detected`.trim()
      : `◦ ${descriptor.adapter.product} not detected (verification pending)`;
    deps.out(terminal.line(detection.installed ? "success" : "warning", text));
  }
  deps.out("");

  const enabled = Object.entries<any>(existingProject?.ai_agents ?? {}).filter(([, value]) => value?.enabled).map(([id]) => id);
  const selectedAgents = await prompts.agents(detections.map(({ descriptor, detection }) => ({
    value: descriptor.adapter.id,
    name: `${descriptor.adapter.product}${detection.installed ? ` (${detection.version ?? "verified"})` : " (not locally verified)"}`,
    checked: enabled.includes(descriptor.adapter.id) || (enabled.length === 0 && detections.filter((x) => x.detection.installed).length === 1 && detection.installed),
  })));
  if (!selectedAgents.length) throw new CliError("Setup requires at least one selected AI coding agent. No files were changed.");

  const namespace = discovery.status === "configured" ? discovery.ns.id : await prompts.namespace(DEFAULT_NAMESPACE_ID);
  validateNamespaceId(namespace);
  const mode = existingIdentity?.mode ?? await prompts.mode("standalone");
  const repositoryInference = inferRepositoryId(root, existingProject);
  const repositoryId = repositoryInference?.confidence === "high"
    ? repositoryInference.value
    : await prompts.repositoryId(repositoryInference?.value);
  if (!repositoryId) throw new CliError("Repository ID is required. No files were changed.");

  let workspaceRole: "root" | "member" | undefined;
  let workspaceId: string | undefined;
  if (mode === "workspace") {
    workspaceRole = existingIdentity?.workspaceRole ?? await prompts.workspaceRole("root");
    const memberInference = workspaceRole === "member" ? workspaceInference(existingLocal) : undefined;
    const inferredWorkspace = memberInference?.status === "resolved"
      ? memberInference.candidate
      : inferWorkspaceId(root, workspaceRole, repositoryId, existingProject, existingLocal);
    workspaceId = inferredWorkspace?.confidence === "high" && memberInference?.status !== "ambiguous"
      ? inferredWorkspace.value
      : await prompts.workspaceId(inferredWorkspace?.value);
    if (!workspaceId) throw new CliError("Workspace ID is required for workspace mode. No files were changed.");
  }

  deps.out("Review setup");
  deps.out("------------");
  deps.out(`Namespace       ${namespace}`);
  deps.out(`Mode            ${mode}`);
  if (workspaceRole) deps.out(`Workspace role  ${workspaceRole}`);
  deps.out(`Repository ID   ${repositoryId}`);
  if (workspaceId) deps.out(`Workspace ID    ${workspaceId}`);
  deps.out(`Agents          ${selectedAgents.join(", ")}`);
  deps.out("");
  return runConfigurationCommand(root, {
    agents: selectedAgents,
    namespace,
    mode,
    workspaceRole,
    repositoryId,
    workspaceId,
    dryRun: opts.dryRun,
    yes: false,
    presentation: "setup",
  }, deps, ctx);
}

function readYaml(file: string): any | undefined {
  if (!fs.existsSync(file)) return undefined;
  return parseYaml(fs.readFileSync(file, "utf8"));
}

/** @inquirer/prompts 7.x documents Ctrl+C as an Error named ExitPromptError. */
export function isPromptCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === "ExitPromptError";
}
