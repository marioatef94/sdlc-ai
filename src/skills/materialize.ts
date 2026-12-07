import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { CliError, Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { projectPath } from "../framework/paths.js";
import { assertNoSymlinkEscape, readTextIfExists } from "../utils/filesystem.js";
import { applyPlanWithValidation } from "../materialization/executor.js";
import { CanonicalSkill, SkillScope } from "./types.js";
import { listSkillIds, readSkill } from "./store.js";
import { getAdapter, isPortableSkillAdapter, isRegisteredAdapterId, registeredAdapterIds, skillPolicyBindings, type RegisteredAdapterId, type SkillPolicyBinding } from "../adapters/registry.js";
import { resolveUserHome } from "../framework/global-home.js";

/** The adapters this materializer knows how to target: every registered adapter. */
export type SupportedSkillAdapter = RegisteredAdapterId;

const MARKER_PREFIX = "<!-- poimen:skill";

/** Enabled coding agents recorded in the tracked project configuration, if any. */
export function configuredAdapterIds(root: string, ns: NamespaceContext): string[] {
  const rel = projectPath(ns, "project.yaml");
  const text = readTextIfExists(path.join(root, rel));
  if (!text) return [];
  let doc: any;
  try {
    doc = parseYaml(text);
  } catch {
    // Silently materializing to zero agents would report success while installing nothing.
    throw new CliError(`${rel} is not valid YAML, so the configured coding agents cannot be determined. Fix or restore it, then run poimen config validate.`);
  }
  return Object.entries<any>(doc?.ai_agents ?? {})
    .filter(([, policy]) => policy?.enabled)
    .map(([id]) => id)
    .filter(isRegisteredAdapterId);
}

/**
 * Root under which a skill's native surfaces are written. Project skills are
 * materialized into the owning repository. Global skills are materialized into
 * the user's home (`~/.claude/skills`, `~/.agents/skills`), the documented
 * user-level skill locations, so any project on the machine can use them
 * without a per-repository copy.
 */
export function nativeSkillRoot(scope: SkillScope, projectRoot: string, env: NodeJS.ProcessEnv = process.env): string {
  return scope === "global" ? resolveUserHome(env) : projectRoot;
}

/** Remove native skill directories left empty after a removal; never removes a non-empty directory. */
export function pruneEmptyNativeSkillDirs(root: string, skillId: string, adapterIds: readonly string[]): void {
  const dirs = new Set(adapterIds
    .filter(isRegisteredAdapterId)
    .map((adapter) => path.join(root, path.posix.dirname(nativeSkillPath(adapter, skillId)))));
  const prune = (dir: string): boolean => {
    if (!fs.existsSync(dir) || fs.lstatSync(dir).isSymbolicLink() || !fs.statSync(dir).isDirectory()) return false;
    for (const entry of fs.readdirSync(dir)) prune(path.join(dir, entry));
    if (fs.readdirSync(dir).length) return false;
    fs.rmdirSync(dir);
    return true;
  };
  for (const dir of dirs) prune(dir);
}

function nativeSkillPath(adapter: SupportedSkillAdapter, id: string): string {
  const directory = isPortableSkillAdapter(adapter) ? ".agents/skills" : getAdapter(adapter)?.nativeSkillDirectory;
  if (!directory) throw new CliError(`Adapter "${adapter}" declares no native skill directory in the adapter registry.`);
  return `${directory}/${id}/SKILL.md`;
}

/** Skill policy files are generated from the skill's invocation choice; imported files may not supply them. */
export function reservedSkillPolicy(relative: string): SkillPolicyBinding | undefined {
  const normalized = path.posix.normalize(relative.replaceAll("\\", "/")).replace(/^\.\//, "").toLowerCase();
  return skillPolicyBindings().find((binding) => binding.file === normalized);
}
export function isReservedSkillFile(relative: string): boolean {
  return reservedSkillPolicy(relative) !== undefined;
}

/** True when `relative` (a path inside a native skill folder or below it) is some adapter's generated policy file. */
export function isSkillPolicyPath(relative: string): boolean {
  return skillPolicyBindings().some((binding) => relative.endsWith(binding.file));
}

const policyLabel = (binding: SkillPolicyBinding) => `${binding.agent} invocation policy`;
const isGeneratedPolicy = (binding: SkillPolicyBinding, text: string) => text === binding.render(true) || text === binding.render(false);

/** Effective invocation policy each configured agent receives, for the add preview. */
export function describeInvocationPolicy(adapter: string, explicitOnly: boolean): string {
  const described = getAdapter(adapter)?.describeSkillInvocation?.(explicitOnly);
  if (described !== undefined) return described;
  return explicitOnly
    ? "explicit-only requested (shared SKILL.md disable-model-invocation: true); this agent's enforcement is not verified"
    : "model invocation allowed";
}

/**
 * True when `relative` cannot be written safely under `root`: a component is a
 * dangling symlink or a symlink resolving outside the real root. Symlinks that
 * resolve inside the root (e.g. `.claude -> native/claude`) are allowed.
 */
function hasSymlinkComponent(root: string, relative: string): boolean {
  try {
    const rootReal = fs.realpathSync(root);
    assertNoSymlinkEscape(rootReal, path.resolve(rootReal, relative), relative);
    return false;
  } catch (error) {
    if (error instanceof CliError) return true;
    throw error;
  }
}

function renderNativeSkillMd(skill: CanonicalSkill): string {
  const { meta } = skill;
  const lines = [
    "---",
    `name: ${meta.id}`,
    `description: ${JSON.stringify(meta.description)}`,
    ...(meta.invocation.explicit_only ? ["disable-model-invocation: true"] : []),
    "---",
    `${MARKER_PREFIX} id=${meta.id} scope=${meta.scope} -->`,
    "",
    `# ${meta.name}`,
    "",
    skill.instructions.trim(),
    "",
  ];
  return lines.join("\n");
}

/**
 * Build the native-materialization plan for one canonical skill, targeting
 * every currently configured (enabled) coding agent in `root`. Reuses the
 * existing PlanEntry/applyPlanWithValidation infrastructure rather than a
 * bespoke writer. A pre-existing native skill file that lacks the Poimen
 * skill marker is a foreign file and is reported as a CONFLICT rather than
 * silently overwritten.
 */
export function planSkillMaterialization(root: string, ns: NamespaceContext, skill: CanonicalSkill, adapterIds: readonly string[]): PlanEntry[] {
  const rendered = renderNativeSkillMd(skill);
  return adapterIds
    .filter(isRegisteredAdapterId)
    .flatMap((adapter): PlanEntry[] => {
      const relPath = nativeSkillPath(adapter, skill.meta.id);
      const unsafe = hasSymlinkComponent(root, relPath);
      const existing = unsafe ? undefined : readTextIfExists(path.join(root, relPath));
      const main: PlanEntry = unsafe
        ? { path: relPath, owner: adapter, action: "CONFLICT", reason: "native skill path contains a symlink" }
        : existing === undefined
        ? { path: relPath, owner: adapter, action: "CREATE", reason: `materialize skill ${skill.meta.id} to ${adapter}`, desiredContent: rendered }
        : existing === rendered
          ? { path: relPath, owner: adapter, action: "NO_CHANGE", reason: "already materialized" }
          : existing.startsWith("---") && existing.includes(`${MARKER_PREFIX} id=${skill.meta.id}`)
            ? { path: relPath, owner: adapter, action: "UPDATE", reason: `update Poimen-managed materialization for ${adapter}`, desiredContent: rendered }
            : { path: relPath, owner: adapter, action: "CONFLICT", reason: `existing ${relPath} was not written by Poimen (or drifted); refusing to overwrite` };
      const entries = [main];
      const binding = getAdapter(adapter)?.skillPolicy;
      if (binding) {
        const policyPath = path.posix.join(path.posix.dirname(relPath), binding.file);
        const policy = binding.render(skill.meta.invocation.explicit_only);
        const unsafePolicy = hasSymlinkComponent(root, policyPath);
        const presentPolicy = unsafePolicy ? undefined : readTextIfExists(path.join(root, policyPath));
        entries.push(unsafePolicy
          ? { path: policyPath, owner: adapter, action: "CONFLICT", reason: `${binding.agent} policy path contains a symlink` }
          : presentPolicy === undefined
            ? { path: policyPath, owner: adapter, action: "CREATE", reason: `${policyLabel(binding)} for ${skill.meta.id}`, desiredContent: policy }
            : presentPolicy === policy
              ? { path: policyPath, owner: adapter, action: "NO_CHANGE", reason: `${policyLabel(binding)} already materialized` }
              : isGeneratedPolicy(binding, presentPolicy)
                ? { path: policyPath, owner: adapter, action: "UPDATE", reason: `update Poimen-managed ${policyLabel(binding)} for ${skill.meta.id}`, desiredContent: policy }
                : { path: policyPath, owner: adapter, action: "CONFLICT", reason: `existing ${policyPath} was not written by Poimen; refusing to overwrite` });
      }
      for (const [relative, encoded] of Object.entries(skill.files ?? {})) {
        const reserved = reservedSkillPolicy(relative);
        if (reserved) {
          entries.push({ path: path.posix.join(path.posix.dirname(relPath), relative), owner: adapter, action: "CONFLICT", reason: `${reserved.file} is reserved for the generated ${policyLabel(reserved)}` });
          continue;
        }
        const data = Buffer.from(encoded, "base64");
        const content = data.toString("utf8");
        if (!Buffer.from(content, "utf8").equals(data) || content.includes("\0")) throw new CliError(`Supporting file ${relative} is not UTF-8 text; adapter materialization cannot preserve it.`);
        const supportPath = path.posix.join(path.posix.dirname(relPath), relative);
        const unsafeSupport = hasSymlinkComponent(root, supportPath);
        const present = unsafeSupport ? undefined : readTextIfExists(path.join(root, supportPath));
        const action = unsafeSupport ? "CONFLICT" : present === undefined ? "CREATE" : present === content ? "NO_CHANGE" : "CONFLICT";
        entries.push({ path: supportPath, owner: adapter, action, reason: `supporting file for ${skill.meta.id}; existing differing files or symlinks are protected`, ...(action === "CREATE" ? { desiredContent: content } : {}) });
      }
      return entries;
    });
}

/**
 * Apply a skill's materialization plan atomically: any CONFLICT means the
 * whole operation fails with no writes at all, distinguishing specified
 * (the plan), materialized (files actually written), and runtime-verified
 * (never claimed here — writing a file is not runtime verification).
 */
/**
 * Policy-file-only reconciliation for an already-stored skill (skills created before the
 * policy file was generated). Returns the CREATE/UPDATE/CONFLICT entries for each configured
 * adapter's skill policy file (Codex: `agents/openai.yaml`); nothing else about the native
 * surface is touched. A differing user-authored file is a CONFLICT and is never overwritten.
 */
export function planSkillPolicyReconciliation(root: string, ns: NamespaceContext, skill: CanonicalSkill, adapterIds: readonly string[]): PlanEntry[] {
  return policyAdapters(adapterIds).flatMap(({ id, binding }) => {
    const policyPath = path.posix.join(path.posix.dirname(nativeSkillPath(id, skill.meta.id)), binding.file);
    return planSkillMaterialization(root, ns, skill, [id]).filter((entry) => entry.path === policyPath);
  });
}

/** Configured, registered adapters that generate a skill policy file, in the given order. */
function policyAdapters(adapterIds: readonly string[]): Array<{ id: RegisteredAdapterId; binding: SkillPolicyBinding }> {
  return adapterIds.filter(isRegisteredAdapterId).flatMap((id) => {
    const binding = getAdapter(id)?.skillPolicy;
    return binding ? [{ id, binding }] : [];
  });
}

export function describePolicyConflict(entry: PlanEntry): string {
  return `CONFLICT ${entry.path}: ${entry.reason}. Move your file aside or delete it (Poimen generates this file from the skill's invocation setting), then re-run; it was left untouched.`;
}

/**
 * Restore missing generated skill policy files (Codex: `agents/openai.yaml`) for stored project and global skills.
 * Best-effort like the other post-configuration reconciliation: conflicts are reported, never fatal.
 */
export function reconcileSkillPolicies(
  root: string,
  ns: NamespaceContext,
  report: (line: string) => void,
  env: NodeJS.ProcessEnv = process.env,
): void {
  let adapters: string[];
  try { adapters = configuredAdapterIds(root, ns); } catch { return; }
  for (const { id: adapter, binding } of policyAdapters(adapters)) reconcileAdapterSkillPolicies(root, ns, adapter, binding, report, env);
}

function reconcileAdapterSkillPolicies(root: string, ns: NamespaceContext, adapter: RegisteredAdapterId, binding: SkillPolicyBinding, report: (line: string) => void, env: NodeJS.ProcessEnv): void {
  for (const scope of ["project", "global"] as const) {
    let ids: string[];
    try { ids = listSkillIds(scope, root, scope === "project" ? ns : undefined, env); } catch { continue; }
    for (const id of ids) {
      let skill: CanonicalSkill | undefined;
      try { skill = readSkill(scope, id, root, scope === "project" ? ns : undefined, env); } catch { continue; }
      if (!skill) continue;
      const nativeRoot = nativeSkillRoot(scope, root, env);
      // Never touch the policy of a native skill folder Poimen does not own: if the skill's own
      // files conflict (a foreign skill with the same ID), its policy file is left alone too.
      const ownership = planSkillMaterialization(nativeRoot, ns, skill, [adapter]);
      if (ownership.some((entry) => entry.action === "CONFLICT" && !entry.path.endsWith(binding.file))) {
        report(`${scope} skill "${id}": the ${binding.agent} skill folder is not managed by Poimen (ownership conflict); its invocation policy was left untouched.`);
        continue;
      }
      const plan = planSkillPolicyReconciliation(nativeRoot, ns, skill, [adapter]);
      const writable = plan.filter((entry) => entry.action === "CREATE" || entry.action === "UPDATE");
      if (writable.length) {
        applyPlanWithValidation({ root: nativeRoot } as TargetRepoContext, { entries: writable } as Plan, () => {});
        report(`Restored ${policyLabel(binding)} for ${scope} skill "${id}" (${writable.map((entry) => entry.path).join(", ")}).`);
      }
      for (const entry of plan.filter((item) => item.action === "CONFLICT")) report(`${scope} skill "${id}": ${describePolicyConflict(entry)}`);
    }
  }
}

export function applySkillMaterialization(root: string, plan: PlanEntry[]): { written: number; conflicts: PlanEntry[] } {
  const conflicts = plan.filter((entry) => entry.action === "CONFLICT" || entry.action === "NOT_IMPLEMENTED");
  if (conflicts.length) return { written: 0, conflicts };
  const target: TargetRepoContext = { root };
  const written = applyPlanWithValidation(target, { entries: plan } as Plan, () => {});
  return { written, conflicts: [] };
}

export function planSkillRemovalMaterialization(root: string, skillId: string, adapterIds: readonly string[], skill?: CanonicalSkill, scope?: SkillScope): PlanEntry[] {
  return adapterIds
    .filter(isRegisteredAdapterId)
    .flatMap((adapter): PlanEntry[] => {
      const relPath = nativeSkillPath(adapter, skillId);
      if (hasSymlinkComponent(root, relPath)) return [{ path: relPath, owner: adapter, action: "PRESERVE", reason: "native skill path contains a symlink" }];
      const existing = readTextIfExists(path.join(root, relPath));
      if (existing === undefined) return [{ path: relPath, owner: adapter, action: "NO_CHANGE", reason: "nothing materialized" }];
      // Match the scope too: a global removal must not delete a same-ID project skill's files.
      if (existing.includes(`${MARKER_PREFIX} id=${skillId}${scope ? ` scope=${scope}` : ""}`)) {
        const entries: PlanEntry[] = [{ path: relPath, owner: adapter, action: "DELETE", reason: `remove Poimen-managed materialization for ${adapter}` }];
        const binding = getAdapter(adapter)?.skillPolicy;
        if (binding) {
          const policyPath = path.posix.join(path.posix.dirname(relPath), binding.file);
          const unsafe = hasSymlinkComponent(root, policyPath);
          const present = unsafe ? undefined : readTextIfExists(path.join(root, policyPath));
          const generated = present !== undefined && isGeneratedPolicy(binding, present);
          entries.push({ path: policyPath, owner: adapter, action: unsafe ? "PRESERVE" : present === undefined ? "NO_CHANGE" : generated ? "DELETE" : "PRESERVE", reason: generated && !unsafe ? `remove Poimen-generated ${policyLabel(binding)}` : `${binding.agent} policy file drifted or is a symlink; preserve` });
        }
        for (const [relative, encoded] of Object.entries(skill?.files ?? {})) {
          const supportPath = path.posix.join(path.posix.dirname(relPath), relative);
          const unsafe = hasSymlinkComponent(root, supportPath);
          const present = unsafe ? undefined : readTextIfExists(path.join(root, supportPath));
          const expected = Buffer.from(encoded, "base64").toString("utf8");
          entries.push({ path: supportPath, owner: adapter, action: unsafe ? "PRESERVE" : present === undefined ? "NO_CHANGE" : present === expected ? "DELETE" : "PRESERVE", reason: present === expected && !unsafe ? "remove unchanged supporting file" : "supporting file drifted or is a symlink; preserve" });
        }
        return entries;
      }
      return [{ path: relPath, owner: adapter, action: "PRESERVE", reason: "file is not Poimen-managed; never deleted automatically" }];
    });
}

/**
 * Reconciliation hook: when a coding agent becomes newly configured (e.g.
 * during `setup`/`agent add`), materialize every existing global skill to
 * that agent's user-level native surface too, without requiring the skill
 * to be re-added. `root` identifies the configuring project only; global
 * skills are never written into it. Called from the smallest safe point after a configuration
 * write succeeds (config-command.ts, right after applyPreparedConfiguration).
 *
 * Best-effort and non-fatal by design: this runs as a side effect of agent
 * configuration, not of `poimen skill add`, so a materialization conflict
 * here is reported but must never fail agent configuration itself (which
 * has already been applied and validated). `poimen skill add` remains the
 * only path with atomic all-or-nothing materialization semantics.
 */
export function reconcileGlobalSkillsForAdapters(
  root: string,
  ns: NamespaceContext,
  newlyConfiguredAdapterIds: readonly string[],
  report: (line: string) => void,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const ids = listSkillIds("global", root, undefined, env);
  if (!ids.length) return;
  for (const id of ids) {
    const skill = readSkill("global", id, root, undefined, env);
    if (!skill) continue;
    const nativeRoot = nativeSkillRoot("global", root, env);
    const plan = planSkillMaterialization(nativeRoot, ns, skill, newlyConfiguredAdapterIds);
    const conflicts = plan.filter((entry) => entry.action === "CONFLICT");
    // All-or-nothing per adapter: an adapter with any conflicting file (for example a foreign
    // skill with the same ID) gets no partial writes, so its policy can never be changed alone.
    const blockedOwners = new Set(conflicts.map((entry) => entry.owner));
    const writable = plan.filter((entry) => (entry.action === "CREATE" || entry.action === "UPDATE") && !blockedOwners.has(entry.owner));
    if (writable.length) {
      applyPlanWithValidation({ root: nativeRoot } as TargetRepoContext, { entries: writable } as Plan, () => {});
      report(`Materialized global skill "${id}" to newly configured agent(s): ${writable.map((entry) => entry.owner).join(", ")}.`);
    }
    for (const entry of conflicts) {
      report(`Could not materialize global skill "${id}" to ${entry.owner}: ${entry.reason}.`);
    }
  }
}

/** Every adapter this materializer can target (global skill removal considers all of them). */
export const SUPPORTED_ADAPTERS: readonly SupportedSkillAdapter[] = registeredAdapterIds();
