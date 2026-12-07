import * as os from "node:os";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath } from "../framework/paths.js";
import { serializeLocalConfig } from "../config/local-config.js";
import { serializeProjectConfig } from "../config/project-config.js";
import { assertRepoId, inferRepoId, normalizeId, readCompleteCurrentIdentity, validateIdentity } from "../config/scope.js";
import type { FrameworkContext, Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { CliError, ValidationFailure } from "../types/index.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { validateLocalMembership, validateProjectMembership } from "../validation/semantic-validator.js";
import {
  assertBindableRepo,
  probeRepo,
  type RepoProbe,
} from "./repo-binding.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export const repoTypeChoices = [
  { value: "service", label: "Backend service" },
  { value: "api-gateway", label: "API gateway" },
  { value: "web-application", label: "Web application" },
  { value: "mobile-application", label: "Mobile application" },
  { value: "desktop-application", label: "Desktop application" },
  { value: "cli-tooling", label: "CLI/tooling" },
  { value: "library", label: "Library/package" },
  { value: "infrastructure", label: "Infrastructure" },
  { value: "design-system", label: "Design system" },
  { value: "documentation", label: "Documentation" },
  { value: "monolith", label: "Monolith" },
  { value: "unspecified", label: "Other/unspecified" },
] as const;

export type RepoType = typeof repoTypeChoices[number]["value"];

export const knowledgePlacementChoices = [
  { value: "target-repo", placement: "Target repo", storage: "Detailed knowledge (Recommended)", label: "Target repo     Detailed knowledge (Recommended)" },
  { value: "reference-only", placement: "Reference only", storage: "No permanent Poimen files", label: "Reference only  Task-scoped read-only inspection" },
] as const;

export type KnowledgePlacementPolicy = typeof knowledgePlacementChoices[number]["value"];

export interface RepoRegistrationInput {
  path: string;
  id: string;
  displayName: string;
  repoType: RepoType;
  knowledgePlacementPolicy?: KnowledgePlacementPolicy;
  enabled?: boolean;
  baseBranch?: string;
}

export interface PreparedRepoRegistration {
  input: RepoRegistrationInput;
  canonicalPath: string;
  probe: RepoProbe & { state: "available"; canonicalPath: string };
}

export interface RepoRegistrationDefaults {
  resolvedPath: string;
  id?: string;
  displayName: string;
}

export interface RegistrationComposition {
  plan: Plan;
  registrations: PreparedRepoRegistration[];
  project: any;
  local: any;
}

export function inferRepoRegistrationDefaults(
  controlRoot: string,
  configuredPath: string,
): RepoRegistrationDefaults {
  const resolvedPath = path.resolve(controlRoot, configuredPath.trim());
  const folder = path.basename(resolvedPath);
  // Prefer the repository's own Poimen identity, then its package name, so standalone and
  // workspace registration agree on the stable repo ID.
  let known: string | undefined;
  try {
    const project = readBoundedYaml(path.join(resolvedPath, ".poimen-project", "project.yaml")) as any;
    known = inferRepoId(resolvedPath, project)?.value;
  } catch {
    known = inferRepoId(resolvedPath)?.value;
  }
  return {
    resolvedPath,
    id: known && normalizeId(known) ? normalizeId(known) : normalizeId(folder),
    displayName: readableName(folder),
  };
}

export function readableName(value: string): string {
  return value
    .trim()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase("en-US"));
}

export function prepareRepoRegistrations(
  controlRoot: string,
  project: any,
  local: any,
  inputs: readonly RepoRegistrationInput[],
): {
  project: any;
  local: any;
  registrations: PreparedRepoRegistration[];
} {
  const identity = readCompleteCurrentIdentity(project);
  if (!identity || identity.mode !== "workspace" || identity.workspaceRole !== "root") {
    throw new CliError("Repo registration requires a workspace control repo.");
  }

  const candidateProject = structuredClone(project);
  const candidateLocal = structuredClone(local);
  const repos = [...(candidateProject.workspace?.repos ?? [])];
  const knownIds = new Set<string>(repos.map((entry: any) => entry.id));
  const canonicalPaths = canonicalRepoPaths(controlRoot, candidateLocal);
  const prepared: PreparedRepoRegistration[] = [];

  for (const raw of inputs) {
    const input: RepoRegistrationInput = {
      path: raw.path.trim(),
      id: raw.id.trim(),
      displayName: raw.displayName.trim(),
      repoType: raw.repoType,
      knowledgePlacementPolicy: raw.knowledgePlacementPolicy ?? "target-repo",
      enabled: raw.enabled ?? true,
      baseBranch: raw.baseBranch?.trim() || undefined,
    };
    assertRepoId(input.id);
    if (knownIds.has(input.id)) {
      throw new CliError(`Repo "${input.id}" is already registered. Choose a different repo ID.`);
    }
    if (!input.displayName) {
      throw new CliError("Repo display name is required.");
    }
    if (!repoTypeChoices.some((choice) => choice.value === input.repoType)) {
      throw new CliError(`Unsupported repo type "${input.repoType}".`);
    }
    if (!knowledgePlacementChoices.some((choice) => choice.value === input.knowledgePlacementPolicy)) {
      throw new CliError(`Unsupported knowledge-placement policy "${input.knowledgePlacementPolicy}".`);
    }
    if (typeof input.enabled !== "boolean") {
      throw new CliError("Repo enabled state must be true or false.");
    }
    if (input.baseBranch && !isPlausibleBranchName(input.baseBranch)) {
      throw new CliError(`Invalid base branch "${input.baseBranch}".`);
    }

    const probe = assertBindableRepo(controlRoot, input.path, canonicalPaths);
    canonicalPaths.push(probe.canonicalPath);
    knownIds.add(input.id);
    repos.push({
      id: input.id,
      display_name: input.displayName,
      enabled: input.enabled,
      ...(input.baseBranch ? { base_branch: input.baseBranch } : {}),
      classification: {
        repo_type: input.repoType,
        source: "human",
        status: "confirmed",
      },
      knowledge: {
        initialization_status: "registered",
        placement_policy: input.knowledgePlacementPolicy,
      },
    });
    candidateLocal.repo_connections = {
      ...(candidateLocal.repo_connections ?? {}),
      [input.id]: { path: probe.canonicalPath },
    };
    prepared.push({ input, canonicalPath: probe.canonicalPath, probe });
  }

  candidateProject.workspace.repos = repos;
  return { project: candidateProject, local: candidateLocal, registrations: prepared };
}

export function isPlausibleBranchName(value: string): boolean {
  return Boolean(value) && value.length <= 255 && !value.startsWith("-") &&
    !value.endsWith("/") && !value.includes("..") && !/[\s~^:?*\[\\]/.test(value) &&
    !value.split("/").some((segment) => !segment || segment.startsWith(".") || segment.endsWith(".lock"));
}

export function canonicalRepoPaths(controlRoot: string, local: any): string[] {
  return Object.values<any>(local?.repo_connections ?? {})
    .map((connection) => probeRepo(controlRoot, connection.path).canonicalPath)
    .filter((value): value is string => Boolean(value));
}

export function validateRepoRegistrationPath(
  controlRoot: string,
  configuredPath: string,
  existingCanonicalPaths: string[],
): RepoProbe & { state: "available"; canonicalPath: string } {
  return assertBindableRepo(controlRoot, configuredPath.trim(), existingCanonicalPaths);
}

export function validateWorkspaceRegistrationDocuments(
  ctx: FrameworkContext,
  ns: NamespaceContext,
  project: any,
  local: any,
  manifest: any,
): void {
  const schemas = new SchemaValidator(ctx);
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  schemas.assertValid("project.schema.json", project, projectRel);
  schemas.assertValid("local-config.schema.json", local, localRel);
  schemas.assertValid("runtime-manifest.schema.json", manifest, `${ns.runtimeDir}/manifest.yaml`);
  validateProjectMembership(ctx, project);
  validateLocalMembership(ctx, local);
  validateIdentity(project, local, manifest);
  const identity = readCompleteCurrentIdentity(project);
  if (!identity) {
    throw new ValidationFailure(["complete current operating identity is required"], "Workspace validation failed");
  }
  const registered = new Set((project.workspace?.repos ?? []).map((entry: any) => entry.id));
  for (const id of Object.keys(local.repo_connections ?? {})) {
    if (!registered.has(id)) {
      throw new ValidationFailure([`repo binding "${id}" is not registered`], "Workspace validation failed");
    }
  }
}

export function composeRepoRegistrations(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  inputs: readonly RepoRegistrationInput[],
): RegistrationComposition {
  if (inputs.length === 0) {
    const project = readEffectiveDocument(target, plan, projectPath(ns, "project.yaml"));
    const local = readEffectiveDocument(target, plan, localPath(ns, "config.yaml"));
    return { plan, registrations: [], project, local };
  }

  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const project = readEffectiveDocument(target, plan, projectRel);
  const local = readEffectiveDocument(target, plan, localRel);
  const prepared = prepareRepoRegistrations(target.root, project, local, inputs);
  const entries = plan.entries.map((entry) => {
    if (entry.path === projectRel) {
      return documentEntry(target, entry, serializeProjectConfig(prepared.project), "workspace source-repo registration");
    }
    if (entry.path === localRel) {
      return documentEntry(target, entry, serializeLocalConfig(prepared.local), "machine-local source-repo bindings");
    }
    return entry;
  });
  return {
    plan: { entries },
    registrations: prepared.registrations,
    project: prepared.project,
    local: prepared.local,
  };
}

function readEffectiveDocument(target: TargetRepoContext, plan: Plan, relPath: string): any {
  const entry = plan.entries.find((candidate) => candidate.path === relPath);
  if (!entry) throw new CliError(`Configuration plan is missing ${relPath}.`);
  if (entry.action === "CONFLICT") throw new CliError(`Configuration plan conflicts at ${relPath}.`);
  const text = entry.desiredContent ?? readTextIfExists(path.join(target.root, relPath));
  if (!text) throw new CliError(`Configuration plan did not produce ${relPath}.`);
  return parseYaml(text);
}

function documentEntry(
  target: TargetRepoContext,
  original: PlanEntry,
  desiredContent: string,
  reason: string,
): PlanEntry {
  if (original.action === "CONFLICT") return original;
  const current = readTextIfExists(path.join(target.root, original.path));
  const action = current === undefined ? "CREATE" : current === desiredContent ? "NO_CHANGE" : "UPDATE";
  return {
    ...original,
    action,
    reason,
    ...(action === "NO_CHANGE" ? { desiredContent: undefined } : { desiredContent }),
  };
}

/** Expand a leading `~` (quoted shell arguments and prompt answers are not expanded by the shell). */
export function expandHomePath(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "~") return os.homedir();
  if (/^~[\\/]/.test(trimmed)) return path.join(os.homedir(), trimmed.slice(2));
  return trimmed;
}

/**
 * Split a typed list of repository paths. A comma separates paths, except where consecutive pieces
 * together name an existing directory (a path that contains a comma); that path is kept whole.
 * Relative pieces are resolved against `baseDir`, the control root registration also uses.
 */
export function splitRepoPathList(raw: string, baseDir: string): string[] {
  const pieces = raw.split(",");
  const result: string[] = [];
  for (let start = 0; start < pieces.length;) {
    let end = pieces.length;
    while (end > start + 1 && !isExistingDirectory(baseDir, expandHomePath(pieces.slice(start, end).join(",")))) end -= 1;
    const value = expandHomePath(pieces.slice(start, end).join(","));
    if (value) result.push(value);
    start = end;
  }
  return result;
}

function isExistingDirectory(baseDir: string, value: string): boolean {
  if (!value) return false;
  // Not path.resolve: it would collapse "a, ../b" into "b" and swallow the separator.
  try { return fs.statSync(path.isAbsolute(value) ? value : `${baseDir}${path.sep}${value}`).isDirectory(); } catch { return false; }
}
