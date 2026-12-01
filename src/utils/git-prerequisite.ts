import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const REPOSITORY_SELECTING_ENV = [
  "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_CEILING_DIRECTORIES", "GIT_DISCOVERY_ACROSS_FILESYSTEM",
];

/** Environment for path-based Git probes: inherited variables that would select a repository are removed. */
export function gitProbeEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const clean = { ...env };
  for (const name of REPOSITORY_SELECTING_ENV) delete clean[name];
  return clean;
}

export interface GitPrerequisiteFailure {
  reason: "git-unavailable" | "not-a-work-tree" | "not-repository-root";
  message: string;
}

/**
 * Check that Git is executable and that `cwd` is inside a Git work tree.
 * Read-only; never writes. Returns undefined when the prerequisite is met.
 */
export function checkGitPrerequisite(cwd: string): GitPrerequisiteFailure | undefined {
  const root = path.resolve(cwd);
  const result = spawnSync("git", ["-C", root, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8", shell: false, timeout: 10000, env: gitProbeEnv() });
  if (result.error) {
    return {
      reason: "git-unavailable",
      message: "Git is required but could not be executed. Install Git or add it to PATH, then rerun.",
    };
  }
  if (result.status !== 0 || result.stdout.trim() !== "true") {
    return {
      reason: "not-a-work-tree",
      message: `${root} is not inside a Git work tree. Run \`git init\` here or change into the target Git repository, then rerun.`,
    };
  }
  const top = spawnSync("git", ["-C", root, "rev-parse", "--show-toplevel"], { encoding: "utf8", shell: false, timeout: 10000, env: gitProbeEnv() });
  const toplevel = top.status === 0 ? top.stdout.trim() : "";
  if (toplevel && !samePath(toplevel, root)) {
    let displayedTop = path.resolve(toplevel);
    try { displayedTop = fs.realpathSync.native(toplevel); } catch { /* retain native resolved form */ }
    return {
      reason: "not-repository-root",
      message: `${root} is inside the Git repository at ${displayedTop} but is not its top level. Poimen configures a whole repository, not a subdirectory. Next: cd ${displayedTop}, then rerun.`,
    };
  }
  return undefined;
}

function canonical(value: string): string {
  let resolved = path.resolve(value);
  try { resolved = fs.realpathSync.native(resolved); } catch { /* compare the resolved path as-is */ }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function samePath(a: string, b: string): boolean {
  return canonical(a) === canonical(b);
}
