import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { assertRepoId, assertWorkspaceId, readCompleteCurrentIdentity, validateIdentity } from "../config/scope.js";
import { resolveRepositoryFile, resolveRepositoryTarget } from "../context/repository-router.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { CliError } from "../types/index.js";
import { resolveManagedPath } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { knowledgeRoleOf, knowledgeRootRelative } from "./placement.js";

export interface KnowledgeValidationTarget {
  controlRoot: string;
  workspaceId: string | null;
  controlRepositoryId: string | null;
  targetRepositoryId: string;
  targetRepositoryPath: string;
  targetKnowledgeRoot: string;
  projectDir: string;
  selectedByRepositoryId: boolean;
}

/**
 * Resolve the deterministic knowledge-validation target. Without a selector,
 * retain the configured current-repository behavior. With a selector, require
 * a workspace control repo and route the stable ID through its registry and
 * machine-local binding.
 */
export function resolveKnowledgeValidationTarget(
  cwd: string,
  repositoryId?: string,
): KnowledgeValidationTarget {
  const controlRoot = path.resolve(cwd);
  const discovery = discoverNamespace(controlRoot);
  if (discovery.status === "conflict") throw new CliError(discovery.reason);
  if (discovery.status !== "configured") {
    throw new CliError(
      repositoryId
        ? "No configured Poimen control repository was found here. Run from the workspace control repository and provide --repository-id <registered-repository-id>."
        : "No configured Poimen namespace was found in this repository. For a workspace member, run from the control repository with --repository-id <registered-repository-id>; do not create duplicate member configuration.",
    );
  }

  const manifestIdentity = discovery.manifest.identity;
  if (!manifestIdentity?.repo.id) throw new CliError("The runtime manifest does not declare identity.repo.id.");
  // The manifest is repository-controlled; its id becomes a path segment downstream.
  assertRepoId(manifestIdentity.repo.id);
  if (manifestIdentity.workspace?.id) assertWorkspaceId(manifestIdentity.workspace.id);
  if (!repositoryId) {
    // Anchor the knowledge root to the repository (R05): a namespace or knowledge directory
    // redirected through a symlink outside the repository is refused, never followed.
    const knowledgeRel = knowledgeRootRelative(knowledgeRoleOf(manifestIdentity), discovery.ns.projectDir)!;
    resolveManagedPath(controlRoot, knowledgeRel);
    return {
      controlRoot,
      workspaceId: manifestIdentity.workspace?.id ?? null,
      controlRepositoryId: manifestIdentity.mode === "workspace" && manifestIdentity.workspace?.role === "root"
        ? manifestIdentity.repo.id
        : null,
      targetRepositoryId: manifestIdentity.repo.id,
      targetRepositoryPath: controlRoot,
      targetKnowledgeRoot: resolveRepositoryFile(controlRoot, knowledgeRel),
      projectDir: discovery.ns.projectDir,
      selectedByRepositoryId: false,
    };
  }

  assertRepoId(repositoryId);

  const projectFile = path.join(controlRoot, projectPath(discovery.ns, "project.yaml"));
  const localFile = path.join(controlRoot, localPath(discovery.ns, "config.yaml"));
  const project = readYamlDocument(projectFile, "control project configuration");
  const local = readYamlDocument(localFile, "machine-local repository bindings");
  validateIdentity(project, local, discovery.manifest);
  const identity = readCompleteCurrentIdentity(project);
  if (!identity || identity.mode !== "workspace" || identity.workspaceRole !== "root") {
    throw new CliError("--repository-id requires a configured workspace control repository.");
  }

  const route = resolveRepositoryTarget({
    controlRoot,
    namespace: discovery.ns.id,
    project,
    local,
  }, repositoryId);
  if (route.placement !== "target-repo") {
    throw new CliError(`Repository "${repositoryId}" uses reference-only knowledge placement and has no persistent member knowledge root.`);
  }
  // Every existing component (not only an existing index file) must stay inside the member.
  resolveManagedPath(route.root, route.indexRelativePath);
  const knowledgeRoot = resolveRepositoryFile(route.root, path.dirname(route.indexRelativePath));
  if (!fs.existsSync(knowledgeRoot)) {
    throw new CliError(`Repository "${repositoryId}" knowledge root does not exist: ${knowledgeRoot}`);
  }
  if (!fs.statSync(knowledgeRoot).isDirectory()) {
    throw new CliError(`Repository "${repositoryId}" knowledge root is not a directory: ${knowledgeRoot}`);
  }

  return {
    controlRoot,
    workspaceId: identity.workspaceId!,
    controlRepositoryId: identity.repoId,
    targetRepositoryId: route.repoId,
    targetRepositoryPath: route.root,
    targetKnowledgeRoot: knowledgeRoot,
    projectDir: discovery.ns.projectDir,
    selectedByRepositoryId: true,
  };
}

function readYamlDocument(file: string, label: string): any {
  if (!fs.existsSync(file)) throw new CliError(`The ${label} is missing: ${file}`);
  try {
    return readBoundedYaml(file);
  } catch (error) {
    throw new CliError(`The ${label} is invalid: ${error instanceof Error ? error.message : String(error)}`);
  }
}
