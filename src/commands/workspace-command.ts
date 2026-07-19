import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CliError, Deps } from "../types/index.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { assertRepositoryId, assertWorkspaceId, identityFromProject, validateIdentity } from "../config/scope.js";
import { applyStaged } from "../utils/filesystem.js";

function docs(cwd: string) {
  const discovery = discoverNamespace(cwd);
  if (discovery.status !== "configured") throw new CliError("Poimen is not configured for this repository.");
  const projectFile = path.join(cwd, projectPath(discovery.ns, "project.yaml"));
  const localFile = path.join(cwd, localPath(discovery.ns, "config.yaml"));
  return { discovery, projectFile, localFile, project: parseYaml(fs.readFileSync(projectFile, "utf8")) as any, local: parseYaml(fs.readFileSync(localFile, "utf8")) as any };
}
function write(cwd: string, rel: string, doc: any, dryRun: boolean, deps: Deps): number {
  if (dryRun) { deps.out("Dry run: no files were changed."); return 0; }
  applyStaged(cwd, [{ relPath: rel, content: stringifyYaml(doc, { lineWidth: 100 }) }]);
  deps.out("Applied 1 file change."); return 0;
}
export function addWorkspaceRepository(cwd: string, id: string, meta: { displayName?: string; role?: string; logicalReference?: string }, dryRun: boolean, deps: Deps): number {
  assertRepositoryId(id); const d = docs(cwd); const scope = identityFromProject(d.project);
  if (scope?.mode !== "workspace" || scope.workspaceRole !== "root") throw new CliError("poimen workspace add-repository requires a workspace root.");
  const repos = d.project.workspace.repositories ?? [];
  if (repos.some((r: any) => r.id === id)) throw new CliError(`Repository "${id}" is already registered.`);
  repos.push({ id, ...(meta.displayName ? { display_name: meta.displayName } : {}), ...(meta.role ? { role: meta.role } : {}), ...(meta.logicalReference ? { logical_reference: meta.logicalReference } : {}), enabled: true });
  d.project.workspace.repositories = repos; validateIdentity(d.project, d.local, d.discovery.manifest);
  return write(cwd, projectPath(d.discovery.ns, "project.yaml"), d.project, dryRun, deps);
}
export function connectWorkspace(cwd: string, workspaceId: string, workspacePath: string, dryRun: boolean, deps: Deps): number {
  assertWorkspaceId(workspaceId); const d = docs(cwd); const scope = identityFromProject(d.project);
  if (scope?.mode !== "workspace" || scope.workspaceRole !== "member" || scope.workspaceId !== workspaceId) throw new CliError("Workspace connection must match this workspace member's tracked workspace ID.");
  d.local.workspace_connections = { ...(d.local.workspace_connections ?? {}), [workspaceId]: { path: workspacePath } }; validateIdentity(d.project, d.local, d.discovery.manifest);
  return write(cwd, localPath(d.discovery.ns, "config.yaml"), d.local, dryRun, deps);
}
export function connectRepository(cwd: string, repositoryId: string, repositoryPath: string, dryRun: boolean, deps: Deps): number {
  assertRepositoryId(repositoryId); const d = docs(cwd); const scope = identityFromProject(d.project);
  if (scope?.mode !== "workspace" || scope.workspaceRole !== "root") throw new CliError("poimen workspace connect-repository requires a workspace root.");
  if (!(d.project.workspace.repositories ?? []).some((r: any) => r.id === repositoryId)) throw new CliError(`Repository "${repositoryId}" is not registered.`);
  d.local.repository_connections = { ...(d.local.repository_connections ?? {}), [repositoryId]: { path: repositoryPath } }; validateIdentity(d.project, d.local, d.discovery.manifest);
  return write(cwd, localPath(d.discovery.ns, "config.yaml"), d.local, dryRun, deps);
}
export function validateWorkspace(cwd: string, deps: Deps): number { const d = docs(cwd); validateIdentity(d.project, d.local, d.discovery.manifest); deps.out("Workspace membership validation passed (local paths are references, not verification). "); return 0; }
