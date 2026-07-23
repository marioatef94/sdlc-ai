import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath } from "../framework/paths.js";
import { serializeLocalConfig } from "../config/local-config.js";
import { serializeProjectConfig } from "../config/project-config.js";
import { assertRepositoryId, normalizeId, readCompleteCurrentIdentity, validateIdentity } from "../config/scope.js";
import type { FrameworkContext, Plan, PlanEntry, TargetRepositoryContext } from "../types/index.js";
import { CliError, ValidationFailure } from "../types/index.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { validateLocalMembership, validateProjectMembership } from "../validation/semantic-validator.js";
import {
  assertBindableRepository,
  probeRepository,
  type RepositoryProbe,
} from "./repository-binding.js";

export const repositoryTypeChoices = [
  { value: "service", label: "Service" },
  { value: "web-application", label: "Web application" },
  { value: "mobile-application", label: "Mobile application" },
  { value: "library", label: "Library/package" },
  { value: "infrastructure", label: "Infrastructure" },
  { value: "design-system", label: "Design system" },
  { value: "documentation", label: "Documentation" },
  { value: "monolith", label: "Monolith" },
  { value: "unspecified", label: "Other/unspecified" },
] as const;

export type RepositoryType = typeof repositoryTypeChoices[number]["value"];

export interface RepositoryRegistrationInput {
  path: string;
  id: string;
  displayName: string;
  repositoryType: RepositoryType;
}

export interface PreparedRepositoryRegistration {
  input: RepositoryRegistrationInput;
  canonicalPath: string;
  probe: RepositoryProbe & { state: "available"; canonicalPath: string };
}

export interface RepositoryRegistrationDefaults {
  resolvedPath: string;
  id?: string;
  displayName: string;
}

export interface RegistrationComposition {
  plan: Plan;
  registrations: PreparedRepositoryRegistration[];
  project: any;
  local: any;
}

export function inferRepositoryRegistrationDefaults(
  controlRoot: string,
  configuredPath: string,
): RepositoryRegistrationDefaults {
  const resolvedPath = path.resolve(controlRoot, configuredPath.trim());
  const folder = path.basename(resolvedPath);
  return {
    resolvedPath,
    id: normalizeId(folder),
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

export function prepareRepositoryRegistrations(
  controlRoot: string,
  project: any,
  local: any,
  inputs: readonly RepositoryRegistrationInput[],
): {
  project: any;
  local: any;
  registrations: PreparedRepositoryRegistration[];
} {
  const identity = readCompleteCurrentIdentity(project);
  if (!identity || identity.mode !== "workspace" || identity.workspaceRole !== "root") {
    throw new CliError("Repository registration requires a workspace control repository. No files were changed.");
  }

  const candidateProject = structuredClone(project);
  const candidateLocal = structuredClone(local);
  const repositories = [...(candidateProject.workspace?.repositories ?? [])];
  const knownIds = new Set<string>(repositories.map((entry: any) => entry.id));
  const canonicalPaths = canonicalRepositoryPaths(controlRoot, candidateLocal);
  const prepared: PreparedRepositoryRegistration[] = [];

  for (const raw of inputs) {
    const input: RepositoryRegistrationInput = {
      path: raw.path.trim(),
      id: raw.id.trim(),
      displayName: raw.displayName.trim(),
      repositoryType: raw.repositoryType,
    };
    assertRepositoryId(input.id);
    if (knownIds.has(input.id)) {
      throw new CliError(`Repository "${input.id}" is already registered. Choose a different repository ID. No files were changed.`);
    }
    if (!input.displayName) {
      throw new CliError("Repository display name is required. No files were changed.");
    }
    if (!repositoryTypeChoices.some((choice) => choice.value === input.repositoryType)) {
      throw new CliError(`Unsupported repository type "${input.repositoryType}". No files were changed.`);
    }

    const probe = assertBindableRepository(controlRoot, input.path, canonicalPaths);
    canonicalPaths.push(probe.canonicalPath);
    knownIds.add(input.id);
    repositories.push({
      id: input.id,
      display_name: input.displayName,
      enabled: true,
      classification: {
        repository_type: input.repositoryType,
        source: "human",
        status: "confirmed",
      },
    });
    candidateLocal.repository_connections = {
      ...(candidateLocal.repository_connections ?? {}),
      [input.id]: { path: probe.canonicalPath },
    };
    prepared.push({ input, canonicalPath: probe.canonicalPath, probe });
  }

  candidateProject.workspace.repositories = repositories;
  return { project: candidateProject, local: candidateLocal, registrations: prepared };
}

export function canonicalRepositoryPaths(controlRoot: string, local: any): string[] {
  return Object.values<any>(local?.repository_connections ?? {})
    .map((connection) => probeRepository(controlRoot, connection.path).canonicalPath)
    .filter((value): value is string => Boolean(value));
}

export function validateRepositoryRegistrationPath(
  controlRoot: string,
  configuredPath: string,
  existingCanonicalPaths: string[],
): RepositoryProbe & { state: "available"; canonicalPath: string } {
  return assertBindableRepository(controlRoot, configuredPath.trim(), existingCanonicalPaths);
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
  const registered = new Set((project.workspace?.repositories ?? []).map((entry: any) => entry.id));
  for (const id of Object.keys(local.repository_connections ?? {})) {
    if (!registered.has(id)) {
      throw new ValidationFailure([`repository binding "${id}" is not registered`], "Workspace validation failed");
    }
  }
}

export function composeRepositoryRegistrations(
  target: TargetRepositoryContext,
  ns: NamespaceContext,
  plan: Plan,
  inputs: readonly RepositoryRegistrationInput[],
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
  const prepared = prepareRepositoryRegistrations(target.root, project, local, inputs);
  const entries = plan.entries.map((entry) => {
    if (entry.path === projectRel) {
      return documentEntry(target, entry, serializeProjectConfig(prepared.project), "workspace source-repository registration");
    }
    if (entry.path === localRel) {
      return documentEntry(target, entry, serializeLocalConfig(prepared.local), "machine-local source-repository bindings");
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

function readEffectiveDocument(target: TargetRepositoryContext, plan: Plan, relPath: string): any {
  const entry = plan.entries.find((candidate) => candidate.path === relPath);
  if (!entry) throw new CliError(`Configuration plan is missing ${relPath}. No files were changed.`);
  if (entry.action === "CONFLICT") throw new CliError(`Configuration plan conflicts at ${relPath}. No files were changed.`);
  const text = entry.desiredContent ?? readTextIfExists(path.join(target.root, relPath));
  if (!text) throw new CliError(`Configuration plan did not produce ${relPath}. No files were changed.`);
  return parseYaml(text);
}

function documentEntry(
  target: TargetRepositoryContext,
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
