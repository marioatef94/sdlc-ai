import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CliError } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { ensureGlobalSkillsRoot, globalSkillsRoot } from "../framework/global-home.js";
import { CanonicalSkill, CanonicalSkillMeta, SkillScope } from "./types.js";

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

function skillDir(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): string {
  // Single chokepoint for every read/write/delete: an id is a path segment, never a path.
  validateSkillId(id);
  return path.join(skillsRootForScope(scope, projectRoot, ns, env), id);
}

function metaPath(dir: string): string { return path.join(dir, "skill.yaml"); }
function instructionsPath(dir: string): string { return path.join(dir, "instructions.md"); }

export function readSkill(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): CanonicalSkill | undefined {
  const dir = skillDir(scope, id, projectRoot, ns, env);
  if (!fs.existsSync(metaPath(dir))) return undefined;
  const meta = parseYaml(fs.readFileSync(metaPath(dir), "utf8")) as CanonicalSkillMeta;
  const instructions = fs.existsSync(instructionsPath(dir)) ? fs.readFileSync(instructionsPath(dir), "utf8") : "";
  const files: Record<string, string> = {};
  const support = path.join(dir, "files");
  if (fs.existsSync(support)) {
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
  const root = skillsRootForScope(scope, projectRoot, ns, env);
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
  const dir = skillDir(scope, skill.meta.id, projectRoot, ns, env);
  if (scope === "global") ensureGlobalSkillsRoot(env);
  fs.mkdirSync(dir, { recursive: true });
  atomicWrite(metaPath(dir), stringifyYaml(skill.meta));
  atomicWrite(instructionsPath(dir), skill.instructions.endsWith("\n") ? skill.instructions : `${skill.instructions}\n`);
  for (const [relative, encoded] of Object.entries(skill.files ?? {})) {
    if (relative.startsWith("/") || relative.split("/").some((part) => !part || part === "." || part === "..")) throw new CliError(`Unsafe skill file: ${relative}`);
    const target = path.join(dir, "files", relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    // Write beside and rename so a pre-existing symlink at the leaf is replaced, never followed.
    const temporary = `${target}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(temporary, Buffer.from(encoded, "base64"));
    fs.renameSync(temporary, target);
  }
}

/**
 * Every precondition for deleting a canonical skill, checked before anything is deleted
 * (including native copies). Throws on any doubt; returns the directory to delete.
 */
export function assertSkillRemovable(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): string | undefined {
  const dir = skillDir(scope, id, projectRoot, ns, env);
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new CliError(`Refusing to remove skill "${id}": ${dir} is not a plain directory.`);
  const storeRoot = skillsRootForScope(scope, projectRoot, ns, env);
  const rootReal = fs.realpathSync(storeRoot);
  if (scope === "project") {
    // A project store redirected outside the repository is never trusted as a deletion root.
    const projectReal = fs.realpathSync(projectRoot);
    if (rootReal !== projectReal && !rootReal.startsWith(projectReal + path.sep)) {
      throw new CliError(`Refusing to remove skill "${id}": the project skill store resolves outside the repository (${rootReal}).`);
    }
  }
  const dirReal = fs.realpathSync(dir);
  if (path.dirname(dirReal) !== rootReal) throw new CliError(`Refusing to remove skill "${id}": ${dir} resolves outside the ${scope} skill store.`);
  const metaFile = metaPath(dir);
  if (fs.existsSync(metaFile)) {
    const meta = parseYaml(fs.readFileSync(metaFile, "utf8")) as Partial<CanonicalSkillMeta> | null;
    if (meta?.id !== id) throw new CliError(`Refusing to remove skill "${id}": stored skill.yaml declares id "${String(meta?.id)}".`);
  }
  return dir;
}

export function removeSkillFiles(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): void {
  const dir = assertSkillRemovable(scope, id, projectRoot, ns, env);
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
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
