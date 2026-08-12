import * as path from "node:path";
import { CliError, type Deps } from "../types/index.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import {
  listSkillIds,
  readSkill,
  removeSkillFiles,
  skillsAreIdentical,
  validateSkillId,
  writeSkill,
} from "./store.js";
import { readImportSource } from "./import.js";
import {
  applySkillMaterialization,
  configuredAdapterIds,
  planSkillMaterialization,
  planSkillRemovalMaterialization,
} from "./materialize.js";
import { CanonicalSkill, SkillScope, isSkillScope } from "./types.js";
import { NamespaceContext } from "../framework/namespace.js";

export interface SkillAddOptions {
  scope?: string;
  path?: string;
  name?: string;
  request?: string;
  dryRun: boolean;
  yes: boolean;
}

export interface SkillAddPrompts {
  path(): Promise<string>;
  name(initial?: string): Promise<string>;
  /** Global listed first, Project second — no default is silently chosen. */
  scope(): Promise<SkillScope>;
  notes(): Promise<string>;
}

function resolveNamespace(root: string): NamespaceContext | undefined {
  const result = discoverNamespace(root);
  return result.status === "configured" ? result.ns : undefined;
}

function deriveIdFromName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "skill";
}

/**
 * `poimen skill add`. Fully non-interactive when `--path`/`--name`/`--scope`
 * are all supplied; otherwise prompts for the missing fields via `prompts`.
 *
 * Deliberately does NOT default `--scope` the way the older shared
 * maintenance-scope parser defaults to "global" (see
 * src/workflows/maintenance-scope.ts) for add-role/add-guardrail/add-profile.
 * Custom-skill ownership (global vs. project) has real, differently-scoped
 * storage and materialization consequences, so an unspecified scope must
 * stop and ask rather than silently picking one.
 */
export async function runSkillAddCommand(
  cwd: string,
  opts: SkillAddOptions,
  deps: Pick<Deps, "out" | "confirm" | "isInteractive">,
  prompts: SkillAddPrompts,
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const root = path.resolve(cwd);
  const interactive = !opts.path || !opts.name || !opts.scope;
  if (interactive && !deps.isInteractive()) {
    throw new CliError("Missing --scope, --path, or --name and no interactive terminal is attached. Supply all three non-interactively.");
  }

  let scope: SkillScope;
  if (opts.scope !== undefined) {
    if (!isSkillScope(opts.scope)) throw new CliError(`Invalid --scope "${opts.scope}". Valid values: global, project.`);
    scope = opts.scope;
  } else {
    scope = await prompts.scope();
  }

  const importPath = opts.path ?? await prompts.path();
  const imported = readImportSource(importPath);
  const name = opts.name ?? await prompts.name(imported.name);
  if (!name.trim()) throw new CliError("Skill name is required.");
  const request = opts.request !== undefined ? opts.request : (deps.isInteractive() ? await prompts.notes() : "");

  const ns = scope === "project" ? resolveNamespace(root) : undefined;
  if (scope === "project" && !ns) {
    throw new CliError("Project-scoped skills require Poimen to be configured in this repository first.");
  }

  const id = deriveIdFromName(name);
  validateSkillId(id);

  const instructions = imported.body || `${name.trim()}\n`;
  const candidate: CanonicalSkill = {
    meta: {
      id,
      name: name.trim(),
      description: imported.description ?? `${name.trim()} (imported from ${path.basename(imported.importedFrom)})`,
      scope,
      status: "active",
      ...(request?.trim() ? { request: request.trim() } : {}),
      invocation: { explicit_only: false },
      source: { imported_from: imported.importedFrom, imported_at: new Date().toISOString() },
    },
    instructions,
  };

  const existing = readSkill(scope, id, root, ns, env);
  if (existing) {
    if (skillsAreIdentical(existing, candidate)) {
      deps.out(`Skill "${id}" (${scope}) already exists with identical content. Nothing to do.`);
      return 0;
    }
    throw new CliError(
      `Skill "${id}" already exists in ${scope} scope with different content. ` +
      "Remove it first (poimen skill remove) or choose a different name before re-adding.",
    );
  }

  const adapterIds = configuredAdapterIds(root, ns ?? resolveNamespace(root) ?? ({ projectDir: "" } as NamespaceContext));
  const effectiveNs = ns ?? resolveNamespace(root);
  const plan = effectiveNs ? planSkillMaterialization(root, effectiveNs, candidate, adapterIds) : [];
  const conflicts = plan.filter((entry) => entry.action === "CONFLICT");

  deps.out(`Skill: ${candidate.meta.name} (${id}), scope: ${scope}`);
  deps.out(`Canonical storage: ${scope === "global" ? "global Poimen home" : `${effectiveNs?.projectDir}/skills/${id}`}`);
  for (const entry of plan) {
    if (entry.action === "CREATE" || entry.action === "UPDATE") deps.out(`  ${entry.action} ${entry.path} (${entry.owner})`);
  }
  if (conflicts.length) {
    for (const entry of conflicts) deps.out(`  CONFLICT ${entry.path} (${entry.owner}): ${entry.reason}`);
    throw new CliError("Cannot add this skill: a configured coding agent's native surface could not be materialized. No files were changed.");
  }

  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (!opts.yes && !await deps.confirm(`Add skill "${id}" (${scope})?`)) {
    deps.out("Cancelled. No files were changed.");
    return 1;
  }

  writeSkill(scope, candidate, root, ns, env);
  if (effectiveNs && plan.length) applySkillMaterialization(root, plan);
  deps.out(`Added skill "${id}" (${scope}).`);
  return 0;
}

export function runSkillListCommand(cwd: string, deps: Pick<Deps, "out">, env: NodeJS.ProcessEnv = process.env): number {
  const root = path.resolve(cwd);
  const ns = resolveNamespace(root);
  const globalIds = listSkillIds("global", root, undefined, env);
  const projectIds = ns ? listSkillIds("project", root, ns, env) : [];
  if (!globalIds.length && !projectIds.length) {
    deps.out("No custom skills. Add one:  poimen skill add");
    return 0;
  }
  if (globalIds.length) {
    deps.out("GLOBAL (cross-project):");
    for (const id of globalIds) {
      const skill = readSkill("global", id, root, undefined, env)!;
      deps.out(`  ${id}  ${skill.meta.name}  [${skill.meta.status}]`);
    }
  }
  if (projectIds.length) {
    deps.out("PROJECT (this repository):");
    for (const id of projectIds) {
      const skill = readSkill("project", id, root, ns, env)!;
      deps.out(`  ${id}  ${skill.meta.name}  [${skill.meta.status}]`);
    }
  }
  return 0;
}

export interface SkillRemoveOptions {
  scope?: string;
  dryRun: boolean;
  yes: boolean;
}

export async function runSkillRemoveCommand(
  cwd: string,
  id: string,
  opts: SkillRemoveOptions,
  deps: Pick<Deps, "out" | "confirm">,
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const root = path.resolve(cwd);
  const ns = resolveNamespace(root);
  const inGlobal = Boolean(readSkill("global", id, root, undefined, env));
  const inProject = ns ? Boolean(readSkill("project", id, root, ns, env)) : false;

  if (!inGlobal && !inProject) throw new CliError(`No skill "${id}" found in global or project scope.`);
  if (inGlobal && inProject && !opts.scope) {
    throw new CliError(`Skill "${id}" exists in both global and project scope. Specify --scope global|project to disambiguate.`);
  }
  let scope: SkillScope;
  if (opts.scope) {
    if (!isSkillScope(opts.scope)) throw new CliError(`Invalid --scope "${opts.scope}". Valid values: global, project.`);
    scope = opts.scope;
    if (scope === "global" && !inGlobal) throw new CliError(`No global-scope skill "${id}" found.`);
    if (scope === "project" && !inProject) throw new CliError(`No project-scope skill "${id}" found.`);
  } else {
    scope = inGlobal ? "global" : "project";
  }

  const adapterIds = configuredAdapterIds(root, ns ?? ({ projectDir: "" } as NamespaceContext));
  const removalPlan = planSkillRemovalMaterialization(root, id, adapterIds);
  const toDelete = removalPlan.filter((entry) => entry.action === "DELETE");

  deps.out(`Skill: ${id}, scope: ${scope}`);
  deps.out(`Canonical: ${scope === "global" ? "global Poimen home" : `${ns?.projectDir}/skills/${id}`} (will be deleted)`);
  for (const entry of toDelete) deps.out(`  DELETE ${entry.path} (${entry.owner})`);
  for (const entry of removalPlan.filter((entry) => entry.action === "PRESERVE")) {
    deps.out(`  PRESERVE ${entry.path} (${entry.owner}): not Poimen-managed`);
  }

  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (!opts.yes && !await deps.confirm(`Remove skill "${id}" (${scope})?`)) {
    deps.out("Cancelled. No files were changed.");
    return 1;
  }

  if (toDelete.length) applySkillMaterialization(root, toDelete);
  removeSkillFiles(scope, id, root, scope === "project" ? ns : undefined, env);
  deps.out(`Removed skill "${id}" (${scope}).`);
  return 0;
}
