import { spawnSync } from "node:child_process";
import * as path from "node:path";

export interface GitPrerequisiteFailure {
  reason: "git-unavailable" | "not-a-work-tree";
  message: string;
}

/**
 * Check that Git is executable and that `cwd` is inside a Git work tree.
 * Read-only; never writes. Returns undefined when the prerequisite is met.
 */
export function checkGitPrerequisite(cwd: string): GitPrerequisiteFailure | undefined {
  const root = path.resolve(cwd);
  const result = spawnSync("git", ["-C", root, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8", shell: false, timeout: 10000 });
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
  return undefined;
}
