import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { CliError } from "../types/index.js";
import type { ContextDiagnostic, ResolvedRepositoryRoute, RepositoryPlacement, TaskRepositoryScope } from "./types.js";
import { knowledgeIndexRelative, projectDirFor } from "../knowledge/placement.js";

export interface RepositoryRouteInput {
  controlRoot: string;
  namespace: string;
  project: any;
  local: any;
  taskRuntime?: any;
}

export type RepositoryRouteErrorCode =
  | "unregistered"
  | "disabled"
  | "binding-missing"
  | "binding-unavailable"
  | "binding-invalid";

export class RepositoryRouteError extends CliError {
  constructor(public readonly code: RepositoryRouteErrorCode, message: string) {
    super(message);
  }
}

export function normalizeKnowledgePlacementPolicy(value: unknown): RepositoryPlacement {
  if (value === "control-repo-routing-only" || value === "reference-only") return "reference-only";
  if (value === undefined || value === "target-repo") return "target-repo";
  throw new CliError(`Unsupported knowledge-placement policy "${String(value)}".`);
}

export function resolveRepositoryRoutes(input: RepositoryRouteInput & {
  repositories: TaskRepositoryScope;
}): { routes: ResolvedRepositoryRoute[]; diagnostics: ContextDiagnostic[]; blocked: string[]; unavailable: string[]; proposals: Array<{ candidate_repo: string; from_repo: string; reason: string }> } {
  const diagnostics: ContextDiagnostic[] = [];
  const blocked: string[] = [];
  const unavailable: string[] = [];
  const proposals: Array<{ candidate_repo: string; from_repo: string; reason: string }> = [];
  const requested = [input.repositories.primary, ...(input.repositories.supporting ?? [])];
  if (!input.repositories.primary) throw new CliError("Task repository scope requires one primary repository ID.");
  if (new Set(requested).size !== requested.length) throw new CliError("Task repository scope contains duplicate repository IDs.");

  const controlRepoId = input.project?.repo?.id;
  const registered = new Map<string, any>((input.project?.workspace?.repos ?? []).map((repo: any) => [repo.id, repo]));
  const routes: ResolvedRepositoryRoute[] = [];
  for (const repoId of requested) {
    const isControlRepo = repoId === controlRepoId;
    const repo = registered.get(repoId);
    if (!isControlRepo && (!repo || repo.enabled === false)) {
      blocked.push(repoId);
      diagnostics.push({ state: "blocked", repo_id: repoId, reasons: [repo ? "repository is disabled" : "repository is outside the registered workspace"] });
      continue;
    }
    try {
      const route = resolveRepositoryTarget(input, repoId);
      routes.push(route);
      for (const relationship of route.relationships) {
        if (relationship?.status !== "approved" || requested.includes(relationship.repo_id)) continue;
        proposals.push({ candidate_repo: relationship.repo_id, from_repo: repoId, reason: "approved one-hop repository relationship" });
        diagnostics.push({ state: "proposed", repo_id: relationship.repo_id, reasons: [`relationship from ${repoId} may justify explicit scope expansion`] });
      }
    } catch (error) {
      unavailable.push(repoId);
      diagnostics.push({ state: "unavailable", repo_id: repoId, reasons: [error instanceof Error ? error.message : String(error)] });
    }
  }
  return { routes, diagnostics, blocked, unavailable, proposals };
}

/** Resolve one stable repository ID through the control registry and local bindings. */
export function resolveRepositoryTarget(input: RepositoryRouteInput, repoId: string): ResolvedRepositoryRoute {
  const controlRepoId = input.project?.repo?.id;
  if (!controlRepoId) throw new CliError("The control project does not declare repo.id.");
  const isControlRepo = repoId === controlRepoId;
  const repo = (input.project?.workspace?.repos ?? []).find((entry: any) => entry?.id === repoId);
  if (!isControlRepo && !repo) throw new RepositoryRouteError("unregistered", `Repository "${repoId}" is not registered in this workspace.`);
  if (!isControlRepo && repo.enabled === false) throw new RepositoryRouteError("disabled", `Repository "${repoId}" is disabled in this workspace.`);

  const runtimeWorktree = Array.isArray(input.taskRuntime?.worktrees)
    ? input.taskRuntime.worktrees.find((entry: any) => entry?.repo_id === repoId)
    : undefined;
  if (isControlRepo && !runtimeWorktree) {
    return {
      repoId,
      root: canonicalDirectory(input.controlRoot, repoId),
      placement: "target-repo",
      indexRelativePath: knowledgeIndexRelative(input.project.workspace?.role === "member" ? "member" : "control", projectDirFor(input.namespace))!,
      relationships: [],
    };
  }

  const configuredPath = runtimeWorktree?.path ?? input.local?.repo_connections?.[repoId]?.path;
  if (!configuredPath) throw new RepositoryRouteError("binding-missing", `Repository "${repoId}" has no machine-local repository binding.`);
  const root = canonicalDirectory(path.resolve(input.controlRoot, configuredPath), repoId, true);
  if (runtimeWorktree?.branch) {
    const branch = spawnSync("git", ["-C", root, "symbolic-ref", "--quiet", "--short", "HEAD"], { encoding: "utf8", shell: false, timeout: 10_000 });
    if (branch.status !== 0 || branch.stdout.trim() !== runtimeWorktree.branch) {
      throw new CliError(`Repository "${repoId}" isolated worktree is not on recorded branch "${runtimeWorktree.branch}".`);
    }
  }
  const placement = isControlRepo ? "target-repo" : normalizeKnowledgePlacementPolicy(repo.knowledge?.placement_policy);
  const relationships = isControlRepo ? [] : Array.isArray(repo.relationships) ? repo.relationships : [];
  return {
    repoId,
    root,
    placement,
    indexRelativePath: knowledgeIndexRelative(isControlRepo ? "control" : "member", projectDirFor(input.namespace))!,
    relationships,
  };
}

function canonicalDirectory(candidate: string, repoId: string, requireGit = false): string {
  if (!fs.existsSync(candidate)) throw new RepositoryRouteError("binding-unavailable", `Repository "${repoId}" binding does not exist.`);
  let root: string;
  try { root = fs.realpathSync.native(candidate); }
  catch (error) { throw new RepositoryRouteError("binding-unavailable", `Repository "${repoId}" binding is unavailable: ${error instanceof Error ? error.message : String(error)}`); }
  if (!fs.statSync(root).isDirectory()) throw new RepositoryRouteError("binding-invalid", `Repository "${repoId}" binding is not a directory.`);
  if (requireGit) {
    const git = spawnSync("git", ["-C", root, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8", shell: false, timeout: 10_000 });
    if (git.status !== 0 || git.stdout.trim() !== "true") throw new RepositoryRouteError("binding-invalid", `Repository "${repoId}" binding is not a valid Git worktree.`);
  }
  return root;
}

export function resolveRepositoryFile(root: string, relativePath: string): string {
  if (path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes("..")) throw new CliError(`Repository path traversal is forbidden: ${relativePath}`);
  // Use the same native canonicalizer for both sides of containment checks.
  // Windows can expose one directory through long and 8.3 path spellings; mixing
  // realpath implementations makes a valid child appear to escape its root.
  const nativeRoot = fs.realpathSync.native(root);
  const candidate = path.resolve(nativeRoot, relativePath);
  if (!isWithinDirectory(nativeRoot, candidate)) throw new CliError(`Repository path escapes registered root: ${relativePath}`);
  if (fs.existsSync(candidate)) {
    const canonicalRoot = fs.realpathSync.native(root);
    const canonicalCandidate = fs.realpathSync.native(candidate);
    if (!isWithinDirectory(canonicalRoot, canonicalCandidate)) throw new CliError(`Repository symlink escapes registered root: ${relativePath}`);
    return canonicalCandidate;
  }
  return candidate;
}

function isWithinDirectory(root: string, candidate: string): boolean {
  const canonicalRoot = process.platform === "win32" ? root.toLowerCase() : root;
  const canonicalCandidate = process.platform === "win32" ? candidate.toLowerCase() : candidate;
  return canonicalCandidate === canonicalRoot || canonicalCandidate.startsWith(`${canonicalRoot}${path.sep}`);
}
