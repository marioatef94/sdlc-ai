import * as path from "node:path";
import { pathToFileURL } from "node:url";
import * as fs from "node:fs";
import { CliError, type Deps, type PlanEntry } from "../types/index.js";
import { getAdapter } from "../adapters/registry.js";
import { resolveManagedPath } from "../utils/filesystem.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import {
  listSkillIds,
  readSkill,
  planSkillFilesRemoval,
  removeSkillFiles,
  skillsAreIdentical,
  skillsRootForScope,
  validateSkillId,
  writeSkill,
} from "./store.js";
import { readImportSource } from "./import.js";
import { escapeTerminalControls, escapeTerminalField as field } from "./terminal-text.js";

export { escapeTerminalControls };
import {
  applySkillMaterialization,
  configuredAdapterIds,
  describeInvocationPolicy,
  describePolicyConflict,
  isSkillPolicyPath,
  nativeSkillRoot,
  planSkillPolicyReconciliation,
  reservedSkillPolicy,
  planSkillMaterialization,
  planSkillRemovalMaterialization,
  pruneEmptyNativeSkillDirs,
  SUPPORTED_ADAPTERS,
} from "./materialize.js";
import { CanonicalSkill, SkillScope, isSkillScope } from "./types.js";
import { NamespaceContext } from "../framework/namespace.js";
import { mappingFile, readMappings, writeMappings, validateMapping } from "./mapping.js";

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
  /** Imported skills are explicit-only (user-invoked) unless this is set. */
  allowModelInvocation?: boolean;
  sourceUrl?: string;
  sourceRevision?: string;
}

/** Query/fragment parameter name parts that carry credentials (e.g. ?token=, ?sig=, X-Amz-Signature, #access_token). */
const CREDENTIAL_PARAM_PARTS = new Set([
  "token", "key", "apikey", "sig", "signature", "secret", "password", "passwd", "pwd", "pass",
  "credential", "credentials", "auth", "authorization", "bearer", "jwt", "session", "sessionid", "sas", "otp", "pat",
]);
const CREDENTIAL_PARAM_SUBSTRINGS = ["token", "secret", "signature", "password", "credential", "apikey", "privatekey"];

function looksLikeCredentialParam(name: string): boolean {
  const lower = name.toLowerCase();
  const compact = lower.replace(/[^a-z0-9]/g, "");
  return lower.split(/[^a-z0-9]+/).some((part) => CREDENTIAL_PARAM_PARTS.has(part))
    || CREDENTIAL_PARAM_SUBSTRINGS.some((fragment) => compact.includes(fragment));
}

function credentialParams(params: URLSearchParams): string[] {
  return [...new Set([...params.keys()].filter(looksLikeCredentialParam))];
}

/** Optional single-line provenance values; stored as inert metadata, never fetched or executed. */
function provenanceValue(label: string, value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500 || /[\r\n\0]/.test(trimmed)) throw new CliError(`Invalid ${label}: provide a non-empty single-line value of at most 500 characters.`);
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/@\s]*@/i.test(trimmed)) throw new CliError(`Invalid ${label}: remove credentials from the URL (user:password@ or token@). No files were changed.`);
  return trimmed;
}

/**
 * Credential-shaped names anywhere after the first `?` or `#`, however the query or fragment
 * is nested (`#state=x?access_token=y`, `#/route?key=z`, `?a=1#b?token=2`). Parsing the
 * fragment as one query string misses embedded parameters, so the raw tail is split on every
 * separator.
 */
function credentialNamesInTail(tail: string): string[] {
  const names: string[] = [];
  for (const piece of tail.split(/[?&#;]/)) {
    const eq = piece.indexOf("=");
    if (eq <= 0) continue;
    let name = piece.slice(0, eq);
    try { name = decodeURIComponent(name); } catch { /* keep the raw name */ }
    for (const candidate of name.split("/")) if (candidate && looksLikeCredentialParam(candidate)) names.push(candidate);
  }
  return [...new Set(names)];
}

/**
 * Provenance policy: a URL-shaped source must be http(s) without userinfo. Credential-named
 * query/fragment parameters are rejected; every other query and fragment is dropped, so
 * nothing from them is stored or printed. Returns the stored form and whether anything was removed.
 */
function provenanceUrl(label: string, value: string | undefined): { url: string | undefined; stripped: boolean } {
  const trimmed = provenanceValue(label, value);
  // Any scheme-prefixed value is URL-shaped, with or without "//" (Node parses "https:host/?q" as
  // an https URL). Two or more scheme letters keep Windows drive paths ("C:\\dir") out of this branch.
  // URL parsers silently drop tab characters, which could hide a scheme from the check below.
  if (trimmed !== undefined && /[\t\u0000-\u001f\u007f]/.test(trimmed)) throw new CliError(`Invalid ${label}: control characters are not allowed. No files were changed.`);
  if (trimmed === undefined || !/^[a-z][a-z0-9+.-]+:/i.test(trimmed)) return { url: trimmed, stripped: false };
  let url: URL;
  try { url = new URL(trimmed); } catch { throw new CliError(`Invalid ${label}: not a valid URL. No files were changed.`); }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new CliError(`Invalid ${label}: only http(s) URLs are accepted as provenance. No files were changed.`);
  if (url.username || url.password) throw new CliError(`Invalid ${label}: remove credentials from the URL (user:password@ or token@). No files were changed.`);
  const tailStart = trimmed.search(/[?#]/);
  const tail = tailStart === -1 ? "" : trimmed.slice(tailStart);
  const found = credentialNamesInTail(tail);
  if (found.length) {
    throw new CliError(`Invalid ${label}: remove credential-bearing query or fragment parameters (${found.map((name) => escapeTerminalControls(name, { singleLine: true })).join(", ")}) from the URL. No files were changed.`);
  }
  const stripped = tail.length > 0;
  url.search = "";
  url.hash = "";
  if (url.href.length > 500) throw new CliError(`Invalid ${label}: provide a non-empty single-line value of at most 500 characters.`);
  return { url: url.href, stripped };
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
  // An agent's skill policy file (Codex: agents/openai.yaml) is generated from the explicit-only
  // choice, so an imported copy could silently re-enable implicit invocation.
  const reserved = Object.keys(imported.files).flatMap((file) => { const binding = reservedSkillPolicy(file); return binding ? [{ file, binding }] : []; });
  if (reserved.length) {
    const bindings = [...new Set(reserved.map((item) => item.binding))];
    throw new CliError(`Cannot import ${reserved.map((item) => `"${field(item.file)}"`).join(", ")}: ${bindings.map((binding) => `${binding.file} is reserved for the ${binding.agent} invocation policy`).join("; ")} Poimen generates from --allow-model-invocation. Remove it from the skill folder and try again. No files were changed.`);
  }
  const name = opts.name ?? await prompts.name(imported.name);
  if (!name.trim()) throw new CliError("Skill name is required.");
  const request = opts.request !== undefined ? opts.request : (deps.isInteractive() ? await prompts.notes() : "");
  const policy = opts.policy ?? (deps.isInteractive() && prompts.policy ? await prompts.policy() : "on-demand");
  if (policy === "on-demand" && (opts.phase?.length || opts.pathPrefix?.length || opts.topic?.length)) throw new CliError("Mapping conditions require --policy suggest.");
  if (policy !== "on-demand" && policy !== "suggest") throw new CliError("Require is unavailable: native invocation cannot be verified. Use on-demand or suggest.");
  if (policy === "suggest" && !deps.isInteractive() && (!opts.phase?.length || !(opts.pathPrefix?.length || opts.topic?.length))) {
    throw new CliError("--policy suggest requires --phase and at least one --path-prefix or --topic when no interactive terminal is attached.");
  }
  const phases = policy === "suggest" ? (opts.phase?.length ? opts.phase : await prompts.phases?.() ?? []) : [];
  const conditions = policy === "suggest" ? (opts.pathPrefix?.length || opts.topic?.length ? { pathPrefix: opts.pathPrefix ?? [], topic: opts.topic ?? [] } : await prompts.conditions?.() ?? { pathPrefix: [], topic: [] }) : { pathPrefix: [], topic: [] };

  const ns = scope === "project" ? resolveNamespace(root) : undefined;
  if (scope === "project" && !ns) {
    throw new CliError("Project-scoped skills require Poimen to be configured in this repository first.");
  }

  const id = deriveIdFromName(name);
  validateSkillId(id);
  const { url: upstreamUrl, stripped: urlStripped } = provenanceUrl("--source-url", opts.sourceUrl);
  const revision = provenanceValue("--source-revision", opts.sourceRevision);

  if (id !== name.trim()) deps.out(`Note: skill ID "${id}" was derived from the name "${field(name.trim())}".`);
  if (urlStripped) deps.out("Note: the query string and fragment were removed from --source-url; only the scheme, host, and path are recorded as provenance.");
  if (!opts.allowModelInvocation) deps.out("Note: imported skills are explicit-only (the agent will not auto-load them). Use --allow-model-invocation only for skills you trust.");
  const instructions = imported.body || `${name.trim()}\n`;
  const candidate: CanonicalSkill = {
    meta: {
      id,
      name: name.trim(),
      description: imported.description ?? `${name.trim()} (imported from ${path.basename(imported.importedFrom)})`,
      scope,
      status: "active",
      ...(request?.trim() ? { request: request.trim() } : {}),
      invocation: { explicit_only: !opts.allowModelInvocation },
      source: {
        // Tracked project metadata must not embed machine-specific absolute paths.
        imported_from: scope === "project" ? path.basename(imported.importedFrom) : imported.importedFrom,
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
  const effectiveNsForExisting = ns ?? resolveNamespace(root);
  if (existing) {
    if (skillsAreIdentical(existing, candidate)) {
      // Skills stored before an agent's policy file was generated (Codex: agents/openai.yaml) lack it; restore it.
      const adapters = effectiveNsForExisting ? configuredAdapterIds(root, effectiveNsForExisting) : [];
      const nativeRoot = nativeSkillRoot(scope, root, env);
      // A policy file belongs to the native skill folder, not merely to the canonical
      // Poimen skill. Re-check ownership of the complete native folder on retries: a
      // foreign same-ID SKILL.md must make the whole adapter all-or-nothing.
      const ownershipEntries = effectiveNsForExisting
        ? planSkillMaterialization(nativeRoot, effectiveNsForExisting, existing, adapters)
        : [];
      const ownershipConflicts = ownershipEntries.filter((entry) =>
        entry.action === "CONFLICT" && !isSkillPolicyPath(entry.path),
      );
      if (ownershipConflicts.length) {
        for (const entry of ownershipConflicts) {
          deps.out(`CONFLICT ${field(entry.path)}: ${field(entry.reason)}. The native skill folder and its invocation policy were left untouched.`);
        }
        throw new CliError(`Skill "${id}" (${scope}) already exists, but its native skill folder is not owned by Poimen; its invocation policy was not changed.`);
      }
      const policyEntries = effectiveNsForExisting
        ? planSkillPolicyReconciliation(nativeRoot, effectiveNsForExisting, existing, adapters)
        : [];
      const policyConflicts = policyEntries.filter((entry) => entry.action === "CONFLICT");
      const policyWrites = policyEntries.filter((entry) => entry.action === "CREATE" || entry.action === "UPDATE");
      const policyAgents = (entries: PlanEntry[]) => [...new Set(entries.map((entry) => getAdapter(entry.owner)?.skillPolicy?.agent ?? entry.owner))].join(", ");
      for (const entry of policyConflicts) deps.out(describePolicyConflict({ ...entry, path: field(entry.path) }));
      if (policyConflicts.length) throw new CliError(`Skill "${id}" (${scope}) already exists, but its ${policyAgents(policyConflicts)} invocation policy file conflicts and was not changed.`);
      if (policyWrites.length) {
        for (const entry of policyWrites) deps.out(`  ${entry.action} ${field(entry.path)} (${entry.owner}): ${field(entry.reason)}`);
        if (opts.dryRun) { deps.out("Dry run: no files were changed."); return 0; }
        if (!opts.yes && !await deps.confirm(`Restore the ${policyAgents(policyWrites)} invocation policy for "${id}" (${scope})?`)) { deps.out("Cancelled. No files were changed."); return 1; }
        applySkillMaterialization(nativeRoot, policyWrites);
        deps.out(`Skill "${id}" (${scope}) already exists with identical content; restored its ${policyAgents(policyWrites)} invocation policy.`);
        return 0;
      }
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
  const mapping = policy === "suggest" ? validateMapping({ skill_id: id, scope, policy, phases, path_prefixes: conditions.pathPrefix, topics: conditions.topic }) : undefined;
  if (mapping && !effectiveNs) throw new CliError("A project must be configured before a skill can be mapped.");
  const mappings = mapping ? readMappings(root) : [];
  if (mapping && mappings.some((item) => item.skill_id === id && item.scope === scope)) throw new CliError("A mapping for this skill already exists; use poimen skill map set.");
  const conflicts = plan.filter((entry) => entry.action === "CONFLICT");

  deps.out(`Skill: ${field(candidate.meta.name)} (${id}), scope: ${scope}`);
  deps.out(`Canonical storage: ${scope === "global" ? "global Poimen home" : `${field(effectiveNs?.projectDir)}/skills/${id}`}`);
  deps.out(`  CREATE skill.yaml`);
  // Instructions are shown for review (they become agent instructions); terminal control
  // sequences are escaped so imported text cannot hide or rewrite what the human sees.
  deps.out(`  CREATE instructions.md\n${escapeTerminalControls(candidate.instructions)}`);
  // Support files are listed, not printed: they may hold large or sensitive content (SEC-07).
  for (const [file, encoded] of Object.entries(candidate.files ?? {})) {
    deps.out(`  CREATE files/${field(file)} (${Buffer.from(encoded, "base64").length} bytes; content not shown)`);
  }
  deps.out(`Project use: ${mapping ? `suggest in ${field(mapping.phases.join(", "))} when ${field([...mapping.path_prefixes.map((p) => `path ${p}`), ...mapping.topics.map((t) => `topic ${t}`)].join(" or "))}` : "available on demand; no mapping"}`);
  if (mapping) deps.out(`  UPDATE ${field(effectiveNs?.projectDir)}/skill-mappings.yaml`);
  deps.out(`Source: ${field(imported.importedFrom)}${upstreamUrl ? `; upstream ${field(upstreamUrl)}` : ""}${revision ? `; revision ${field(revision)}` : ""}`);
  deps.out(`Native adapters: ${adapterIds.length ? adapterIds.join(", ") : "none configured"}`);
  for (const adapter of adapterIds) deps.out(`  Invocation (${adapter}): ${describeInvocationPolicy(adapter, candidate.meta.invocation.explicit_only)}`);
  if (scope === "global" && plan.length) deps.out(`Native surfaces: user-level (${field(nativeRoot)}); available to every project without repository copies.`);
  deps.out("Limitation: native skill availability is materialized; actual agent invocation is not verified.");
  for (const entry of plan) {
    if (entry.action === "CREATE" || entry.action === "UPDATE") deps.out(`  ${entry.action} ${field(entry.path)} (${entry.owner})`);
  }
  if (conflicts.length) {
    for (const entry of conflicts) deps.out(`  CONFLICT ${field(entry.path)} (${entry.owner}): ${field(entry.reason)}`);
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

/** Display skill provenance as a compact terminal link; links are inert metadata. */
function skillOrigin(skill: CanonicalSkill): { label: string; target: string } {
  const source = skill.meta.source;
  if (source?.upstream_url) {
    try {
      const url = new URL(source.upstream_url);
      if (url.protocol === "https:" || url.protocol === "http:") {
        const host = url.hostname.toLowerCase().replace(/^www\./, "");
        const label = host === "github.com" ? (url.pathname.split("/").filter(Boolean)[0] ?? "GitHub") : host;
        return { label, target: url.href };
      }
    } catch { /* Invalid upstream metadata; use the local source instead. */ }
  }
  if (source?.imported_from && !path.isAbsolute(source.imported_from)) {
    return { label: "Local folder", target: "" };
  }
  if (source?.imported_from) {
    const imported = path.resolve(source.imported_from);
    return { label: "Local folder", target: pathToFileURL(path.basename(imported).toLowerCase() === "skill.md" ? path.dirname(imported) : imported).href };
  }
  return { label: "Unknown", target: "" };
}

function skillLink(label: string, target: string, enabled: boolean): string {
  const display = `${label} ↗`;
  // OSC 8 links work in modern terminals, including Windows Terminal.
  // Redirected output keeps the column plain and aligned; the destination is appended after Status.
  if (!target) return label;
  return enabled ? `\x1b]8;;${target}\x1b\\${display}\x1b]8;;\x1b\\` : display;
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
  const mappings = ns ? readMappings(root) : [];
  const linked = Boolean(process.stdout.isTTY) && !env.NO_COLOR && env.TERM !== "dumb";
  const rows = [
    ...globalIds.map(id => ({ id, scope: "Global" as const, skill: readSkill("global", id, root, undefined, env)! })),
    ...projectIds.map(id => ({ id, scope: "Project" as const, skill: readSkill("project", id, root, ns, env)! })),
  ];
  const widths = {
    id: Math.max(2, ...rows.map(row => row.id.length)),
    name: Math.max(10, ...rows.map(row => field(row.skill.meta.name).length)),
    provider: Math.max(14, ...rows.map(row => field(skillOrigin(row.skill).label).length + 2)),
    scope: 7,
  };
  deps.out(`${"ID".padEnd(widths.id)}  ${"Skill Name".padEnd(widths.name)}  ${"Org / Provider".padEnd(widths.provider)}  ${"Scope".padEnd(widths.scope)}  Status`);
  deps.out("─".repeat(widths.id + widths.name + widths.provider + widths.scope + 16));
  for (const row of rows) {
    const origin = skillOrigin(row.skill);
    const label = field(origin.label);
    const provider = skillLink(label, origin.target, linked);
    const mapping = mappings.find(m => m.scope === row.scope.toLowerCase() && m.skill_id === row.id);
    const revision = row.skill.meta.source?.revision;
    const details = [
      ...(revision ? [`revision: ${field(revision)}`] : []),
      ...(!linked && origin.target ? [field(origin.target)] : []),
    ];
    deps.out(`${row.id.padEnd(widths.id)}  ${field(row.skill.meta.name).padEnd(widths.name)}  ${provider}${" ".repeat(Math.max(0, widths.provider - label.length - 2))}  ${row.scope.padEnd(widths.scope)}  ${row.skill.meta.status}${mapping?.policy === "suggest" ? " (suggest)" : ""}${details.length ? `  ${details.join("  ")}` : ""}`);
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
  validateSkillId(id);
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
  // Never touch this repository's native files when a same-ID project skill owns them.
  const roots = scope === "global" && path.resolve(nativeRoot) !== root && !inProject ? [nativeRoot, root] : [nativeRoot];
  // User-level cleanup checks every supported surface: removal only deletes Poimen-marked files,
  // and the adapters configured in the invoking project may differ from those that received the skill.
  const adaptersFor = (target: string): readonly string[] => scope === "global" && target === nativeRoot ? SUPPORTED_ADAPTERS : adapterIds;
  // Several adapters can share one native directory (e.g. .agents/skills); delete each path once.
  const uniqueByPath = <T extends { path: string }>(plan: readonly T[]): T[] => plan.filter((item, i) => plan.findIndex((other) => other.path === item.path) === i);
  const removalPlans = roots.map((target) => ({ target, adapters: adaptersFor(target), plan: uniqueByPath(planSkillRemovalMaterialization(target, id, adaptersFor(target), skill, scope)) }));
  const removalPlan = removalPlans.flatMap((entry) => entry.plan.map((item) => ({ ...item, path: roots.length > 1 ? path.join(entry.target, item.path) : item.path })));
  const currentMappings = ns ? readMappings(root) : [];
  const mapped = currentMappings.some((m) => m.skill_id === id && m.scope === scope);
  const toDelete = removalPlan.filter((entry) => entry.action === "DELETE");

  deps.out(`Skill: ${id}, scope: ${scope}`);
  const canonicalDir = scope === "global" ? path.join(skillsRootForScope("global", root, undefined, env), id) : `${ns?.projectDir}/skills/${id}`;
  deps.out(`Canonical: ${canonicalDir} (will be deleted)`);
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

  // Validate the whole removal before changing anything: the canonical entry (anchored
  // store, plain directory, matching metadata) and every native deletion path. A refusal
  // here leaves both the canonical store and every native agent directory untouched.
  planSkillFilesRemoval(scope, id, root, scope === "project" ? ns : undefined, env);
  for (const { target, plan } of removalPlans) {
    for (const entry of plan) if (entry.action === "DELETE") resolveManagedPath(target, entry.path);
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

export interface SkillMapOptions { scope: SkillScope; phase: string[]; pathPrefix: string[]; topic: string[]; dryRun: boolean; yes: boolean }

export async function runSkillMapSetCommand(cwd: string, id: string, opts: SkillMapOptions, deps: Pick<Deps, "out" | "confirm">, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const root = path.resolve(cwd);
  if (!isSkillScope(opts.scope)) throw new CliError("Mapping --scope must be global or project.");
  const ns = resolveNamespace(root);
  if (!ns) throw new CliError("Skill mapping requires a configured project.");
  if (!readSkill(opts.scope, id, root, opts.scope === "project" ? ns : undefined, env)) throw new CliError(`Skill ${id} (${opts.scope}) is not installed.`);
  const mapping = validateMapping({ skill_id: id, scope: opts.scope, policy: "suggest", phases: opts.phase, path_prefixes: opts.pathPrefix, topics: opts.topic });
  const previous = readMappings(root);
  deps.out(`Mapping ${id} (${opts.scope}): suggest in ${mapping.phases.join(", ")}; paths=${mapping.path_prefixes.join(",")}; topics=${mapping.topics.join(",")}`);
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
  for (const m of mappings) deps.out(`${m.skill_id} (${m.scope}): ${m.policy}; phases=${m.phases.join(",")}; paths=${m.path_prefixes.join(",")}; topics=${m.topics.join(",")}`);
  return 0;
}
