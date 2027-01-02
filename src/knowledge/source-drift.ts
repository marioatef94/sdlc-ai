import type { NamespaceContext } from "../framework/namespace.js";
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

function isManaged(file: string, prefixes: string[]): boolean {
  if (MANAGED_FILES.has(file)) return true;
  return prefixes.some((prefix) => file === prefix || file.startsWith(`${prefix}/`));
}

/**
 * Source files that differ from the commit the knowledge baseline was captured at
 * (commits since then plus staged, unstaged and untracked non-ignored changes). Returns null when the
 * comparison cannot be made (no Git, unknown commit); never throws and never writes.
 */
export function sourceChangesSince(repoRoot: string, baselineHead: string, ns?: NamespaceContext, knowledgeRoot?: string): string[] | null {
  if (!/^[0-9a-f]{7,64}$/i.test(baselineHead)) return null;
  if (git(repoRoot, ["cat-file", "-e", `${baselineHead}^{commit}`]) === undefined) return null;
  const changed = git(repoRoot, ["diff", "--no-renames", "--name-only", "-z", baselineHead, "--"]);
  const untracked = git(repoRoot, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if (changed === undefined || untracked === undefined) return null;
  const prefixes = [...MANAGED_PREFIXES];
  if (ns) prefixes.push(ns.runtimeDir, ns.projectDir, ns.localDir, ns.tasksDir);
  if (knowledgeRoot) prefixes.push(knowledgeRoot.replaceAll("\\", "/"));
  return [...new Set([...changed.split("\0"), ...untracked.split("\0")])].filter(file => file && !isManaged(file, prefixes)).sort();
}
