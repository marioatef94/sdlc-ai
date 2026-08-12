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
  return path.join(skillsRootForScope(scope, projectRoot, ns, env), id);
}

function metaPath(dir: string): string { return path.join(dir, "skill.yaml"); }
function instructionsPath(dir: string): string { return path.join(dir, "instructions.md"); }

export function readSkill(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): CanonicalSkill | undefined {
  const dir = skillDir(scope, id, projectRoot, ns, env);
  if (!fs.existsSync(metaPath(dir))) return undefined;
  const meta = parseYaml(fs.readFileSync(metaPath(dir), "utf8")) as CanonicalSkillMeta;
  const instructions = fs.existsSync(instructionsPath(dir)) ? fs.readFileSync(instructionsPath(dir), "utf8") : "";
  return { meta, instructions };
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
}

export function removeSkillFiles(scope: SkillScope, id: string, projectRoot: string, ns: NamespaceContext | undefined, env?: NodeJS.ProcessEnv): void {
  const dir = skillDir(scope, id, projectRoot, ns, env);
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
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
    && a.meta.invocation.explicit_only === b.meta.invocation.explicit_only;
}
