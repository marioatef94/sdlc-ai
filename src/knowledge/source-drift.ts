import { spawnSync } from "node:child_process";

/** Paths written by Poimen and the coding agents; changes there never make knowledge stale. */
const MANAGED_PREFIXES = [".poimen", ".poimen-project", ".poimen-local", ".claude", ".agents", ".codex", ".gemini"];
const MANAGED_FILES = new Set(["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".gitignore"]);

function git(root: string, args: readonly string[]): string | undefined {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", shell: false, timeout: 10_000, maxBuffer: 16 * 1024 * 1024 });
  return result.status === 0 ? result.stdout : undefined;
}

/** HEAD commit of the repository whose source the knowledge describes, or null when unavailable. */
export function currentSourceHead(repoRoot: string): string | null {
  return git(repoRoot, ["rev-parse", "--verify", "HEAD"])?.trim() || null;
}

function isManaged(file: string): boolean {
  if (MANAGED_FILES.has(file)) return true;
  return MANAGED_PREFIXES.some((prefix) => file === prefix || file.startsWith(`${prefix}/`));
}

/**
 * Source files that differ from the commit the knowledge baseline was captured at
 * (commits since then plus uncommitted tracked changes). Returns null when the
 * comparison cannot be made (no Git, unknown commit); never throws and never writes.
 */
export function sourceChangesSince(repoRoot: string, baselineHead: string): string[] | null {
  if (!/^[0-9a-f]{7,64}$/i.test(baselineHead)) return null;
  if (git(repoRoot, ["cat-file", "-e", `${baselineHead}^{commit}`]) === undefined) return null;
  const changed = git(repoRoot, ["diff", "--name-only", baselineHead]);
  if (changed === undefined) return null;
  return changed.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !isManaged(line));
}
