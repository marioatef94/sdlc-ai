import * as fs from "node:fs";
import * as path from "node:path";
import { CliError, ValidationFailure } from "../types/index.js";

export type OperatingMode = "standalone" | "workspace";
export type WorkspaceRole = "root" | "member";
export interface CompleteOperatingIdentity { mode: OperatingMode; repositoryId: string; workspaceId?: string; workspaceRole?: WorkspaceRole; }
export type ScopeIdentity = CompleteOperatingIdentity;
export type MissingIdentityField = "repositoryId" | "workspaceId" | "workspaceRole";
export interface NormalizedOperatingIdentity { mode: OperatingMode; repositoryId?: string; workspaceId?: string; workspaceRole?: WorkspaceRole; source: "current" | "legacy"; missingFields: MissingIdentityField[]; }
export interface InferredIdentity { value: string; evidence: string; confidence: "high" | "medium" | "ambiguous"; fallback?: boolean; }
export type IdentityInferenceResult = { status: "resolved"; candidate: InferredIdentity } | { status: "ambiguous"; candidates: InferredIdentity[]; reason: string } | { status: "unavailable"; reason: string };
const ID = /^[a-z][a-z0-9-]{1,31}$/;

export function assertRepositoryId(id: string): void { if (!ID.test(id)) throw new CliError(`Invalid repository ID "${id}". Use lower-case kebab-case (2–32 characters).`); }
export function assertWorkspaceId(id: string): void { if (!ID.test(id)) throw new CliError(`Invalid workspace ID "${id}". Use lower-case kebab-case (2–32 characters).`); }
export function normalizeId(value: string): string | undefined {
  const normalized = value.replace(/^@[^/]+\//, "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return ID.test(normalized) ? normalized : undefined;
}
export function readNormalizedOperatingIdentity(project: any): NormalizedOperatingIdentity | undefined {
  if (project?.mode) {
    const mode = project.mode as OperatingMode;
    const identity = { mode, repositoryId: project.repository?.id, workspaceId: project.workspace?.id, workspaceRole: project.workspace?.role };
    const missingFields: MissingIdentityField[] = [];
    if (!identity.repositoryId) missingFields.push("repositoryId");
    if (mode === "workspace" && !identity.workspaceId) missingFields.push("workspaceId");
    if (mode === "workspace" && !identity.workspaceRole) missingFields.push("workspaceRole");
    return { ...identity, source: "current", missingFields };
  }
  const old = project?.scope; if (!old) return undefined;
  if (old.type === "standalone") return { mode: "standalone", repositoryId: old.id, source: "legacy", missingFields: old.id ? [] : ["repositoryId"] };
  if (old.type === "workspace") return { mode: "workspace", workspaceId: old.id, workspaceRole: "root", source: "legacy", missingFields: ["repositoryId"] };
  if (old.type === "repository") {
    const missingFields: MissingIdentityField[] = [];
    if (!old.id) missingFields.push("repositoryId");
    if (!old.workspace?.id) missingFields.push("workspaceId");
    return { mode: "workspace", repositoryId: old.id, workspaceId: old.workspace?.id, workspaceRole: "member", source: "legacy", missingFields };
  }
  return undefined;
}
export const normalizeOperatingIdentity = readNormalizedOperatingIdentity;
export function readCompleteCurrentIdentity(project: any): CompleteOperatingIdentity | undefined {
  const normalized = readNormalizedOperatingIdentity(project);
  if (!normalized || normalized.source !== "current" || normalized.missingFields.length > 0) return undefined;
  if (normalized.mode === "workspace") return { mode: "workspace", repositoryId: normalized.repositoryId!, workspaceId: normalized.workspaceId!, workspaceRole: normalized.workspaceRole! };
  return { mode: "standalone", repositoryId: normalized.repositoryId! };
}
/** @deprecated Choose the normalized or complete reader explicitly. */
export const identityFromProject = readCompleteCurrentIdentity;
export function inferRepositoryId(root: string, project?: any): InferredIdentity | undefined {
  const existing = readNormalizedOperatingIdentity(project); if (existing?.repositoryId && normalizeId(existing.repositoryId)) return { value: existing.repositoryId, evidence: "existing Poimen repository identity", confidence: "high" };
  try { const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")); const id = normalizeId(pkg.name ?? ""); if (id) return { value: id, evidence: "package.json name", confidence: "high" }; } catch { /* absent/unusable */ }
  const id = normalizeId(path.basename(path.resolve(root))); return id ? { value: id, evidence: "repository directory name", confidence: "medium", fallback: true } : undefined;
}
export function workspaceInference(local: any): IdentityInferenceResult {
  const candidates = Object.keys(local?.workspace_connections ?? {}).filter((id) => normalizeId(id)).map((id) => ({ value: id, evidence: "explicit local workspace connection", confidence: "high" as const }));
  if (candidates.length === 1) return { status: "resolved", candidate: candidates[0]! };
  if (candidates.length > 1) return { status: "ambiguous", candidates, reason: "multiple local workspace connections are configured" };
  return { status: "unavailable", reason: "no local workspace connection is configured" };
}
export function inferWorkspaceId(root: string, role: WorkspaceRole, repositoryId: string, project?: any, local?: any): InferredIdentity | undefined {
  const existing = readNormalizedOperatingIdentity(project); if (existing?.workspaceId && normalizeId(existing.workspaceId)) return { value: existing.workspaceId, evidence: "existing compatible workspace identity", confidence: "high" };
  if (project?.scope?.type === "workspace" && normalizeId(project.scope.id)) return { value: project.scope.id, evidence: "legacy workspace identity", confidence: "high" };
  if (role === "member") {
    for (const [id, connection] of Object.entries<any>(local?.workspace_connections ?? {})) if (connection?.path && normalizeId(id)) return { value: id, evidence: "explicit local workspace connection", confidence: "high" };
    return undefined;
  }
  const fromParent = normalizeId(path.basename(path.dirname(path.resolve(root))));
  return fromParent
    ? { value: fromParent, evidence: "parent directory name", confidence: "medium", fallback: true }
    : undefined;
}
export function validateIdentity(project: any, local?: any, manifest?: any): void {
  const problems: string[] = []; const normalized = readNormalizedOperatingIdentity(project);
  if (normalized?.source === "legacy") return;
  const identity = readCompleteCurrentIdentity(project);
  if (!identity) { if (project?.mode || project?.repository) problems.push("mode and repository.id are required"); else return; }
  else {
    if (!["standalone", "workspace"].includes(identity.mode)) problems.push("mode must be standalone or workspace");
    if (!identity.repositoryId || !ID.test(identity.repositoryId)) problems.push("repository.id is required and must be a valid identifier");
    if (identity.mode === "standalone" && project.workspace !== undefined) problems.push("standalone mode must not declare workspace");
    if (identity.mode === "workspace") {
      if (!identity.workspaceId || !ID.test(identity.workspaceId)) problems.push("workspace.id is required and must be a valid identifier");
      if (!["root", "member"].includes(identity.workspaceRole ?? "")) problems.push("workspace.role must be root or member");
      const members = project.workspace?.repositories;
      if (identity.workspaceRole === "member" && members !== undefined) problems.push("workspace member must not declare a repository registry");
      if (Array.isArray(members)) { const ids = new Set<string>(); for (const member of members) { if (!member?.id || !ID.test(member.id)) problems.push("workspace registry contains an invalid repository ID"); else if (ids.has(member.id)) problems.push(`workspace registry has duplicate repository ID "${member.id}"`); else ids.add(member.id); } }
    }
    const mi = manifest?.identity;
    if (mi && (mi.mode !== identity.mode || mi.repository?.id !== identity.repositoryId || mi.workspace?.id !== identity.workspaceId || mi.workspace?.role !== identity.workspaceRole)) problems.push("project.yaml and runtime manifest disagree on operating identity");
    if (Object.keys(local?.workspace_connections ?? {}).length && !(identity.mode === "workspace" && identity.workspaceRole === "member")) problems.push("only workspace members may declare workspace_connections");
    if (Object.keys(local?.repository_connections ?? {}).length && !(identity.mode === "workspace" && identity.workspaceRole === "root")) problems.push("only workspace roots may declare repository_connections");
    for (const id of Object.keys(local?.workspace_connections ?? {})) if (id !== identity.workspaceId) problems.push(`local workspace connection "${id}" does not match tracked workspace ID`);
  }
  if (problems.length) throw new ValidationFailure(problems, "Operating identity validation failed");
}
