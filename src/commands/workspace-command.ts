import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CliError, Deps, FrameworkContext, Plan, PlanEntry, ValidationFailure } from "../types/index.js";
import { discoverNamespace, NamespaceDiscoveryConfigured } from "../framework/namespace-discovery.js";
import { localPath, projectPath, runtimePath } from "../framework/paths.js";
import { CompleteOperatingIdentity, assertRepositoryId, assertWorkspaceId, readCompleteCurrentIdentity, readNormalizedOperatingIdentity, validateIdentity } from "../config/scope.js";
import { loadFramework } from "../config/framework-loader.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { validateLocalMembership, validateProjectMembership } from "../validation/semantic-validator.js";
import { applyPlan } from "../materialization/executor.js";
import { planHasConflicts, planWrites } from "../materialization/planner.js";
import { renderPreview } from "../ui/preview.js";
import { assertBindableRepository, probeRepository } from "../workspace/repository-binding.js";
import { discoverRepository } from "../discovery/repository-discovery.js";

interface WorkspaceDocuments { root: string; discovery: NamespaceDiscoveryConfigured; projectPath: string; localPath: string; manifestPath: string; projectText: string; localText: string; project: any; local: any; manifest: any; }
export interface RepositoryRegistrationOptions { displayName?: string; role?: string; classification?: string; path?: string; }

function loadWorkspaceDocuments(cwd: string): WorkspaceDocuments {
  const root = path.resolve(cwd); const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Poimen is not configured for this repository.");
  const projectRel = projectPath(discovery.ns, "project.yaml"); const localRel = localPath(discovery.ns, "config.yaml"); const manifestRel = runtimePath(discovery.ns, "manifest.yaml");
  const projectText = fs.readFileSync(path.join(root, projectRel), "utf8"); const localText = fs.readFileSync(path.join(root, localRel), "utf8");
  return { root, discovery, projectPath: projectRel, localPath: localRel, manifestPath: manifestRel, projectText, localText, project: parseYaml(projectText), local: parseYaml(localText), manifest: discovery.manifest };
}

function requireCompleteIdentity(project: any, operation: string): CompleteOperatingIdentity {
  const normalized = readNormalizedOperatingIdentity(project);
  if (normalized?.source === "legacy") throw new CliError(`${operation} requires current-format identity. An explicit migration workflow is required. No files were changed.`);
  const identity = readCompleteCurrentIdentity(project);
  if (!identity) throw new CliError(`${operation} requires a complete current operating identity. No files were changed.`);
  return identity;
}
function assertWorkspaceRoot(project: any, operation: string): CompleteOperatingIdentity { const identity = requireCompleteIdentity(project, operation); if (identity.mode !== "workspace" || identity.workspaceRole !== "root") throw new CliError(`${operation} requires a workspace root control repository.`); return identity; }
function assertWorkspaceMember(project: any, operation: string): CompleteOperatingIdentity { const identity = requireCompleteIdentity(project, operation); if (identity.mode !== "workspace" || identity.workspaceRole !== "member") throw new CliError(`${operation} requires an existing workspace member. Workspace members are compatibility-only and are not silently migrated.`); return identity; }

function validateWorkspaceCandidate(ctx: FrameworkContext, docs: WorkspaceDocuments, project: any, local: any, manifest: any): void {
  const schemas = new SchemaValidator(ctx); schemas.assertValid("project.schema.json", project, docs.projectPath); schemas.assertValid("local-config.schema.json", local, docs.localPath); schemas.assertValid("runtime-manifest.schema.json", manifest, docs.manifestPath);
  validateProjectMembership(ctx, project); validateLocalMembership(ctx, local); validateIdentity(project, local, manifest);
  if (!readCompleteCurrentIdentity(project)) throw new ValidationFailure(["complete current operating identity is required"], "Workspace validation failed");
  const registered = new Set((project.workspace?.repositories ?? []).map((entry: any) => entry.id));
  for (const id of Object.keys(local.repository_connections ?? {})) if (!registered.has(id)) throw new ValidationFailure([`repository binding "${id}" is not registered`], "Workspace validation failed");
}

function planDocument(docs: WorkspaceDocuments, relPath: string, originalText: string, candidate: any, reason: string): PlanEntry {
  const desiredContent = stringifyYaml(candidate, { lineWidth: 100 }); const current = fs.readFileSync(path.join(docs.root, relPath), "utf8");
  if (current !== originalText) return { path: relPath, owner: "core", action: "CONFLICT", reason: "persisted content changed after it was inspected" };
  return { path: relPath, owner: "core", action: originalText === desiredContent ? "NO_CHANGE" : "UPDATE", reason, ...(originalText === desiredContent ? {} : { desiredContent }) };
}
function buildWorkspaceMutationPlan(docs: WorkspaceDocuments, project: any, local: any): Plan {
  return { entries: [planDocument(docs, docs.projectPath, docs.projectText, project, "control repository portable metadata"), planDocument(docs, docs.localPath, docs.localText, local, "machine-local repository bindings")] };
}
async function approve(plan: Plan, dryRun: boolean, yes: boolean, deps: Deps): Promise<boolean> {
  deps.out("Workspace mutation plan"); deps.out(""); renderPreview(plan, deps.out);
  if (planHasConflicts(plan)) { deps.err("Conflicting workspace mutation plan; approval was not requested."); deps.err("No files were changed."); return false; }
  if (dryRun) { deps.out("Dry run: no files were changed."); return false; }
  if (!planWrites(plan).length) { deps.out("No changes are required."); return false; }
  if (yes) return true;
  if (!deps.isInteractive()) { deps.err("This terminal is not interactive; approval cannot be assumed."); deps.err("Re-run interactively or pass --yes."); deps.err("No files were changed."); return false; }
  if (!await deps.confirm("Apply these workspace changes? [y/N]")) { deps.out("Workspace mutation cancelled."); deps.out("No files were changed."); return false; }
  return true;
}
async function executeMutation(docs: WorkspaceDocuments, project: any, local: any, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  const ctx = loadFramework(); validateWorkspaceCandidate(ctx, docs, project, local, docs.manifest); const plan = buildWorkspaceMutationPlan(docs, project, local); const approved = await approve(plan, dryRun, yes, deps);
  if (!approved) return planHasConflicts(plan) || (!dryRun && planWrites(plan).length > 0) ? 1 : 0;
  const changed = applyPlan({ root: docs.root }, plan); const reloaded = loadWorkspaceDocuments(docs.root); validateWorkspaceCandidate(ctx, reloaded, reloaded.project, reloaded.local, reloaded.manifest);
  deps.out(`Applied ${changed} file change(s).`); deps.out("Post-apply validation: persisted schemas, semantics, bindings, and operating identity are valid."); return 0;
}

function existingCanonicalPaths(docs: WorkspaceDocuments, exceptId?: string): string[] {
  return Object.entries<any>(docs.local.repository_connections ?? {}).filter(([id]) => id !== exceptId).map(([, value]) => probeRepository(docs.root, value.path).canonicalPath).filter((value): value is string => !!value);
}

/** Add registers portable metadata. With --path it atomically adds the local binding too. */
export async function addWorkspaceRepository(cwd: string, id: string, options: RepositoryRegistrationOptions, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  assertRepositoryId(id); const docs = loadWorkspaceDocuments(cwd); assertWorkspaceRoot(docs.project, "poimen workspace repository add");
  const project = structuredClone(docs.project); const local = structuredClone(docs.local); const repositories = project.workspace.repositories ?? [];
  if (repositories.some((entry: any) => entry.id === id)) throw new CliError(`Repository "${id}" is already registered.`);
  project.workspace.repositories = [...repositories, { id, ...(options.displayName ? { display_name: options.displayName } : {}), ...(options.role ? { role: options.role } : {}), ...(options.classification ? { classification: options.classification } : {}), enabled: true }];
  if (options.path) { const probe = assertBindableRepository(docs.root, options.path, existingCanonicalPaths(docs)); local.repository_connections = { ...(local.repository_connections ?? {}), [id]: { path: probe.canonicalPath } }; }
  return executeMutation(docs, project, local, dryRun, yes, deps);
}

/** Bind changes machine-local state only and requires an existing portable registration. */
export async function bindWorkspaceRepository(cwd: string, id: string, configuredPath: string, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  assertRepositoryId(id); const docs = loadWorkspaceDocuments(cwd); assertWorkspaceRoot(docs.project, "poimen workspace repository bind");
  if (!(docs.project.workspace.repositories ?? []).some((entry: any) => entry.id === id)) throw new CliError(`Repository "${id}" is not registered.`);
  const probe = assertBindableRepository(docs.root, configuredPath, existingCanonicalPaths(docs, id)); const local = structuredClone(docs.local); local.repository_connections = { ...(local.repository_connections ?? {}), [id]: { path: probe.canonicalPath } };
  return executeMutation(docs, docs.project, local, dryRun, yes, deps);
}
export const connectRepository = bindWorkspaceRepository;

export async function removeWorkspaceRepository(cwd: string, id: string, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  assertRepositoryId(id); const docs = loadWorkspaceDocuments(cwd); assertWorkspaceRoot(docs.project, "poimen workspace repository remove"); const project = structuredClone(docs.project); const local = structuredClone(docs.local);
  if (!(project.workspace.repositories ?? []).some((entry: any) => entry.id === id)) throw new CliError(`Repository "${id}" is not registered.`);
  project.workspace.repositories = project.workspace.repositories.filter((entry: any) => entry.id !== id); if (local.repository_connections) delete local.repository_connections[id];
  return executeMutation(docs, project, local, dryRun, yes, deps);
}

export function listWorkspaceRepositories(cwd: string, deps: Deps): number {
  const docs = loadWorkspaceDocuments(cwd); assertWorkspaceRoot(docs.project, "poimen workspace repository list"); const repositories = docs.project.workspace.repositories ?? [];
  if (!repositories.length) { deps.out("No repositories are registered."); return 0; }
  for (const entry of repositories) { const probe = probeRepository(docs.root, docs.local.repository_connections?.[entry.id]?.path); deps.out(`${entry.id}\t${entry.display_name ?? entry.id}\t${probe.state}`); }
  return 0;
}
export function showWorkspaceRepository(cwd: string, id: string, deps: Deps): number {
  const docs = loadWorkspaceDocuments(cwd); assertWorkspaceRoot(docs.project, "poimen workspace repository show"); const entry = (docs.project.workspace.repositories ?? []).find((candidate: any) => candidate.id === id);
  if (!entry) throw new CliError(`Repository "${id}" is not registered.`); const probe = probeRepository(docs.root, docs.local.repository_connections?.[id]?.path);
  deps.out(`Repository: ${id}`); deps.out(`Name: ${entry.display_name ?? id}`); deps.out(`Classification: ${entry.classification ?? "unspecified"}`); deps.out(`Local state: ${probe.state}`); if (probe.canonicalPath) deps.out(`Local path: ${probe.canonicalPath}`); deps.out("No files were changed."); return probe.state === "available" || probe.state === "unbound" ? 0 : 1;
}

export function inspectRepository(cwd: string, id: string, deps: Deps): number {
  const docs = loadWorkspaceDocuments(cwd); assertWorkspaceRoot(docs.project, "poimen workspace repository inspect"); const entry = (docs.project.workspace.repositories ?? []).find((candidate: any) => candidate.id === id);
  deps.out(`Repository inspection: ${id}`); deps.out(""); if (!entry) { deps.out("Registry: not registered"); deps.out("Result: inspection failed."); deps.out("No files were changed."); return 1; }
  deps.out("Registry: registered"); const probe = probeRepository(docs.root, docs.local.repository_connections?.[id]?.path); deps.out(`Local state: ${probe.state}`);
  if (probe.canonicalPath) deps.out(`Canonical path: ${probe.canonicalPath}`); if (probe.gitBranch) deps.out(`Git branch: ${probe.gitBranch}`); if (probe.gitStatus) deps.out(`Git status entries: ${probe.gitStatus.length}`); if (probe.inventory) deps.out(`Root inventory entries: ${probe.inventory.length}`); if (probe.reason) deps.out(`Reason: ${probe.reason}`);
  deps.out(""); deps.out(probe.state === "available" ? "Result: registered source repository is available for read-only discovery." : "Result: registered source repository is unavailable."); deps.out("No files were changed."); return probe.state === "available" ? 0 : 1;
}

export async function initWorkspaceRepository(cwd: string, id: string, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  const docs = loadWorkspaceDocuments(cwd); assertWorkspaceRoot(docs.project, "poimen workspace repository init"); const entry = (docs.project.workspace.repositories ?? []).find((candidate: any) => candidate.id === id);
  if (!entry) throw new CliError(`Repository "${id}" is not registered.`); const probe = probeRepository(docs.root, docs.local.repository_connections?.[id]?.path); if (probe.state !== "available" || !probe.canonicalPath) throw new CliError(`Repository "${id}" is ${probe.state}; knowledge initialization cannot proceed. No files were changed.`);
  const discovery = discoverRepository(probe.canonicalPath); const rel = projectPath(docs.discovery.ns, `knowledge/repositories/${id}/overview.md`); const existing = fs.existsSync(path.join(docs.root, rel)) ? fs.readFileSync(path.join(docs.root, rel), "utf8") : undefined;
  const content = `# Repository knowledge: ${entry.display_name ?? id}\n\nStatus: draft\n\nRepository ID: \`${id}\`\n\nSource access: read-only discovery\n\nGit branch: ${probe.gitBranch ?? "unknown"}\n\nRoot inventory entries: ${probe.inventory?.length ?? 0}\n\nConfirmed source directories: ${discovery.sourceDirs.join(", ") || "none"}\n\nThis artifact is stored in the control repository. No files were written to the registered source repository.\n`;
  const plan: Plan = { entries: [{ path: rel, owner: "core", action: existing === undefined ? "CREATE" : existing === content ? "NO_CHANGE" : "UPDATE", reason: `control-owned knowledge for registered repository ${id}`, ...(existing === content ? {} : { desiredContent: content }) }] };
  const approved = await approve(plan, dryRun, yes, deps); if (!approved) return (!dryRun && planWrites(plan).length > 0) ? 1 : 0; const changed = applyPlan({ root: docs.root }, plan); deps.out(`Applied ${changed} control-repository file change(s).`); return 0;
}

export async function connectWorkspace(cwd: string, id: string, configuredPath: string, dryRun: boolean, yes: boolean, deps: Deps): Promise<number> {
  assertWorkspaceId(id); const docs = loadWorkspaceDocuments(cwd); const identity = assertWorkspaceMember(docs.project, "poimen connect workspace"); if (identity.workspaceId !== id) throw new CliError("Workspace connection must match this workspace member's tracked workspace ID.");
  const local = structuredClone(docs.local); local.workspace_connections = { ...(local.workspace_connections ?? {}), [id]: { path: path.resolve(docs.root, configuredPath) } }; return executeMutation(docs, docs.project, local, dryRun, yes, deps);
}
export function validateWorkspace(cwd: string, deps: Deps): number { const docs = loadWorkspaceDocuments(cwd); requireCompleteIdentity(docs.project, "poimen workspace validate"); validateWorkspaceCandidate(loadFramework(), docs, docs.project, docs.local, docs.manifest); deps.out("Workspace configuration validation passed."); deps.out("Registered repositories were not inspected."); return 0; }
