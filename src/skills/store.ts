import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CliError } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { globalSkillsRoot, resolvePoimenHome } from "../framework/global-home.js";
import { assertNoSymlinkEscape } from "../utils/filesystem.js";
import { CanonicalSkill, CanonicalSkillMeta, SkillScope } from "./types.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

/** Lower-case kebab-case, 2-64 characters, starting with a letter. */
const SKILL_ID_SHAPE = /^[a-z][a-z0-9-]{1,63}$/;

export function validateSkillId(id: string): void {
  if (!SKILL_ID_SHAPE.test(id)) {
    throw new CliError(
      `Invalid skill id "${id}": must be lower-case kebab-case, 2-64 characters, starting with a letter.`,
    );
  }
}

/** Absolute root of the canonical store for one scope. Never overlaps between scopes. */
export function skillsRootForScope(scope: SkillScope, projectRoot: string, ns: NamespaceContext | undefined, env: NodeJS.ProcessEnv = process.env): string {
  if (scope === "global") return globalSkillsRoot(env);
  if (!ns) throw new CliError("Project-scoped skills require a configured Poimen namespace.");
  return path.join(projectRoot, ns.projectDir, "skills");
}

/**
 * A canonical store location anchored to its owner: project stores to the real
 * repository root, global stores to the real configured Poimen home. Every existing
 * component between the anchor and the store root is checked so a store (or an
 * ancestor inside the repo/home) redirected through a symlink to somewhere else is
 * refused rather than treated as the store itself (R04).
 */
interface StoreLocation { anchorReal: string; root: string; scope: SkillScope }

function storeLocation(
  scope: SkillScope,
  projectRoot: string,
  ns: NamespaceContext | undefined,
  env: NodeJS.ProcessEnv | undefined,
  create = false,
): StoreLocation | undefined {
  let anchor: string;
  let relative: string;
  if (scope === "global") {
    anchor = resolvePoimenHome(env ?? process.env);
    relative = path.relative(anchor, globalSkillsRoot(env ?? process.env));
  } else {
    if (!ns) throw new CliError("Project-scoped skills require a configured Poimen namespace.");
    anchor = path.resolve(projectRoot);
    relative = path.join(ns.projectDir, "skills");
  }
  if (!fs.existsSync(anchor)) {
    if (!create) return undefined;
    fs.mkdirSync(anchor, { recursive: true });
  }
  const anchorReal = fs.realpathSync(anchor);
  const root = path.resolve(anchorReal, relative);
  assertStoreContained(anchorReal, root, scope);
  return { anchorReal, root, scope };
}

function assertStoreContained(anchorReal: string, abs: string, scope: SkillScope): void {
  try {
    assertNoSymlinkEscape(anchorReal, abs, abs);
  } catch {
    const owner = scope === "global" ? "the configured Poimen home" : "the repository";
    throw new CliError(`Refusing to use the ${scope} skill store: ${abs} resolves outside ${owner} through a symlink. No files were changed.`);
  }
}

/** Resolve and validate one skill's directory; refuses a store or entry redirected outside its owner. */
function skillLocation(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv, create = false): { loc: StoreLocation; dir: string } | undefined {
  // Single chokepoint for every read/write/delete: an id is a path segment, never a path.
  validateSkillId(id);
  const loc = storeLocation(scope, projectRoot, ns, env, create);
  if (!loc) return undefined;
  // The store root is contained; callers then require the entry itself to be a plain
  // directory (assertPlainEntry), so a single-segment child cannot redirect elsewhere.
  return { loc, dir: path.join(loc.root, id) };
}

/** A stored entry, and every file read from it, must be plain (never a link that is followed). */
function assertPlainEntry(dir: string, id: string, action: string): boolean {
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) return false;
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new CliError(`Refusing to ${action} skill "${id}": ${dir} is not a plain directory.`);
  return true;
}

function plainFileIfExists(file: string, id: string): boolean {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isFile()) throw new CliError(`Refusing to read skill "${id}": ${file} is not a regular file.`);
  return true;
}

function metaPath(dir: string): string { return path.join(dir, "skill.yaml"); }
function instructionsPath(dir: string): string { return path.join(dir, "instructions.md"); }

export function readSkill(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): CanonicalSkill | undefined {
  const located = skillLocation(scope, id, projectRoot, ns, env);
  if (!located) return undefined;
  const { dir } = located;
  if (!assertPlainEntry(dir, id, "read")) return undefined;
  if (!plainFileIfExists(metaPath(dir), id)) return undefined;
  const meta = readBoundedYaml(metaPath(dir)) as CanonicalSkillMeta;
  const instructions = plainFileIfExists(instructionsPath(dir), id) ? fs.readFileSync(instructionsPath(dir), "utf8") : "";
  const files: Record<string, string> = {};
  const support = path.join(dir, "files");
  const supportStat = fs.lstatSync(support, { throwIfNoEntry: false });
  if (supportStat && !supportStat.isDirectory()) throw new CliError(`Unsafe stored skill files directory: ${support}`);
  if (supportStat) {
    const walk = (current: string): void => {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const absolute = path.join(current, entry.name);
        if (entry.isSymbolicLink()) throw new CliError(`Unsafe stored skill symlink: ${absolute}`);
        if (entry.isDirectory()) walk(absolute);
        else files[path.relative(support, absolute).replaceAll("\\", "/")] = fs.readFileSync(absolute).toString("base64");
      }
    };
    walk(support);
  }
  return { meta, instructions, files };
}

export function listSkillIds(scope: SkillScope, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): string[] {
  const loc = storeLocation(scope, projectRoot, ns, env);
  if (!loc) return [];
  const root = loc.root;
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(metaPath(path.join(root, entry.name))))
    .map((entry) => entry.name)
    .sort();
}

/**
 * Atomically write the two canonical files for a skill (write-temp then
 * rename each). This deliberately does not reuse the repo-relative
 * applyStaged()/resolveManagedPath() machinery: global-scope storage lives
 * entirely outside any repo root (in POIMEN_HOME), so a root-containment
 * check would be actively wrong for it. Project scope is written under the
 * same absolute-path routine for consistency between the two scopes.
 */
export function writeSkill(scope: SkillScope, skill: CanonicalSkill, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): void {
  validateSkillId(skill.meta.id);
  const { loc, dir } = skillLocation(scope, skill.meta.id, projectRoot, ns, env, true)!;
  assertPlainEntry(dir, skill.meta.id, "write");
  fs.mkdirSync(dir, { recursive: true });
  // Re-check after creating directories: nothing may have been created through a link.
  assertStoreContained(loc.anchorReal, dir, scope);
  assertPlainEntry(dir, skill.meta.id, "write");
  atomicWrite(metaPath(dir), stringifyYaml(skill.meta));
  atomicWrite(instructionsPath(dir), skill.instructions.endsWith("\n") ? skill.instructions : `${skill.instructions}\n`);
  for (const [relative, encoded] of Object.entries(skill.files ?? {})) {
    if (relative.startsWith("/") || relative.split("/").some((part) => !part || part === "." || part === "..")) throw new CliError(`Unsafe skill file: ${relative}`);
    const target = path.join(dir, "files", relative);
    assertStoreContained(loc.anchorReal, path.dirname(target), scope);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    assertStoreContained(loc.anchorReal, path.dirname(target), scope);
    // Write beside and rename so a pre-existing symlink at the leaf is replaced, never followed.
    const temporary = `${target}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(temporary, Buffer.from(encoded, "base64"));
    fs.renameSync(temporary, target);
  }
}

/**
 * Validate a canonical removal completely (anchored store, plain entry directly in
 * the store, matching metadata) without changing anything. Callers run this before
 * touching either the canonical store or any native agent directory, then pass the
 * returned plan to removeSkillFiles().
 */
export interface CanonicalRemovalPlan { scope: SkillScope; id: string; dir: string | undefined }

export function planSkillFilesRemoval(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): CanonicalRemovalPlan {
  const located = skillLocation(scope, id, projectRoot, ns, env);
  if (!located || !assertPlainEntry(located.dir, id, "remove")) return { scope, id, dir: undefined };
  const { loc, dir } = located;
  const rootReal = fs.realpathSync(loc.root);
  const dirReal = fs.realpathSync(dir);
  if (path.dirname(dirReal) !== rootReal || !(rootReal === loc.anchorReal || rootReal.startsWith(loc.anchorReal + path.sep))) {
    throw new CliError(`Refusing to remove skill "${id}": ${dir} resolves outside the ${scope} skill store.`);
  }
  const metaFile = metaPath(dir);
  if (plainFileIfExists(metaFile, id)) {
    const meta = readBoundedYaml(metaFile) as Partial<CanonicalSkillMeta> | null;
    if (meta?.id !== id) throw new CliError(`Refusing to remove skill "${id}": stored skill.yaml declares id "${String(meta?.id)}".`);
  }
  return { scope, id, dir };
}

export function removeSkillFiles(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): void {
  // Re-validate immediately before deleting so nothing swapped in after planning is followed.
  const plan = planSkillFilesRemoval(scope, id, projectRoot, ns, env);
  if (plan.dir) fs.rmSync(plan.dir, { recursive: true, force: true });
}

function atomicWrite(file: string, content: string): void {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, file);
}

/** True if two canonical skills are content-identical (id/scope aside — caller ensures those match). */
export function skillsAreIdentical(a: CanonicalSkill, b: CanonicalSkill): boolean {
  // Trailing-newline-insensitive: writeSkill() normalizes a trailing newline on write, so a
  // freshly-imported candidate (not yet through that normalization) must compare equal to an
  // already-stored, previously-normalized skill with otherwise identical content.
  return a.instructions.replace(/\n+$/, "") === b.instructions.replace(/\n+$/, "")
    && a.meta.name === b.meta.name
    && a.meta.description === b.meta.description
    && a.meta.status === b.meta.status
    && (a.meta.request ?? "") === (b.meta.request ?? "")
    && a.meta.invocation.explicit_only === b.meta.invocation.explicit_only
    && (a.meta.source?.upstream_url ?? "") === (b.meta.source?.upstream_url ?? "")
    && (a.meta.source?.revision ?? "") === (b.meta.source?.revision ?? "")
    && JSON.stringify(a.files ?? {}) === JSON.stringify(b.files ?? {});
}
