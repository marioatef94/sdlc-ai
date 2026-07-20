import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CliError, Deps, FrameworkContext, Plan, ValidationFailure } from "../types/index.js";
import { discoverNamespace, NamespaceDiscoveryConfigured } from "../framework/namespace-discovery.js";
import { localPath, projectPath, runtimePath } from "../framework/paths.js";
import { CompleteOperatingIdentity, assertRepositoryId, assertWorkspaceId, readCompleteCurrentIdentity, readNormalizedOperatingIdentity, validateIdentity } from "../config/scope.js";
import { loadFramework } from "../config/framework-loader.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { validateLocalMembership, validateProjectMembership } from "../validation/semantic-validator.js";
import { applyPlan } from "../materialization/executor.js";
import { planHasConflicts, planWrites } from "../materialization/planner.js";
import { renderPreview } from "../ui/preview.js";

interface WorkspaceDocuments {
  root: string;
  discovery: NamespaceDiscoveryConfigured;
  projectPath: string;
  localPath: string;
  manifestPath: string;
  projectText: string;
  localText: string;
  project: any;
  local: any;
  manifest: any;
}

function loadWorkspaceDocuments(cwd: string): WorkspaceDocuments {
  const root = path.resolve(cwd);
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Poimen is not configured for this repository.");
  const projectRel = projectPath(discovery.ns, "project.yaml");
  const localRel = localPath(discovery.ns, "config.yaml");
  const manifestRel = runtimePath(discovery.ns, "manifest.yaml");
  const projectText = fs.readFileSync(path.join(root, projectRel), "utf8");
  const localText = fs.readFileSync(path.join(root, localRel), "utf8");
  return { root, discovery, projectPath: projectRel, localPath: localRel, manifestPath: manifestRel, projectText, localText, project: parseYaml(projectText), local: parseYaml(localText), manifest: discovery.manifest };
}

function requireCompleteIdentity(project: any, operation: string): CompleteOperatingIdentity {
  const normalized = readNormalizedOperatingIdentity(project);
  if (normalized?.source === "legacy") throw new CliError(`${operation} requires current-format identity. An explicit migration workflow is required. No files were changed.`);
  const identity = readCompleteCurrentIdentity(project);
  if (!identity) throw new CliError(`${operation} requires a complete current operating identity. No files were changed.`);
  return identity;
}

function assertWorkspaceRoot(project: any, operation: string): CompleteOperatingIdentity {
  const identity = requireCompleteIdentity(project, operation);
  if (identity.mode !== "workspace" || identity.workspaceRole !== "root") throw new CliError(`${operation} requires a workspace root.`);
  return identity;
}

function assertWorkspaceMember(project: any, operation: string): CompleteOperatingIdentity {
  const identity = requireCompleteIdentity(project, operation);
  if (identity.mode !== "workspace" || identity.workspaceRole !== "member") throw new CliError(`${operation} requires a workspace member.`);
  return identity;
}

function validateWorkspaceCandidate(ctx: FrameworkContext, docs: WorkspaceDocuments, project: any, local: any, manifest: any): void {
  const schemas = new SchemaValidator(ctx);
  schemas.assertValid("project.schema.json", project, docs.projectPath);
  schemas.assertValid("local-config.schema.json", local, docs.localPath);
  schemas.assertValid("runtime-manifest.schema.json", manifest, docs.manifestPath);
  validateProjectMembership(ctx, project);
  validateLocalMembership(ctx, local);
  validateIdentity(project, local, manifest);
  const identity = readCompleteCurrentIdentity(project);
  if (!identity) throw new ValidationFailure(["complete current operating identity is required"], "Workspace validation failed");
  const registered = new Set((project.workspace?.repositories ?? []).map((r: any) => r.id));
  for (const id of Object.keys(local.repository_connections ?? {})) if (!registered.has(id)) throw new ValidationFailure([`repository connection "${id}" is not registered`], "Workspace validation failed");
}

function buildWorkspaceMutationPlan(docs: WorkspaceDocuments, relPath: string, originalText: string, candidate: any): Plan {
  const desiredContent = stringifyYaml(candidate, { lineWidth: 100 });
  const persistedNow = fs.readFileSync(path.join(docs.root, relPath), "utf8");
  if (persistedNow !== originalText) return { entries: [{ path: relPath, owner: "core", action: "CONFLICT", reason: "persisted content changed after it was inspected" }] };
  return { entries: [{ path: relPath, owner: "core", action: originalText === desiredContent ? "NO_CHANGE" : "UPDATE", reason: "workspace mutation", ...(originalText === desiredContent ? {} : { desiredContent }) }] };
}

async function renderAndApproveMutation(plan: Plan, dryRun: boolean, yes: boolean, deps: Deps): Promise<boolean> {
  deps.out("Workspace mutation plan");
  deps.out("");
  renderPreview(plan, deps.out);
  if (planHasConflicts(plan)) { deps.err("Conflicting workspace mutation plan; approval was not requested."); deps.err("No files were changed."); return false; }
  if (dryRun) { deps.out("Dry run: no files were changed."); return false; }
  if (planWrites(plan).length === 0) { deps.out("No changes are required."); return false; }
  if (yes) return true;
  if (!deps.isInteractive()) { deps.err("This terminal is not interactive; approval cannot be assumed."); deps.err("Re-run interactively or pass --yes."); deps.err("No files were changed."); return false; }
  if (!await deps.confirm("Apply these workspace changes? [y/N]")) { deps.out("Workspace mutation cancelled."); deps.out("No files were changed."); return false; }
  return true;
}

async function executeMutation(docs: WorkspaceDocuments, relPath: string, originalText: string, candidateProject: any, candidateLocal: any, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  const ctx = loadFramework();
  validateWorkspaceCandidate(ctx, docs, candidateProject, candidateLocal, docs.manifest);
  const candidate = relPath === docs.projectPath ? candidateProject : candidateLocal;
  const plan = buildWorkspaceMutationPlan(docs, relPath, originalText, candidate);
  const approved = await renderAndApproveMutation(plan, dryRun, yes, deps);
  if (!approved) return planHasConflicts(plan) || (!dryRun && planWrites(plan).length > 0) ? 1 : 0;
  const changed = applyPlan({ root: docs.root }, plan);
  const reloaded = loadWorkspaceDocuments(docs.root);
  validateWorkspaceCandidate(ctx, reloaded, reloaded.project, reloaded.local, reloaded.manifest);
  deps.out(`Applied ${changed} file change(s).`);
  deps.out("Post-apply validation: persisted schemas, semantics, and operating identity are valid.");
  return 0;
}

export async function addWorkspaceRepository(cwd: string, id: string, meta: { displayName?: string; role?: string }, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  assertRepositoryId(id);
  const docs = loadWorkspaceDocuments(cwd);
  assertWorkspaceRoot(docs.project, "poimen workspace add-repository");
  const project = structuredClone(docs.project);
  const repositories = project.workspace.repositories ?? [];
  if (repositories.some((entry: any) => entry.id === id)) throw new CliError(`Repository "${id}" is already registered.`);
  project.workspace.repositories = [...repositories, { id, ...(meta.displayName ? { display_name: meta.displayName } : {}), ...(meta.role ? { role: meta.role } : {}), enabled: true }];
  return executeMutation(docs, docs.projectPath, docs.projectText, project, docs.local, dryRun, yes, deps);
}

export async function connectRepository(cwd: string, id: string, connectionPath: string, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  assertRepositoryId(id);
  const docs = loadWorkspaceDocuments(cwd);
  assertWorkspaceRoot(docs.project, "poimen workspace connect-repository");
  if (!(docs.project.workspace.repositories ?? []).some((entry: any) => entry.id === id)) throw new CliError(`Repository "${id}" is not registered.`);
  const local = structuredClone(docs.local);
  local.repository_connections = { ...(local.repository_connections ?? {}), [id]: { path: connectionPath } };
  return executeMutation(docs, docs.localPath, docs.localText, docs.project, local, dryRun, yes, deps);
}

export async function connectWorkspace(cwd: string, id: string, connectionPath: string, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  assertWorkspaceId(id);
  const docs = loadWorkspaceDocuments(cwd);
  const identity = assertWorkspaceMember(docs.project, "poimen connect workspace");
  if (identity.workspaceId !== id) throw new CliError("Workspace connection must match this workspace member's tracked workspace ID.");
  const local = structuredClone(docs.local);
  local.workspace_connections = { ...(local.workspace_connections ?? {}), [id]: { path: connectionPath } };
  return executeMutation(docs, docs.localPath, docs.localText, docs.project, local, dryRun, yes, deps);
}

export function validateWorkspace(cwd: string, deps: Deps): number {
  const docs = loadWorkspaceDocuments(cwd);
  requireCompleteIdentity(docs.project, "poimen workspace validate");
  validateWorkspaceCandidate(loadFramework(), docs, docs.project, docs.local, docs.manifest);
  deps.out("Workspace configuration validation passed.");
  deps.out("Connected repositories were not inspected.");
  return 0;
}

interface InspectionLine { label: string; value: string; }
function renderInspectionResult(id: string, lines: InspectionLine[], success: boolean, deps: Deps): number {
  deps.out(`Repository inspection: ${id}`); deps.out("");
  for (const line of lines) deps.out(`${line.label}: ${line.value}`);
  deps.out(""); deps.out(success ? "Result: member identity validated." : "Result: member identity validation failed."); deps.out(""); deps.out("No files were changed.");
  return success ? 0 : 1;
}

export function inspectRepository(cwd: string, id: string, deps: Deps): number {
  const lines: InspectionLine[] = [];
  try {
    const docs = loadWorkspaceDocuments(cwd);
    const rootIdentity = assertWorkspaceRoot(docs.project, "poimen workspace inspect-repository");
    if (!(docs.project.workspace.repositories ?? []).some((entry: any) => entry.id === id)) { lines.push({ label: "Registry", value: "not registered" }); return renderInspectionResult(id, lines, false, deps); }
    lines.push({ label: "Registry", value: "registered" });
    const connection = docs.local.repository_connections?.[id];
    if (!connection) { lines.push({ label: "Connection", value: "not connected" }); return renderInspectionResult(id, lines, false, deps); }
    lines.push({ label: "Connection", value: "connected" });
    const memberRoot = path.resolve(docs.root, connection.path);
    if (!fs.existsSync(memberRoot) || !fs.statSync(memberRoot).isDirectory()) { lines.push({ label: "Local path", value: "unavailable" }); return renderInspectionResult(id, lines, false, deps); }
    lines.push({ label: "Local path", value: "available" });
    const discovery = discoverNamespace(memberRoot);
    if (discovery.status !== "configured") { lines.push({ label: "Namespace", value: "not found" }); return renderInspectionResult(id, lines, false, deps); }
    lines.push({ label: "Namespace", value: "found" });
    let project: any;
    try { project = parseYaml(fs.readFileSync(path.join(memberRoot, projectPath(discovery.ns, "project.yaml")), "utf8")); lines.push({ label: "Project configuration", value: "readable" }); }
    catch { lines.push({ label: "Project configuration", value: "unreadable" }); return renderInspectionResult(id, lines, false, deps); }
    const ctx = loadFramework(); const schemas = new SchemaValidator(ctx);
    try { schemas.assertValid("project.schema.json", project, "member project"); lines.push({ label: "Project schema", value: "valid" }); }
    catch { lines.push({ label: "Project schema", value: "invalid" }); return renderInspectionResult(id, lines, false, deps); }
    try { validateProjectMembership(ctx, project); validateIdentity(project); lines.push({ label: "Project semantics", value: "valid" }); }
    catch { lines.push({ label: "Project semantics", value: "invalid" }); return renderInspectionResult(id, lines, false, deps); }
    const memberIdentity = readCompleteCurrentIdentity(project);
    if (!memberIdentity) { lines.push({ label: "Repository ID", value: "not verified" }); return renderInspectionResult(id, lines, false, deps); }
    const repoMatch = memberIdentity.repositoryId === id; lines.push({ label: "Repository ID", value: repoMatch ? "matched" : "mismatched" });
    if (!repoMatch) { lines.push({ label: "Expected repository ID", value: id }, { label: "Actual repository ID", value: memberIdentity.repositoryId }); return renderInspectionResult(id, lines, false, deps); }
    const workspaceMatch = memberIdentity.workspaceId === rootIdentity.workspaceId; lines.push({ label: "Workspace ID", value: workspaceMatch ? "matched" : "mismatched" });
    if (!workspaceMatch) { lines.push({ label: "Expected workspace ID", value: rootIdentity.workspaceId! }, { label: "Actual workspace ID", value: memberIdentity.workspaceId ?? "unavailable" }, { label: "Runtime manifest", value: "not verified" }); return renderInspectionResult(id, lines, false, deps); }
    const roleMatch = memberIdentity.mode === "workspace" && memberIdentity.workspaceRole === "member"; lines.push({ label: "Workspace role", value: roleMatch ? "matched" : "mismatched" });
    if (!roleMatch) return renderInspectionResult(id, lines, false, deps);
    lines.push({ label: "Runtime manifest", value: "readable" });
    try { schemas.assertValid("runtime-manifest.schema.json", discovery.manifest, "member runtime manifest"); lines.push({ label: "Runtime manifest schema", value: "valid" }); }
    catch { lines.push({ label: "Runtime manifest schema", value: "invalid" }); return renderInspectionResult(id, lines, false, deps); }
    try { validateIdentity(project, undefined, discovery.manifest); lines.push({ label: "Project/manifest identity", value: "matched" }); }
    catch { lines.push({ label: "Project/manifest identity", value: "mismatched" }); return renderInspectionResult(id, lines, false, deps); }
    return renderInspectionResult(id, lines, true, deps);
  } catch (error) {
    lines.push({ label: "Inspection", value: error instanceof Error ? error.message : "failed" });
    return renderInspectionResult(id, lines, false, deps);
  }
}
