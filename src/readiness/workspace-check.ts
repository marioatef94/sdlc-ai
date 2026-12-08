import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { probeRepo, sameCanonicalPath } from "../workspace/repo-binding.js";
import { resolveRepositoryTarget } from "../context/repository-router.js";
import { localPath } from "../framework/paths.js";
import { resolvePoimenReadiness, type KnowledgeReadinessState } from "./resolver.js";
import { CliError } from "../types/index.js";
import { safeDisplayText } from "../utils/public-text.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { effectiveReadiness } from "../integrations/capability-resolution.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export interface WorkspaceCheck {
  overall: "READY" | "READY WITH WARNINGS" | "BLOCKED";
  task_id: string | null;
  repositories: Array<{ id: string; state: string; branch: string | null; dirty: boolean | null; isolated_worktree: boolean; knowledge: KnowledgeReadinessState }>;
  agents: Array<{ id: string; state: string }>;
  integrations: Array<{ capability: string; state: "verified" | "configured" | "unavailable" | "permission-insufficient" | "not-required" }>;
  task_state: { active: string[]; auto_status: string | null; runtime: "available" | "missing" | "not-required" };
  blockers: string[];
  warnings: string[];
}

/** Once Implementation has started, edits on the task's own recorded branch are the task's work in progress. */
function isTaskDelivery(manifest: any, repoId: string, branch: string | null): boolean {
  const record = manifest?.source_control?.repositories?.find((entry: any) => entry?.repo_id === repoId);
  return Boolean(branch) && record?.branch === branch
    && ["implementation", "testing", "review", "ai-review", "human-review"].includes(manifest?.lifecycle?.current_phase);
}

/** Read-only operational preflight; it never chooses a dirty-worktree resolution. */
export function checkWorkspace(cwd: string, taskId?: string): WorkspaceCheck {
  const readiness = resolvePoimenReadiness(cwd);
  if (!readiness.configured || !readiness.ns || !readiness.project) throw new CliError(readiness.blockers.join("; "));
  const { ns, project, local = {}, root } = readiness;
  const controlCanonicalRoot = fs.realpathSync.native(root);
  const active = readiness.activeTasks.map((task) => task.id);
  const selected = taskId ?? (active.length === 1 ? active[0] : undefined);
  if (selected && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(selected)) throw new CliError("Invalid task ID.");
  const manifestFile = selected ? path.join(root, ns.tasksDir, selected, "manifest.yaml") : undefined;
  if (manifestFile && !fs.existsSync(manifestFile)) throw new CliError(`Task ${selected} has no manifest.`);
  const manifest: any = manifestFile ? readBoundedYaml(manifestFile) : undefined;
  const runtimeFile = selected ? path.join(root, localPath(ns, `tasks/${selected}/runtime.yaml`)) : undefined;
  const runtime: any = runtimeFile && fs.existsSync(runtimeFile) ? readBoundedYaml(runtimeFile) : undefined;
  if (readiness.ctx && manifest) new SchemaValidator(readiness.ctx).assertValid("task-manifest.schema.json", manifest, manifestFile!);
  if (readiness.ctx && runtime) new SchemaValidator(readiness.ctx).assertValid("task-runtime.schema.json", runtime, runtimeFile!);
  if (manifest && manifest.task?.id !== selected) throw new CliError(`Task manifest identity mismatch: ${selected}.`);
  if (runtime && runtime.task_id !== selected) throw new CliError(`Task runtime identity mismatch: ${selected}.`);
  const ids = selected ? [...new Set<string>([
    manifest?.repos?.primary, ...(manifest?.repos?.supporting ?? []), ...(manifest?.repos?.affected ?? []).map((repo: any) => repo.name),
    ...(manifest?.source_control?.repositories ?? []).map((repo: any) => repo.repo_id),
    ...(project?.mode === "workspace" ? [project?.repo?.id] : []),
  ].filter(Boolean))] : [...new Set<string>([project?.repo?.id, ...readiness.repositories.filter((repo) => repo.registration === "ready").map((repo) => repo.id)].filter(Boolean))];
  const blockers = [...readiness.blockers];
  const warnings: string[] = [];
  const repositories = ids.sort().map((id) => {
    const knowledge = readiness.repositories.find((repo) => repo.id === id)?.knowledge ?? "unavailable";
    let state = "available", branch: string | null = null, dirty: boolean | null = null;
    let isolated_worktree = false;
    try {
      const worktree = (runtime?.worktrees ?? []).find((item: any) => item.repo_id === id);
      isolated_worktree = Boolean(worktree);
      const route = resolveRepositoryTarget({ controlRoot: root, namespace: ns.id, project, local, taskRuntime: runtime }, id);
      const probe = probeRepo(root, route.root);
      if (probe.state !== "available") throw new Error(probe.reason ?? probe.state);
      branch = probe.gitBranch ?? null;
      dirty = Boolean(probe.gitStatus?.length);
      if (dirty) warnings.push(isTaskDelivery(manifest, id, branch)
        ? `${id}: uncommitted changes on task branch "${branch}"; expected during delivery, confirm they all belong to this task.`
        : `${id}: working tree is dirty; a human resolution is required before mutation.`);
      const identityFile = path.join(route.root, `.${ns.id}-project`, "project.yaml");
      if (!sameCanonicalPath(route.root, controlCanonicalRoot) && fs.existsSync(identityFile)) {
        const member: any = readBoundedYaml(identityFile);
        if (member?.repo?.id !== id || (member?.workspace?.id && member.workspace.id !== project?.workspace?.id) || member?.workspace?.role !== "member") {
          state = "identity-mismatch"; blockers.push(`${id}: bound repository identity does not match registration.`);
        }
      }
    } catch (error) {
      state = "unavailable"; blockers.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (id !== project?.repo?.id || project?.mode !== "workspace") {
      if (knowledge === "absent") {
        const registration = (project?.workspace?.repos ?? []).find((repo: any) => repo.id === id);
        const claimed = project?.mode === "workspace" ? ["initialized", "stale", "conflicted"].includes(registration?.knowledge?.initialization_status)
          : ["initialized-draft", "initialized-approved"].includes(project?.onboarding?.status);
        if (claimed) blockers.push(`${id}: knowledge is missing despite initialized project state.`);
        else warnings.push(`${id}: knowledge is not initialized.`);
      }
      if (["stale", "draft", "partial"].includes(knowledge)) warnings.push(`${id}: knowledge is ${knowledge}.`);
      if (["conflicted", "invalid", "unavailable"].includes(knowledge)) warnings.push(`${id}: knowledge is ${knowledge}.`);
    }
    return { id, state, branch, dirty, isolated_worktree, knowledge };
  });
  const requestedAgent = manifest?.capability_context?.agent;
  const agents = readiness.enabledAgents.filter((agent) => !requestedAgent || agent.id === requestedAgent)
    .map((agent) => ({ id: agent.id, state: agent.available && agent.materialized ? "available" : "unavailable" }));
  if (requestedAgent && !agents.some((agent) => agent.state === "available")) blockers.push(`Required coding agent ${requestedAgent} is unavailable.`);
  const requests = manifest?.capability_context?.requests ?? [];
  const integrations = requests.map((request: any) => {
    const capability = String(request.capability);
    const resolution = manifest?.capability_context?.resolution?.[capability];
    const connectionId = resolution?.connection;
    const connection = connectionId ? project.integrations?.connections?.[connectionId] : undefined;
    const native: string = connectionId && requestedAgent ? effectiveReadiness(local, connectionId, requestedAgent, capability) : "";
    const denied = (request.operations ?? []).some((operation: string) => ["prohibited", "approval-required"].includes(connection?.permissions?.[operation]));
    const state = !connection || !connection.enabled || connection.activation === "disabled" || !connection.capabilities?.includes(capability) || (requestedAgent && !connection.allowed_agents?.includes(requestedAgent)) || ["unavailable", "unsupported"].includes(native) ? "unavailable"
      : denied ? "permission-insufficient"
      : native === "verified" ? "verified" : "configured";
    if (state === "unavailable" || state === "permission-insufficient") blockers.push(`${capability}: required integration is ${state}.`);
    else if (state === "configured") warnings.push(`${capability}: native readiness has not been verified.`);
    return { capability, state } as WorkspaceCheck["integrations"][number];
  });
  if (!integrations.length) integrations.push({ capability: "task integrations", state: "not-required" });
  if (selected && !runtime) {
    const isolated = (manifest?.source_control?.repositories ?? []).some((repo: any) => repo.dirty_resolution === "isolated-worktree");
    if (isolated) blockers.push(`${selected}: isolated worktree mapping is missing from machine-local runtime state.`);
    else warnings.push(`${selected}: machine-local runtime record is missing.`);
  }
  if (active.length > 1 && !taskId) blockers.push("Multiple active tasks require explicit task selection.");
  const uniqueBlockers = [...new Set(blockers.map(safeDisplayText))];
  return { overall: uniqueBlockers.length ? "BLOCKED" : warnings.length ? "READY WITH WARNINGS" : "READY", task_id: selected ?? null,
    repositories, agents, integrations, task_state: { active, auto_status: manifest?.lifecycle?.auto_run?.status ?? null,
      runtime: selected ? runtime ? "available" : "missing" : "not-required" }, blockers: uniqueBlockers, warnings: [...new Set(warnings.map(safeDisplayText))] };
}
