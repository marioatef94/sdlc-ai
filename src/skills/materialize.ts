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
import { getAdapter, isPortableSkillAdapter, registeredAdapterIds } from "../adapters/registry.js";
import { resolveUserHome } from "../framework/global-home.js";

/** The set of adapters this materializer knows how to target. */
const SUPPORTED_ADAPTERS = registeredAdapterIds();
export type SupportedSkillAdapter = string;

const PORTABLE_ADAPTERS = { has: (id: string) => isPortableSkillAdapter(id) };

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
    .filter((id): id is SupportedSkillAdapter => (SUPPORTED_ADAPTERS as readonly string[]).includes(id));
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
    .filter((id): id is SupportedSkillAdapter => (SUPPORTED_ADAPTERS as readonly string[]).includes(id))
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
  return PORTABLE_ADAPTERS.has(adapter) ? `.agents/skills/${id}/SKILL.md` : `.claude/skills/${id}/SKILL.md`;
}

/**
 * Codex reads skill invocation policy from `agents/openai.yaml` inside the skill folder
 * and ignores Claude's `disable-model-invocation` frontmatter; without the file Codex
 * permits implicit invocation (`allow_implicit_invocation` defaults to true). Custom
 * skills use the same file and format as Poimen's built-in Codex skills
 * (framework/adapters/codex/templates/skill-policy-openai.yaml).
 */
export const CODEX_POLICY_FILE = "agents/openai.yaml";

/** The Codex policy file is generated from the skill's invocation choice; imported files may not supply it. */
export function isReservedSkillFile(relative: string): boolean {
  return path.posix.normalize(relative.replaceAll("\\", "/")).replace(/^\.\//, "").toLowerCase() === CODEX_POLICY_FILE;
}

export function renderCodexPolicy(explicitOnly: boolean): string {
  return `policy:\n  allow_implicit_invocation: ${explicitOnly ? "false" : "true"}\n`;
}

const CODEX_POLICY_RENDERINGS = new Set([renderCodexPolicy(true), renderCodexPolicy(false)]);

/** Effective invocation policy each configured agent receives, for the add preview. */
export function describeInvocationPolicy(adapter: string, explicitOnly: boolean): string {
  switch (adapter) {
    case "claude-code":
      return explicitOnly ? "explicit-only (SKILL.md disable-model-invocation: true)" : "model invocation allowed";
    case "codex":
      return explicitOnly
        ? `explicit-only (${CODEX_POLICY_FILE} policy.allow_implicit_invocation: false)`
        : `implicit invocation allowed (${CODEX_POLICY_FILE} policy.allow_implicit_invocation: true)`;
    default:
      return explicitOnly
        ? "explicit-only requested (shared SKILL.md disable-model-invocation: true); this agent's enforcement is not verified"
        : "model invocation allowed";
  }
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
    .filter((id): id is SupportedSkillAdapter => (SUPPORTED_ADAPTERS as readonly string[]).includes(id))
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
      if (getAdapter(adapter)?.skillPolicyFile) {
        const policyPath = path.posix.join(path.posix.dirname(relPath), CODEX_POLICY_FILE);
        const policy = renderCodexPolicy(skill.meta.invocation.explicit_only);
        const unsafePolicy = hasSymlinkComponent(root, policyPath);
        const presentPolicy = unsafePolicy ? undefined : readTextIfExists(path.join(root, policyPath));
        entries.push(unsafePolicy
          ? { path: policyPath, owner: adapter, action: "CONFLICT", reason: "Codex policy path contains a symlink" }
          : presentPolicy === undefined
            ? { path: policyPath, owner: adapter, action: "CREATE", reason: `Codex invocation policy for ${skill.meta.id}`, desiredContent: policy }
            : presentPolicy === policy
              ? { path: policyPath, owner: adapter, action: "NO_CHANGE", reason: "Codex invocation policy already materialized" }
              : CODEX_POLICY_RENDERINGS.has(presentPolicy)
                ? { path: policyPath, owner: adapter, action: "UPDATE", reason: `update Poimen-managed Codex invocation policy for ${skill.meta.id}`, desiredContent: policy }
                : { path: policyPath, owner: adapter, action: "CONFLICT", reason: `existing ${policyPath} was not written by Poimen; refusing to overwrite` });
      }
      for (const [relative, encoded] of Object.entries(skill.files ?? {})) {
        if (isReservedSkillFile(relative)) {
          entries.push({ path: path.posix.join(path.posix.dirname(relPath), relative), owner: adapter, action: "CONFLICT", reason: `${CODEX_POLICY_FILE} is reserved for the generated Codex invocation policy` });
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
 * Codex policy was generated). Returns the CREATE/UPDATE/CONFLICT entries for
 * `agents/openai.yaml`; nothing else about the native surface is touched. A differing
 * user-authored file is a CONFLICT and is never overwritten.
 */
export function planCodexPolicyReconciliation(root: string, ns: NamespaceContext, skill: CanonicalSkill, adapterIds: readonly string[]): PlanEntry[] {
  if (!adapterIds.includes("codex")) return [];
  const policyPath = path.posix.join(path.posix.dirname(nativeSkillPath("codex", skill.meta.id)), CODEX_POLICY_FILE);
  return planSkillMaterialization(root, ns, skill, ["codex"]).filter((entry) => entry.path === policyPath);
}

export function describePolicyConflict(entry: PlanEntry): string {
  return `CONFLICT ${entry.path}: ${entry.reason}. Move your file aside or delete it (Poimen generates this file from the skill's invocation setting), then re-run; it was left untouched.`;
}

/**
 * Restore missing generated Codex policy files for stored project and global skills.
 * Best-effort like the other post-configuration reconciliation: conflicts are reported, never fatal.
 */
export function reconcileCodexPolicies(
  root: string,
  ns: NamespaceContext,
  report: (line: string) => void,
  env: NodeJS.ProcessEnv = process.env,
): void {
  let adapters: string[];
  try { adapters = configuredAdapterIds(root, ns); } catch { return; }
  if (!adapters.includes("codex")) return;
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
      const ownership = planSkillMaterialization(nativeRoot, ns, skill, ["codex"]);
      if (ownership.some((entry) => entry.action === "CONFLICT" && !entry.path.endsWith(CODEX_POLICY_FILE))) {
        report(`${scope} skill "${id}": the Codex skill folder is not managed by Poimen (ownership conflict); its invocation policy was left untouched.`);
        continue;
      }
      const plan = planCodexPolicyReconciliation(nativeRoot, ns, skill, adapters);
      const writable = plan.filter((entry) => entry.action === "CREATE" || entry.action === "UPDATE");
      if (writable.length) {
        applyPlanWithValidation({ root: nativeRoot } as TargetRepoContext, { entries: writable } as Plan, () => {});
        report(`Restored Codex invocation policy for ${scope} skill "${id}" (${writable.map((entry) => entry.path).join(", ")}).`);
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
    .filter((id): id is SupportedSkillAdapter => (SUPPORTED_ADAPTERS as readonly string[]).includes(id))
    .flatMap((adapter): PlanEntry[] => {
      const relPath = nativeSkillPath(adapter, skillId);
      if (hasSymlinkComponent(root, relPath)) return [{ path: relPath, owner: adapter, action: "PRESERVE", reason: "native skill path contains a symlink" }];
      const existing = readTextIfExists(path.join(root, relPath));
      if (existing === undefined) return [{ path: relPath, owner: adapter, action: "NO_CHANGE", reason: "nothing materialized" }];
      // Match the scope too: a global removal must not delete a same-ID project skill's files.
      if (existing.includes(`${MARKER_PREFIX} id=${skillId}${scope ? ` scope=${scope}` : ""}`)) {
        const entries: PlanEntry[] = [{ path: relPath, owner: adapter, action: "DELETE", reason: `remove Poimen-managed materialization for ${adapter}` }];
        if (getAdapter(adapter)?.skillPolicyFile) {
          const policyPath = path.posix.join(path.posix.dirname(relPath), CODEX_POLICY_FILE);
          const unsafe = hasSymlinkComponent(root, policyPath);
          const present = unsafe ? undefined : readTextIfExists(path.join(root, policyPath));
          entries.push({ path: policyPath, owner: adapter, action: unsafe ? "PRESERVE" : present === undefined ? "NO_CHANGE" : CODEX_POLICY_RENDERINGS.has(present) ? "DELETE" : "PRESERVE", reason: present !== undefined && CODEX_POLICY_RENDERINGS.has(present) && !unsafe ? "remove Poimen-generated Codex invocation policy" : "Codex policy file drifted or is a symlink; preserve" });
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

export { SUPPORTED_ADAPTERS };
