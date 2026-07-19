import { CliError, ValidationFailure } from "../types/index.js";

export type ScopeType = "standalone" | "workspace" | "repository";
export interface ScopeIdentity { type: ScopeType; id?: string; workspaceId?: string; }

const ID = /^[a-z][a-z0-9-]{1,31}$/;

export function assertScopeId(id: string, label = "scope id"): void {
  if (!ID.test(id)) throw new CliError(`Invalid ${label} "${id}". Use lower-case kebab-case (2–32 characters).`);
}

/** Missing legacy scope is intentionally interpreted, never rewritten implicitly. */
export function scopeFromProject(project: any): ScopeIdentity {
  const scope = project?.scope;
  if (scope == null) return { type: "standalone" };
  return { type: scope.type, id: scope.id, workspaceId: scope.workspace?.id };
}

export function validateScope(project: any, local?: any, manifest?: any): void {
  const problems: string[] = [];
  const scope = scopeFromProject(project);
  if (!["standalone", "workspace", "repository"].includes(scope.type)) problems.push(`scope.type must be standalone, workspace, or repository`);
  if (scope.id !== undefined && !ID.test(scope.id)) problems.push(`scope.id is invalid`);
  if (scope.type === "workspace" && !scope.id) problems.push("workspace scope requires scope.id");
  if (scope.type === "repository" && !scope.id) problems.push("repository scope requires scope.id");
  if (scope.type === "repository" && !scope.workspaceId) problems.push("repository scope requires scope.workspace.id");
  if (scope.type !== "repository" && scope.workspaceId) problems.push(`${scope.type} scope must not declare a parent workspace`);
  const repos = project?.scope?.repositories;
  if (scope.type !== "workspace" && repos !== undefined) problems.push(`${scope.type} scope must not declare repositories`);
  if (Array.isArray(repos)) {
    const ids = new Set<string>();
    for (const entry of repos) {
      if (!entry?.id || !ID.test(entry.id)) problems.push("workspace repository registry contains an invalid id");
      else if (ids.has(entry.id)) problems.push(`workspace repository registry has duplicate id "${entry.id}"`);
      else ids.add(entry.id);
      if (entry?.id === scope.id) problems.push("workspace child repository id must not equal workspace id");
    }
  }
  if (scope.type === "repository" && scope.id === scope.workspaceId) problems.push("repository id must not equal workspace id");
  const manifestScope = manifest?.scope;
  if (manifestScope && (manifestScope.type !== scope.type || manifestScope.id !== scope.id || manifestScope.workspace?.id !== scope.workspaceId)) {
    problems.push("project.yaml and runtime manifest disagree on scope identity");
  }
  if (Object.keys(local?.workspace_connections ?? {}).length > 0 && scope.type !== "repository") problems.push("only repository scopes may declare workspace_connections");
  if (Object.keys(local?.repository_connections ?? {}).length > 0 && scope.type !== "workspace") problems.push("only workspace scopes may declare repository_connections");
  if (scope.type === "repository" && local?.workspace_connections) {
    for (const workspaceId of Object.keys(local.workspace_connections)) {
      if (workspaceId !== scope.workspaceId) problems.push(`local workspace connection "${workspaceId}" does not match parent workspace "${scope.workspaceId}"`);
    }
  }
  if (problems.length) throw new ValidationFailure(problems, "Structural scope validation failed");
}
