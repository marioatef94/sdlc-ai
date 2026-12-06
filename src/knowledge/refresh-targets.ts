import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { projectPath } from "../framework/paths.js";
import { CliError } from "../types/index.js";
import {
  resolveKnowledgeValidationTarget,
  type KnowledgeValidationTarget,
} from "./target-resolver.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export interface RefreshTargetResolution {
  repositoryId: string;
  target: KnowledgeValidationTarget | null;
  unavailableReason: string | null;
}

/**
 * Enumerate the repository knowledge targets a `refresh-knowledge` invocation
 * must cover, reusing `resolveKnowledgeValidationTarget` per repository — never
 * a second resolution mechanism. `--repo <id>` resolves exactly one target (the
 * same routing `knowledge validate --repository-id` uses). `--all` enumerates
 * every `enabled` registered workspace repository (or, in standalone mode, the
 * single configured repository) and resolves each independently: a binding
 * failure for one repository is reported as `unavailable` for that repository
 * only and never aborts the others (PG-003, PG-004).
 */
export function resolveRefreshTargets(
  cwd: string,
  options: { repositoryId?: string; all?: boolean },
): RefreshTargetResolution[] {
  if (options.repositoryId && options.all) {
    throw new CliError("Provide either --repo <repo-id> or --all, not both.");
  }

  if (options.repositoryId) {
    return [resolveOne(cwd, options.repositoryId)];
  }

  if (!options.all) {
    // No selector: the current configured (standalone or control) repository.
    return [resolveOne(cwd, undefined)];
  }

  const controlRoot = path.resolve(cwd);
  const discovery = discoverNamespace(controlRoot);
  if (discovery.status === "conflict") throw new CliError(discovery.reason);
  if (discovery.status !== "configured") {
    throw new CliError("No configured Poimen namespace was found in this repository.");
  }

  const identity = discovery.manifest.identity;
  if (identity?.mode !== "workspace" || identity.workspace?.role !== "root") {
    // Standalone (or a non-root workspace member): --all means the one configured repository.
    return [resolveOne(cwd, undefined)];
  }

  const projectFile = path.join(controlRoot, projectPath(discovery.ns, "project.yaml"));
  if (!fs.existsSync(projectFile)) {
    throw new CliError(`The control project configuration is missing: ${projectFile}`);
  }
  const project = readBoundedYaml(projectFile);
  const registered: Array<{ id: string; enabled?: boolean }> = Array.isArray(project?.workspace?.repos)
    ? project.workspace.repos
    : [];
  const enabledIds = registered.filter((repo) => repo?.id && repo.enabled !== false).map((repo) => repo.id);

  if (!enabledIds.length) {
    throw new CliError("No enabled registered repositories were found in this workspace.");
  }

  return enabledIds.map((repositoryId) => resolveOne(cwd, repositoryId));
}

function resolveOne(cwd: string, repositoryId: string | undefined): RefreshTargetResolution {
  try {
    const target = resolveKnowledgeValidationTarget(cwd, repositoryId);
    return { repositoryId: target.targetRepositoryId, target, unavailableReason: null };
  } catch (error) {
    return {
      repositoryId: repositoryId ?? "unknown",
      target: null,
      unavailableReason: error instanceof Error ? error.message : String(error),
    };
  }
}
