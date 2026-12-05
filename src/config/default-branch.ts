import { spawnSync } from "node:child_process";

/** Historical default kept when nothing can be detected (non-Git folder, no commits, no remote). */
export const FALLBACK_BASE_BRANCH = "master";

function git(root: string, args: readonly string[]): string | undefined {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", shell: false, timeout: 5000 });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

function branchExists(root: string, name: string): boolean {
  return git(root, ["show-ref", "--verify", "--quiet", `refs/heads/${name}`]) !== undefined
    || git(root, ["show-ref", "--verify", "--quiet", `refs/remotes/origin/${name}`]) !== undefined;
}

/**
 * Detect the repository's default branch from evidence, in order: the remote's
 * HEAD (origin/HEAD), the currently checked-out branch, then an existing `main`
 * or `master`. Falls back to "master" so behavior is unchanged where nothing is
 * detectable. Detection reads Git only; it never fetches or writes.
 */
export function detectDefaultBaseBranch(root: string): string {
  const remoteHead = git(root, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  if (remoteHead?.startsWith("origin/")) {
    const name = remoteHead.slice("origin/".length);
    if (name && branchExists(root, name)) return name;
  }
  const current = git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (current && branchExists(root, current)) return current;
  // Unborn branch (git init before the first commit): HEAD still names the intended branch.
  if (current && git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]) === undefined) return current;
  for (const candidate of ["main", "master"]) if (branchExists(root, candidate)) return candidate;
  return FALLBACK_BASE_BRANCH;
}
