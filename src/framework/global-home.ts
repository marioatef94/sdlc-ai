import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/**
 * Poimen's per-user, cross-project home directory. Distinct from — and
 * intentionally never derived from — the installed package root resolved by
 * `loadFrameworkAssets()` (framework/asset-context.ts) or any target repo
 * root. Global skills (and any other future cross-project user state) live
 * here, never inside `<packageRoot>/framework/**` or `node_modules/**`.
 *
 * Resolution uses only `os.homedir()` / `path.join` (never manual
 * `USERPROFILE`/`HOME` env inspection) so behavior is identical and correct
 * across Windows, macOS, and Linux. `POIMEN_HOME` overrides the default,
 * primarily for tests and advanced machine setups.
 */
export function resolvePoimenHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.POIMEN_HOME?.trim();
  if (override) return path.resolve(override);
  return path.join(os.homedir(), ".poimen");
}

/**
 * The user's home directory, where coding agents read *user-level* native
 * skills (Claude Code `~/.claude/skills`, the portable `~/.agents/skills`).
 * Global custom skills are materialized here so every project on the machine
 * can use them without per-repository copies. `POIMEN_USER_HOME` overrides it,
 * primarily so tests never write into the real home directory.
 */
export function resolveUserHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.POIMEN_USER_HOME?.trim();
  if (override) return path.resolve(override);
  return os.homedir();
}

/** Absolute root of the global (cross-project) skills store. */
export function globalSkillsRoot(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolvePoimenHome(env), "skills");
}

/** Ensure the global skills root exists; returns its absolute path. */
export function ensureGlobalSkillsRoot(env: NodeJS.ProcessEnv = process.env): string {
  const dir = globalSkillsRoot(env);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
