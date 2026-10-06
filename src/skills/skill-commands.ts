import * as path from "node:path";
import * as fs from "node:fs";
import { CliError, type Deps } from "../types/index.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import {
  listSkillIds,
  readSkill,
  removeSkillFiles,
  skillsAreIdentical,
  skillsRootForScope,
  validateSkillId,
  writeSkill,
} from "./store.js";
import { readImportSource } from "./import.js";
import {
  applySkillMaterialization,
  configuredAdapterIds,
  nativeSkillRoot,
  planSkillMaterialization,
  planSkillRemovalMaterialization,
  pruneEmptyNativeSkillDirs,
  SUPPORTED_ADAPTERS,
} from "./materialize.js";
import { CanonicalSkill, SkillScope, isSkillScope } from "./types.js";
import { NamespaceContext } from "../framework/namespace.js";
import { mappingFile, readMappings, writeMappings, validateMapping, type SkillMapping } from "./mapping.js";
import { describeSkillRouting, suggestSkillRouting, type SkillRoutingSuggestion } from "../routing/skill-routing.js";

export interface SkillAddOptions {
  scope?: string;
  path?: string;
  name?: string;
  request?: string;
  dryRun: boolean;
  yes: boolean;
  policy?: string;
  phase?: string[];
  pathPrefix?: string[];
  topic?: string[];
  sourceUrl?: string;
  sourceRevision?: string;
  relevantWhen?: string[];
}

/** Optional single-line provenance values; stored as inert metadata, never fetched or executed. */
function provenanceValue(label: string, value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500 || /[\r\n\0]/.test(trimmed)) throw new CliError(`Invalid ${label}: provide a non-empty single-line value of at most 500 characters.`);
  return trimmed;
}

export interface SkillAddPrompts {
  path(): Promise<string>;
  name(initial?: string): Promise<string>;
  /** Global listed first, Project second — no default is silently chosen. */
  scope(): Promise<SkillScope>;
  notes(): Promise<string>;
  policy?(): Promise<"on-demand" | "suggest">;
  phases?(): Promise<string[]>;
  conditions?(): Promise<{ pathPrefix: string[]; topic: string[] }>;
  /** Unified Routing: show the recommended routing and ask Accept / Customize / Manual only. */
  routing?(suggestion: SkillRoutingSuggestion): Promise<"accept" | "customize" | "manual">;
  customize?(skillId: string, scope: SkillScope, suggestion: SkillRoutingSuggestion): Promise<SkillMapping>;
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
  const suggestion = suggestSkillRouting({ meta: { name: name.trim(), description: imported.description ?? "" } as CanonicalSkill["meta"], instructions: imported.body ?? "" });
  let routingDecision: "accept" | "customize" | "manual" | undefined;
  const conditionFlags = Boolean(opts.phase?.length || opts.pathPrefix?.length || opts.topic?.length || opts.relevantWhen?.length);
  if (opts.policy === undefined && conditionFlags) throw new CliError("Mapping conditions require --policy suggest or required.");
  if (opts.policy === undefined && deps.isInteractive() && prompts.routing) {
    deps.out(`Skill imported: ${name.trim()}`);
    deps.out("Recommended routing:");
    for (const line of describeSkillRouting({ policy: suggestion.activation, phases: suggestion.phases, topics: suggestion.topics, path_prefixes: [], relevant_when: suggestion.relevant_when })) deps.out(`  ${line}`);
    for (const note of suggestion.notes) deps.out(`  Note: ${note}`);
    routingDecision = await prompts.routing(suggestion);
  }
  const policy = routingDecision === "accept" ? (suggestion.activation === "manual" ? "manual" : suggestion.activation)
    : routingDecision === "manual" ? "manual"
      : routingDecision === "customize" && prompts.customize ? "custom"
        : opts.policy ?? (deps.isInteractive() && prompts.policy && !prompts.routing ? await prompts.policy() : "on-demand");
  if ((policy === "on-demand" || policy === "manual") && (opts.phase?.length || opts.pathPrefix?.length || opts.topic?.length || opts.relevantWhen?.length)) throw new CliError("Mapping conditions require --policy suggest or required.");
  if (!["on-demand", "manual", "suggest", "required", "custom"].includes(policy)) throw new CliError(`Invalid --policy "${policy}". Valid: on-demand, manual, suggest, required.`);
  const conditional = policy === "suggest" || policy === "required";
  const fromSuggestion = routingDecision === "accept";
  const phases = conditional ? (fromSuggestion ? suggestion.phases : opts.phase?.length ? opts.phase : await prompts.phases?.() ?? []) : [];
  const conditions = conditional
    ? fromSuggestion ? { pathPrefix: [], topic: suggestion.topics, relevantWhen: suggestion.relevant_when }
      : opts.pathPrefix?.length || opts.topic?.length || opts.relevantWhen?.length ? { pathPrefix: opts.pathPrefix ?? [], topic: opts.topic ?? [], relevantWhen: opts.relevantWhen ?? [] } : { relevantWhen: [], ...await prompts.conditions?.() ?? { pathPrefix: [], topic: [] } }
    : { pathPrefix: [], topic: [], relevantWhen: [] };

  const ns = scope === "project" ? resolveNamespace(root) : undefined;
  if (scope === "project" && !ns) {
    throw new CliError("Project-scoped skills require Poimen to be configured in this repository first.");
  }

  const id = deriveIdFromName(name);
  validateSkillId(id);
  const upstreamUrl = provenanceValue("--source-url", opts.sourceUrl);
  const revision = provenanceValue("--source-revision", opts.sourceRevision);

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
      source: {
        imported_from: imported.importedFrom,
        imported_at: new Date().toISOString(),
        ...(upstreamUrl ? { upstream_url: upstreamUrl } : {}),
        ...(revision ? { revision } : {}),
      },
    },
    instructions,
    files: imported.files,
  };

  const canonicalDir = path.join(skillsRootForScope(scope, root, ns, env), id);
  if (fs.existsSync(canonicalDir) && fs.lstatSync(canonicalDir).isSymbolicLink()) throw new CliError(`Canonical skill path is a symlink: ${canonicalDir}`);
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
  if (fs.existsSync(canonicalDir) || fs.existsSync(path.dirname(canonicalDir)) && fs.readdirSync(path.dirname(canonicalDir)).includes(id)) {
    throw new CliError(`Canonical skill path ${canonicalDir} already exists without a valid Poimen skill; refusing to overwrite it.`);
  }

  const adapterIds = configuredAdapterIds(root, ns ?? resolveNamespace(root) ?? ({ projectDir: "" } as NamespaceContext));
  const effectiveNs = ns ?? resolveNamespace(root);
  const nativeRoot = nativeSkillRoot(scope, root, env);
  const plan = effectiveNs ? planSkillMaterialization(nativeRoot, effectiveNs, candidate, adapterIds) : [];
  const mapping = policy === "custom"
    ? await prompts.customize!(id, scope, suggestion)
    : conditional || policy === "manual"
      ? validateMapping({ skill_id: id, scope, policy, phases, path_prefixes: conditions.pathPrefix, topics: conditions.topic, relevant_when: conditions.relevantWhen })
      : undefined;
  if (mapping && !effectiveNs) throw new CliError("A project must be configured before a skill can be mapped.");
  const mappings = mapping ? readMappings(root) : [];
  if (mapping && mappings.some((item) => item.skill_id === id && item.scope === scope)) throw new CliError("A mapping for this skill already exists; use poimen skill map set.");
  const conflicts = plan.filter((entry) => entry.action === "CONFLICT");

  deps.out(`Skill: ${candidate.meta.name} (${id}), scope: ${scope}`);
  deps.out(`Canonical storage: ${scope === "global" ? "global Poimen home" : `${effectiveNs?.projectDir}/skills/${id}`}`);
  deps.out(`  CREATE skill.yaml`);
  deps.out(`  CREATE instructions.md\n${candidate.instructions}`);
  for (const [file, encoded] of Object.entries(candidate.files ?? {})) deps.out(`  CREATE files/${file}\n${Buffer.from(encoded, "base64").toString("utf8")}`);
  if (mapping) { deps.out("Project routing (saved with this skill):"); for (const line of describeSkillRouting(mapping)) deps.out(`  ${line}`); }
  else {
    deps.out("Project use: available on demand; no mapping");
    if (effectiveNs) deps.out(`Recommended routing (not saved; confirm with poimen skill route): ${describeSkillRouting({ policy: suggestion.activation, phases: suggestion.phases, topics: suggestion.topics, path_prefixes: [], relevant_when: suggestion.relevant_when }).join("; ")}`);
  }
  if (mapping) deps.out(`  UPDATE ${effectiveNs?.projectDir}/skill-mappings.yaml`);
  deps.out(`Source: ${imported.importedFrom}${upstreamUrl ? `; upstream ${upstreamUrl}` : ""}${revision ? `; revision ${revision}` : ""}`);
  deps.out(`Native adapters: ${adapterIds.length ? adapterIds.join(", ") : "none configured"}`);
  if (scope === "global" && plan.length) deps.out(`Native surfaces: user-level (${nativeRoot}); available to every project without repository copies.`);
  deps.out("Limitation: native skill availability is materialized; actual agent invocation is not verified.");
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
  if (effectiveNs && plan.length) applySkillMaterialization(nativeRoot, plan);
  if (mapping) writeMappings(root, [...mappings, mapping]);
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
      deps.out(`  ${id}  ${skill.meta.name}  [${skill.meta.status}]  ${ns ? readMappings(root).find((m) => m.scope === "global" && m.skill_id === id)?.policy ?? "on-demand" : "on-demand"}`);
      const provenance = describeSource(skill.meta.source);
      if (provenance) deps.out(`      ${provenance}`);
    }
  }
  if (projectIds.length) {
    deps.out("PROJECT (this repository):");
    for (const id of projectIds) {
      const skill = readSkill("project", id, root, ns, env)!;
      deps.out(`  ${id}  ${skill.meta.name}  [${skill.meta.status}]  ${readMappings(root).find((m) => m.scope === "project" && m.skill_id === id)?.policy ?? "on-demand"}`);
      const provenance = describeSource(skill.meta.source);
      if (provenance) deps.out(`      ${provenance}`);
    }
  }
  return 0;
}

function describeSource(source: CanonicalSkill["meta"]["source"]): string | undefined {
  if (!source) return undefined;
  return [
    `source: ${source.imported_from}`,
    ...(source.upstream_url ? [`upstream: ${source.upstream_url}`] : []),
    ...(source.revision ? [`revision: ${source.revision}`] : []),
  ].join("; ");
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
  const skill = readSkill(scope, id, root, scope === "project" ? ns : undefined, env)!;
  const nativeRoot = nativeSkillRoot(scope, root, env);
  // Global skills live at the user level; earlier releases materialized them into the
  // invoking repository, so Poimen-managed copies there are cleaned up too (foreign files are preserved).
  const roots = scope === "global" && path.resolve(nativeRoot) !== root ? [nativeRoot, root] : [nativeRoot];
  // User-level cleanup checks every supported surface: removal only deletes Poimen-marked files,
  // and the adapters configured in the invoking project may differ from those that received the skill.
  const adaptersFor = (target: string): readonly string[] => scope === "global" && target === nativeRoot ? SUPPORTED_ADAPTERS : adapterIds;
  const removalPlans = roots.map((target) => ({ target, adapters: adaptersFor(target), plan: planSkillRemovalMaterialization(target, id, adaptersFor(target), skill) }));
  const removalPlan = removalPlans.flatMap((entry) => entry.plan.map((item) => ({ ...item, path: roots.length > 1 ? path.join(entry.target, item.path) : item.path })));
  const currentMappings = ns ? readMappings(root) : [];
  const mapped = currentMappings.some((m) => m.skill_id === id && m.scope === scope);
  const toDelete = removalPlan.filter((entry) => entry.action === "DELETE");

  deps.out(`Skill: ${id}, scope: ${scope}`);
  deps.out(`Canonical: ${scope === "global" ? "global Poimen home" : `${ns?.projectDir}/skills/${id}`} (will be deleted)`);
  if (mapped) deps.out(`  REMOVE ${ns?.projectDir}/skill-mappings.yaml entry for ${id}`);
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

  for (const { target, adapters, plan } of removalPlans) {
    const deletions = plan.filter((entry) => entry.action === "DELETE");
    if (deletions.length) applySkillMaterialization(target, deletions);
    pruneEmptyNativeSkillDirs(target, id, adapters);
  }
  removeSkillFiles(scope, id, root, scope === "project" ? ns : undefined, env);
  if (mapped) writeMappings(root, currentMappings.filter((m) => !(m.skill_id === id && m.scope === scope)));
  deps.out(`Removed skill "${id}" (${scope}).`);
  return 0;
}

export interface SkillMapOptions { scope: SkillScope; phase: string[]; pathPrefix: string[]; topic: string[]; relevantWhen?: string[]; activation?: string; dryRun: boolean; yes: boolean }

export async function runSkillMapSetCommand(cwd: string, id: string, opts: SkillMapOptions, deps: Pick<Deps, "out" | "confirm">, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const root = path.resolve(cwd);
  if (!isSkillScope(opts.scope)) throw new CliError("Mapping --scope must be global or project.");
  const ns = resolveNamespace(root);
  if (!ns) throw new CliError("Skill mapping requires a configured project.");
  if (!readSkill(opts.scope, id, root, opts.scope === "project" ? ns : undefined, env)) throw new CliError(`Skill ${id} (${opts.scope}) is not installed.`);
  const mapping = validateMapping({ skill_id: id, scope: opts.scope, policy: opts.activation ?? "suggest", phases: opts.phase, path_prefixes: opts.pathPrefix, topics: opts.topic, relevant_when: opts.relevantWhen ?? [] });
  const previous = readMappings(root);
  deps.out(`Mapping ${id} (${opts.scope}): ${mapping.policy} in ${mapping.phases.join(", ") || "any phase (lifecycle-independent)"}; paths=${mapping.path_prefixes.join(",")}; topics=${mapping.topics.join(",")}${mapping.relevant_when?.length ? `; relevant when=${mapping.relevant_when.join(",")}` : ""}`);
  deps.out(`UPDATE ${path.relative(root, mappingFile(root))}; canonical skill remains installed.`);
  if (opts.dryRun) { deps.out("Dry run: no files were changed."); return 0; }
  if (!opts.yes && !await deps.confirm(`Set mapping for ${id}?`)) return 1;
  writeMappings(root, [...previous.filter((item) => item.skill_id !== id || item.scope !== opts.scope), mapping]);
  return 0;
}

export async function runSkillMapRemoveCommand(cwd: string, id: string, scope: SkillScope, dryRun: boolean, yes: boolean, deps: Pick<Deps, "out" | "confirm">): Promise<number> {
  const root = path.resolve(cwd);
  if (!isSkillScope(scope)) throw new CliError("Mapping --scope must be global or project.");
  const previous = readMappings(root);
  if (!previous.some((m) => m.skill_id === id && m.scope === scope)) throw new CliError(`No mapping for ${id} (${scope}).`);
  deps.out(`REMOVE mapping ${id} (${scope}); canonical skill remains installed.`);
  if (dryRun) { deps.out("Dry run: no files were changed."); return 0; }
  if (!yes && !await deps.confirm(`Remove mapping for ${id}?`)) return 1;
  writeMappings(root, previous.filter((m) => m.skill_id !== id || m.scope !== scope));
  return 0;
}

export function runSkillMapListCommand(cwd: string, deps: Pick<Deps, "out">): number {
  const mappings = readMappings(path.resolve(cwd));
  if (!mappings.length) deps.out("No project skill mappings.");
  for (const m of mappings) deps.out(`${m.skill_id} (${m.scope}): ${m.policy}; phases=${m.phases.join(",") || "none"}; paths=${m.path_prefixes.join(",")}; topics=${m.topics.join(",")}${m.relevant_when?.length ? `; relevant when=${m.relevant_when.join(",")}` : ""}`);
  return 0;
}
