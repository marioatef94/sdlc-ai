import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { CliError } from "../types/index.js";
import type { ContextDiagnostic, ResolvedRepositoryRoute, RepositoryPlacement, TaskRepositoryScope } from "./types.js";

export function normalizeKnowledgePlacementPolicy(value: unknown): RepositoryPlacement {
  if (value === "control-repo-routing-only" || value === "reference-only") return "reference-only";
  if (value === undefined || value === "target-repo") return "target-repo";
  throw new CliError(`Unsupported knowledge-placement policy "${String(value)}".`);
}

export function resolveRepositoryRoutes(input: {
  controlRoot: string;
  namespace: string;
  project: any;
  local: any;
  taskRuntime?: any;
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
    const runtimeWorktree = Array.isArray(input.taskRuntime?.worktrees)
      ? input.taskRuntime.worktrees.find((entry: any) => entry?.repo_id === repoId)
      : undefined;
    if (isControlRepo && !runtimeWorktree) {
      routes.push({ repoId, root: canonicalDirectory(input.controlRoot, repoId), placement: "target-repo", indexRelativePath: `.${input.namespace}-project/knowledge/index.md`, relationships: [] });
      continue;
    }
    const configuredPath = runtimeWorktree?.path ?? input.local?.repo_connections?.[repoId]?.path;
    if (!configuredPath) {
      unavailable.push(repoId);
      diagnostics.push({ state: "unavailable", repo_id: repoId, reasons: ["machine-local repository binding is missing"] });
      continue;
    }
    let root: string;
    try {
      root = canonicalDirectory(path.resolve(input.controlRoot, configuredPath), repoId, true);
      if (runtimeWorktree?.branch) {
        const branch = spawnSync("git", ["-C", root, "symbolic-ref", "--quiet", "--short", "HEAD"], { encoding: "utf8", shell: false, timeout: 10_000 });
        if (branch.status !== 0 || branch.stdout.trim() !== runtimeWorktree.branch) {
          throw new CliError(`Repository "${repoId}" isolated worktree is not on recorded branch "${runtimeWorktree.branch}".`);
        }
      }
    } catch (error) {
      unavailable.push(repoId);
      diagnostics.push({ state: "unavailable", repo_id: repoId, reasons: [error instanceof Error ? error.message : String(error)] });
      continue;
    }
    const placement = isControlRepo ? "target-repo" : normalizeKnowledgePlacementPolicy(repo.knowledge?.placement_policy);
    const relationships = isControlRepo ? [] : Array.isArray(repo.relationships) ? repo.relationships : [];
    routes.push({ repoId, root, placement, indexRelativePath: `.${input.namespace}-project/knowledge/index.md`, relationships });
    for (const relationship of relationships) {
      if (relationship?.status !== "approved" || requested.includes(relationship.repo_id)) continue;
      proposals.push({ candidate_repo: relationship.repo_id, from_repo: repoId, reason: "approved one-hop repository relationship" });
      diagnostics.push({ state: "proposed", repo_id: relationship.repo_id, reasons: [`relationship from ${repoId} may justify explicit scope expansion`] });
    }
  }
  return { routes, diagnostics, blocked, unavailable, proposals };
}

function canonicalDirectory(candidate: string, repoId: string, requireGit = false): string {
  if (!fs.existsSync(candidate)) throw new CliError(`Repository "${repoId}" binding does not exist.`);
  const root = fs.realpathSync.native(candidate);
  if (!fs.statSync(root).isDirectory()) throw new CliError(`Repository "${repoId}" binding is not a directory.`);
  if (requireGit) {
    const git = spawnSync("git", ["-C", root, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8", shell: false, timeout: 10_000 });
    if (git.status !== 0 || git.stdout.trim() !== "true") throw new CliError(`Repository "${repoId}" binding is not a valid Git worktree.`);
  }
  return root;
}

export function resolveRepositoryFile(root: string, relativePath: string): string {
  if (path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes("..")) throw new CliError(`Repository path traversal is forbidden: ${relativePath}`);
  const canonicalRoot = fs.realpathSync.native(root);
  const candidate = path.resolve(canonicalRoot, relativePath);
  if (!(candidate === canonicalRoot || candidate.startsWith(`${canonicalRoot}${path.sep}`))) throw new CliError(`Repository path escapes registered root: ${relativePath}`);
  if (fs.existsSync(candidate)) {
    const real = fs.realpathSync.native(candidate);
    if (!(real === canonicalRoot || real.startsWith(`${canonicalRoot}${path.sep}`))) throw new CliError(`Repository symlink escapes registered root: ${relativePath}`);
    return real;
  }
  return candidate;
}
