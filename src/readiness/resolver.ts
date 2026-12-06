import * as fs from "node:fs";
import * as path from "node:path";
import { checkGitPrerequisite } from "../utils/git-prerequisite.js";
import { parse as parseYaml } from "yaml";
import { loadAdapterDescriptor, loadFramework } from "../config/framework-loader.js";
import { readNormalizedOperatingIdentity } from "../config/scope.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath, renderTokens } from "../framework/paths.js";
import { withProjectIntegrationCatalog } from "../integrations/project-catalog.js";
import { isTaskTerminal } from "../lifecycle/task-closure.js";
import { validateKnowledgeRoot } from "../knowledge/validator.js";
import { RepositoryRouteError, resolveRepositoryFile, resolveRepositoryTarget } from "../context/repository-router.js";
import { sameCanonicalPath } from "../workspace/repo-binding.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import type { FrameworkContext } from "../types/index.js";
import { nativeWorkspaceKnowledgeCommand } from "../ui/native-handoff.js";
import { validateConfigurationState, type ConfigurationFinding } from "../commands/resource-commands.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

export type KnowledgeReadinessState = "absent" | "partial" | "draft" | "approved" | "stale" | "conflicted" | "invalid" | "unavailable";

export interface NativeActionCommand {
  agentId: string;
  agent: string;
  command: string;
}

export interface RepositoryReadiness {
  id: string;
  registration: "ready" | "disabled";
  binding: "ready" | "missing" | "unavailable" | "not-applicable";
  bindingPath?: string;
  knowledge: KnowledgeReadinessState;
  knowledgeLabel: string;
  coverage?: string;
  detail?: string;
}

export interface ActiveTaskReadiness {
  id: string;
  mode: "manual" | "auto";
  phase: string;
  disposition: string;
  autoStatus: string;
  pauseReason?: string;
}

export interface ReadinessNextAction {
  kind: "setup" | "repair-config" | "repair-agent" | "add-repo" | "bind-repo" | "workspace-knowledge" | "review-knowledge" | "refresh-knowledge" | "requirements" | "resume-task" | "human-review" | "none";
  title: string;
  detail: string;
  surface: "TERMINAL" | "AI CODING AGENT" | "HUMAN";
  commands: NativeActionCommand[];
  warning?: string;
}

export interface PoimenReadiness {
  configured: boolean;
  root: string;
  ns?: NamespaceContext;
  ctx?: FrameworkContext;
  project?: any;
  local?: any;
  identity?: ReturnType<typeof readNormalizedOperatingIdentity>;
  configuration: { valid: boolean; findings: ConfigurationFinding[] };
  blockers: string[];
  optional: {
    modelMappings: string;
    integrations: string;
    profiles: string;
    skills: string;
    contextStrategy: string;
  };
  enabledAgents: Array<{ id: string; product: string; available: boolean; materialized: boolean }>;
  integrationReadiness: Array<{ id: string; agent: string; status: string }>;
  repositories: RepositoryReadiness[];
  activeTasks: ActiveTaskReadiness[];
  next: ReadinessNextAction;
}

export function resolvePoimenReadiness(cwd: string): PoimenReadiness {
  const readiness = resolveConfiguredReadiness(cwd);
  const gitFailure = checkGitPrerequisite(cwd);
  if (!gitFailure) return readiness;
  return { ...readiness, blockers: unique([gitFailure.message, ...readiness.blockers]) };
}

function resolveConfiguredReadiness(cwd: string): PoimenReadiness {
  const root = path.resolve(cwd);
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") {
    return {
      configured: false,
      root,
      configuration: { valid: false, findings: [] },
      blockers: [discovery.status === "conflict" ? discovery.reason : "Poimen is not configured in this repository."],
      optional: emptyOptional(), enabledAgents: [], integrationReadiness: [], repositories: [], activeTasks: [],
      next: terminalNext("setup", "Configure Poimen", "Run first-time configuration in this repository.", "poimen setup"),
    };
  }

  const ns = discovery.ns;
  const configuration = validateConfigurationState(root);
  let project: any;
  let local: any;
  let ctx: FrameworkContext;
  try {
    project = readBoundedYaml(path.join(root, projectPath(ns, "project.yaml")));
    const localFile = path.join(root, localPath(ns, "config.yaml"));
    local = fs.existsSync(localFile) ? readBoundedYaml(localFile) : {};
    ctx = withProjectIntegrationCatalog(loadFramework(), root, ns);
  } catch (error) {
    return {
      configured: true, root, ns,
      configuration: { valid: false, findings: configuration.findings },
      blockers: [error instanceof Error ? error.message : String(error)], optional: emptyOptional(),
      enabledAgents: [], integrationReadiness: [], repositories: [], activeTasks: [],
      next: terminalNext("repair-config", "Repair Poimen configuration", "Configuration could not be read safely.", "poimen config validate"),
    };
  }

  const identity = readNormalizedOperatingIdentity(project);
  const enabledAgents = Object.entries<any>(project.ai_agents ?? {}).filter(([id, policy]) => policy?.enabled && ctx.adapterCatalog[id]?.release_support === "beta").map(([id]) => {
    const available = Boolean(local.agents?.[id]?.available);
    return { id, product: String(ctx.adapterCatalog[id]?.product ?? id), available, materialized: workspaceKnowledgeMaterialized(root, ctx, ns, id) };
  });
  const usableAgents = enabledAgents.filter((agent) => agent.available && agent.materialized);
  const blockers = configuration.findings.filter((finding) => finding.status === "invalid").map((finding) => finding.message);
  if (!usableAgents.length) blockers.push("No enabled coding agent is both locally available and materialized for Poimen Workspace Knowledge.");

  const repositories = resolveRepositories(root, ns, project, local, identity);
  const taskState = readActiveTasks(root, ns, ctx);
  const activeTasks = taskState.tasks;
  blockers.push(...taskState.blockers);
  const optional = resolveOptional(project, local);
  const integrationReadiness = resolveIntegrationReadiness(ctx, project, local);
  const next = resolveNext(ctx, ns, project, identity, usableAgents, repositories, activeTasks, blockers);
  return {
    configured: true, root, ns, ctx, project, local, identity,
    configuration: { valid: !configuration.findings.some((finding) => finding.status === "invalid"), findings: configuration.findings },
    blockers: unique(blockers), optional, enabledAgents, integrationReadiness, repositories, activeTasks, next,
  };
}

function resolveRepositories(root: string, ns: NamespaceContext, project: any, local: any, identity: any): RepositoryReadiness[] {
  const repoIds = identity?.mode === "workspace" && identity.workspaceRole === "root"
    ? (project.workspace?.repos ?? []).map((repo: any) => String(repo.id))
    : [String(identity?.repoId ?? project.repo?.id ?? "current-repository")];
  return repoIds.map((repoId: string) => repositoryReadinessFromRoute(root, ns, project, local, repoId));
}

function repositoryReadinessFromRoute(root: string, ns: NamespaceContext, project: any, local: any, repoId: string): RepositoryReadiness {
  const configuredPath = local.repo_connections?.[repoId]?.path;
  try {
    const route = resolveRepositoryTarget({ controlRoot: root, namespace: ns.id, project, local }, repoId);
    if (route.placement === "reference-only") {
      return { id: repoId, registration: "ready", binding: "ready", ...(configuredPath ? { bindingPath: configuredPath } : {}), knowledge: "unavailable", knowledgeLabel: "Reference only", detail: "Persistent knowledge is not stored in this repository." };
    }
    const knowledgeRoot = path.dirname(resolveRepositoryFile(route.root, route.indexRelativePath));
    return { ...knowledgeForRoot(repoId, knowledgeRoot, sameCanonicalPath(route.root, fs.realpathSync.native(root)) ? "not-applicable" : "ready"), ...(configuredPath ? { bindingPath: configuredPath } : {}) };
  } catch (error) {
    if (error instanceof RepositoryRouteError) {
      const disabled = error.code === "disabled";
      const missing = error.code === "binding-missing";
      return {
        id: repoId,
        registration: disabled ? "disabled" : "ready",
        binding: disabled ? (configuredPath ? "ready" : "missing") : missing ? "missing" : "unavailable",
        ...(configuredPath ? { bindingPath: configuredPath } : {}),
        knowledge: missing || disabled ? "absent" : "unavailable",
        knowledgeLabel: missing || disabled ? "Not initialized" : "Unavailable",
        detail: error.message,
      };
    }
    return { id: repoId, registration: "ready", binding: "unavailable", ...(configuredPath ? { bindingPath: configuredPath } : {}), knowledge: "unavailable", knowledgeLabel: "Unavailable", detail: error instanceof Error ? error.message : String(error) };
  }
}

const COMPLETE_COVERAGE = /^(complete|full)(?![\p{L}\p{N}_-])/iu;

function knowledgeForRoot(id: string, knowledgeRoot: string, binding: RepositoryReadiness["binding"]): RepositoryReadiness {
  if (!fs.existsSync(knowledgeRoot)) return { id, registration: "ready", binding, knowledge: "absent", knowledgeLabel: "Not initialized" };
  const validation = validateKnowledgeRoot(knowledgeRoot, id, false);
  const metadata = readKnowledgeMetadata(path.join(knowledgeRoot, "index.md"));
  const persisted = String(metadata?.status ?? "draft") as KnowledgeReadinessState;
  const coverage = validation.coverage ?? undefined;
  if (validation.status === "invalid") return { id, registration: "ready", binding, knowledge: "invalid", knowledgeLabel: "Invalid", coverage, detail: validation.errors[0] };
  if (persisted === "conflicted") return { id, registration: "ready", binding, knowledge: "conflicted", knowledgeLabel: "Conflicted", coverage };
  if (persisted === "stale") return { id, registration: "ready", binding, knowledge: "stale", knowledgeLabel: "Stale", coverage };
  // Complete-repo coverage is recorded as `full` or `complete`, optionally followed by a
  // precise detail (`Full — all 5 tracked files inspected (...)`); see the Workspace Knowledge
  // coverage rules. Bounded scans must never start with either word.
  const bounded = validation.scan_mode !== "full" || !COMPLETE_COVERAGE.test(coverage ?? "");
  if (bounded) return { id, registration: "ready", binding, knowledge: "partial", knowledgeLabel: `Partially initialized (${persisted})`, coverage: coverage ?? `${validation.scan_mode ?? "bounded"} scan` };
  const label = persisted === "approved" ? "Approved" : "Draft";
  return { id, registration: "ready", binding, knowledge: ["approved", "stale"].includes(persisted) ? persisted : "draft", knowledgeLabel: label, coverage };
}

function readKnowledgeMetadata(file: string): any {
  if (!fs.existsSync(file)) return undefined;
  const text = readBoundedText(file, MAX_REPOSITORY_TEXT_BYTES, "resolver.ts input");
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return undefined;
  try { return parseYaml(match[1]!); } catch { return undefined; }
}

function readActiveTasks(root: string, ns: NamespaceContext, ctx: FrameworkContext): { tasks: ActiveTaskReadiness[]; blockers: string[] } {
  const taskRoot = path.join(root, ns.tasksDir);
  if (!fs.existsSync(taskRoot) || !fs.statSync(taskRoot).isDirectory()) return { tasks: [], blockers: [] };
  const tasks: ActiveTaskReadiness[] = [];
  const blockers: string[] = [];
  const schemas = new SchemaValidator(ctx);
  for (const entry of fs.readdirSync(taskRoot, { withFileTypes: true }).filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(taskRoot, entry.name, "manifest.yaml");
    if (!fs.existsSync(file)) continue;
    try {
      const manifest: any = readBoundedYaml(file);
      schemas.assertValid("task-manifest.schema.json", manifest, `${ns.tasksDir}/${entry.name}/manifest.yaml`);
      if (isTaskTerminal(manifest)) continue;
      tasks.push({
        id: String(manifest.task?.id ?? entry.name), mode: manifest.lifecycle?.execution_mode === "auto" ? "auto" : "manual",
        phase: String(manifest.lifecycle?.current_phase ?? "unknown"), disposition: String(manifest.lifecycle?.disposition?.state ?? "none"),
        autoStatus: String(manifest.lifecycle?.auto_run?.status ?? "not-requested"),
        ...(manifest.lifecycle?.auto_run?.pause_reason ? { pauseReason: String(manifest.lifecycle.auto_run.pause_reason) } : {}),
      });
    } catch (error) {
      blockers.push(`Task manifest ${entry.name} is malformed or invalid; repair it before starting or resuming lifecycle work: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (tasks.length > 1) blockers.push(`Multiple non-terminal tasks exist (${tasks.map((task) => task.id).join(", ")}); Poimen cannot select one implicitly. Close or repair task state before continuing.`);
  return { tasks, blockers };
}

function resolveNext(ctx: FrameworkContext, ns: NamespaceContext, project: any, identity: any, agents: Array<{ id: string; product: string }>, repos: RepositoryReadiness[], tasks: ActiveTaskReadiness[], blockers: string[]): ReadinessNextAction {
  if (blockers.some((item) => item.startsWith("Task manifest ") || item.startsWith("Multiple non-terminal tasks"))) {
    return terminalNext("repair-config", "Repair active task state", "Poimen cannot safely determine one current task. Repair or close the reported manifests, then inspect again.", "poimen status");
  }
  if (blockers.some((item) => !item.startsWith("No enabled coding agent"))) return terminalNext("repair-config", "Repair Poimen configuration", "Resolve configuration errors before semantic work.", "poimen config validate");
  if (!agents.length) return terminalNext("repair-agent", "Repair coding-agent readiness", "Enable, materialize, and locally check at least one coding agent.", "poimen agent status");
  if (identity?.mode === "workspace" && identity.workspaceRole === "root" && repos.length === 0) return terminalNext("add-repo", "Register a source repository", "This workspace has no source repositories yet.", "poimen repo add");
  const active = tasks[0];
  if (active) return taskNext(ctx, ns, agents, active);
  const enabledRepos = repos.filter((repo) => repo.registration === "ready");
  if (!enabledRepos.length) {
    const repo = repos[0]!;
    const command = repo.binding === "ready" ? `poimen repo enable ${repo.id}` : `poimen repo update ${repo.id} --path <path>`;
    return terminalNext("bind-repo", "Enable a source repository", "No registered source repository is currently enabled and ready for work.", command);
  }
  const readyRepos = enabledRepos.filter((repo) => (repo.binding === "ready" || repo.binding === "not-applicable") && repo.knowledge !== "unavailable");
  if (!readyRepos.length) {
    const repo = enabledRepos.find((item) => item.binding !== "ready") ?? enabledRepos[0]!;
    const referenceOnly = repo.binding === "ready" && repo.knowledge === "unavailable";
    return terminalNext("bind-repo", referenceOnly ? "Choose persistent knowledge placement" : "Repair repository binding", referenceOnly ? `Repository ${repo.id} is reference-only; select target-repo placement before persistent Workspace Knowledge.` : `Repository ${repo.id} needs an available machine-local path before Workspace Knowledge.`, referenceOnly ? `poimen repo update ${repo.id} --knowledge-placement target-repo` : `poimen repo update ${repo.id} --path <path>`);
  }
  const target = readyRepos.find((repo) => repo.knowledge === "absent") ?? readyRepos.find((repo) => ["invalid", "conflicted"].includes(repo.knowledge)) ?? readyRepos.find((repo) => ["draft", "partial"].includes(repo.knowledge)) ?? readyRepos.find((repo) => repo.knowledge === "stale") ?? readyRepos[0]!;
  const registered = identity?.mode === "workspace" && identity.workspaceRole === "root";
  if (target.knowledge === "absent") {
    return { kind: "workspace-knowledge", title: "Establish repository knowledge", detail: `Choose ONE enabled coding agent for ${target.id}. Run one Workspace Knowledge command, not all of them.`, surface: "AI CODING AGENT", commands: agents.map((agent) => ({ agentId: agent.id, agent: agent.product, command: nativeWorkspaceKnowledgeCommand(ctx, ns, agent.id, registered ? "registered" : "here")!.replace("<repo-id>", target.id) })) };
  }
  if (["invalid", "conflicted"].includes(target.knowledge)) return terminalNext("review-knowledge", "Repair repository knowledge", `${target.id} knowledge is ${target.knowledge}; validate and revise it before approval.`, `poimen knowledge validate${registered ? ` --repository-id ${target.id}` : ""}`);
  if (["draft", "partial"].includes(target.knowledge)) return { kind: "review-knowledge", title: "Review draft repository knowledge", detail: `${target.id} knowledge is ${target.knowledgeLabel}${target.coverage ? `; coverage: ${target.coverage}` : ""}. Approve it, or start Requirements with an explicit draft-knowledge warning.`, warning: "Draft or partial knowledge is not human-approved; Requirements may continue but must preserve that warning.", surface: "AI CODING AGENT", commands: agents.flatMap((agent) => [nativeAction(ctx, ns, agent, "knowledge-approve", registered ? ` repo --id ${target.id}` : " --here"), nativeAction(ctx, ns, agent, "requirements", registered ? ` "<request>" --repo ${target.id}` : ' "<request>"')]) };
  if (target.knowledge === "stale") return terminalNext("refresh-knowledge", "Refresh stale repository knowledge", `Refresh ${target.id}; changed approved items return to draft for review.`, `poimen knowledge refresh${registered ? ` --repo ${target.id}` : ""}`);
  return requirementsNext(ctx, ns, agents, target.id, registered);
}

function requirementsNext(ctx: FrameworkContext, ns: NamespaceContext, agents: Array<{ id: string; product: string }>, repoId: string, registered: boolean): ReadinessNextAction {
  return { kind: "requirements", title: "Ready for delivery", detail: "Manual is recommended for a first task. Auto must be explicitly selected and still pauses for required human input and final human review.", surface: "AI CODING AGENT", commands: agents.flatMap((agent) => [nativeAction(ctx, ns, agent, "requirements", ` "<request>"${registered ? ` --repo ${repoId}` : ""}`), nativeAction(ctx, ns, agent, "requirements", ` --mode auto "<request>"${registered ? ` --repo ${repoId}` : ""}`)]) };
}

function taskNext(ctx: FrameworkContext, ns: NamespaceContext, agents: Array<{ id: string; product: string }>, task: ActiveTaskReadiness): ReadinessNextAction {
  if (task.phase === "human-review") return { kind: "human-review", title: "Complete human review", detail: `Task ${task.id} is waiting for its final human decision.`, surface: "HUMAN", commands: agents.map((agent) => nativeAction(ctx, ns, agent, "approve", ` --task ${task.id}`)) };
  const workflow: Record<string, string> = { requirements: "requirements", analysis: "analysis", clarification: "clarify", plan: "plan", tasks: "tasks", implementation: "implement", testing: "test", review: "reviewer" };
  const id = workflow[task.phase] ?? task.phase;
  const paused = task.mode === "auto" && task.autoStatus === "paused";
  return { kind: "resume-task", title: paused ? "Resume paused task" : "Continue active task", detail: `Task ${task.id} · ${task.mode} · ${task.phase}${task.pauseReason ? ` · ${task.pauseReason}` : ""}`, surface: "AI CODING AGENT", commands: agents.map((agent) => nativeAction(ctx, ns, agent, id, paused ? " --resume" : "")) };
}

function nativeAction(ctx: FrameworkContext, ns: NamespaceContext, agent: { id: string; product: string }, workflow: string, suffix: string): NativeActionCommand {
  const prefix = String(ctx.adapterCatalog[agent.id]?.native_invocation_prefix ?? "/");
  return { agentId: agent.id, agent: agent.product, command: `${prefix}${ns.skillPrefix}-${workflow}${suffix}` };
}

function workspaceKnowledgeMaterialized(root: string, ctx: FrameworkContext, ns: NamespaceContext, agentId: string): boolean {
  try {
    const descriptor = loadAdapterDescriptor(ctx, agentId) as any;
    const workflowFile = (descriptor.generated_files ?? []).find((entry: any) => {
      if (typeof entry.path !== "string") return false;
      const rel = renderTokens(entry.path, ns, `${agentId} generated path`);
      return rel.includes(`${ns.skillPrefix}-knowledge/`) || rel.endsWith(`${ns.skillPrefix}-knowledge.toml`);
    });
    return Boolean(workflowFile && fs.existsSync(path.join(root, renderTokens(workflowFile.path, ns, `${agentId} workspace-knowledge materialization`))));
  } catch { return false; }
}

function resolveOptional(project: any, local: any): PoimenReadiness["optional"] {
  const agents = Object.entries<any>(project.ai_agents ?? {}).filter(([, policy]) => policy?.enabled).map(([id]) => id);
  const mappings = agents.flatMap((id) => Object.entries<any>(local.agents?.[id]?.model_mapping ?? {}));
  const verified = agents.flatMap((id) => Object.values<any>(local.agents?.[id]?.model_mapping_verification ?? {})).filter((item) => item?.status === "passed").length;
  const integrations = Object.entries<any>(project.integrations?.connections ?? {}).filter(([, item]) => item?.enabled);
  let pending = 0;
  for (const [id, connection] of integrations) for (const agent of connection.allowed_agents ?? []) if (local.integration_readiness?.[id]?.agents?.[agent]?.status !== "verified") pending += 1;
  return {
    modelMappings: mappings.length ? `${mappings.length} configured; ${verified} locally attested. Optional for Workspace Knowledge.` : "Optional — not configured. Coding agents may use native model selection.",
    integrations: integrations.length ? `${integrations.length} selected; ${pending} agent-specific native readiness item${pending === 1 ? "" : "s"} pending. Optional for Workspace Knowledge.` : "Optional — none selected. Add later: poimen integration add",
    profiles: (project.profiles?.enabled ?? []).length ? `${project.profiles.enabled.length} active (advisory).` : "Optional — none active.",
    skills: "Optional customization — inspect with poimen skill list.",
    contextStrategy: `${project.context?.mode ?? "knowledge-aware"} — optional cross-cutting customization.`,
  };
}

function resolveIntegrationReadiness(ctx: FrameworkContext, project: any, local: any): PoimenReadiness["integrationReadiness"] {
  const rows: PoimenReadiness["integrationReadiness"] = [];
  for (const [id, connection] of Object.entries<any>(project.integrations?.connections ?? {})) {
    if (!connection?.enabled) continue;
    for (const agentId of connection.allowed_agents ?? []) {
      if (ctx.adapterCatalog[agentId]?.release_support !== "beta") continue;
      rows.push({
      id,
      agent: String(ctx.adapterCatalog[agentId]?.product ?? agentId),
      status: String(local.integration_readiness?.[id]?.agents?.[agentId]?.status ?? "not-configured"),
      });
    }
  }
  return rows.sort((a, b) => a.id.localeCompare(b.id) || a.agent.localeCompare(b.agent));
}

function terminalNext(kind: ReadinessNextAction["kind"], title: string, detail: string, command: string): ReadinessNextAction {
  return { kind, title, detail, surface: "TERMINAL", commands: [{ agentId: "terminal", agent: "TERMINAL", command }] };
}

function emptyOptional(): PoimenReadiness["optional"] { return { modelMappings: "Unavailable", integrations: "Unavailable", profiles: "Unavailable", skills: "Unavailable", contextStrategy: "Unavailable" }; }
function unique(values: string[]): string[] { return [...new Set(values)]; }
