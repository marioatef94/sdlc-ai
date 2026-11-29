import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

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
  const top = spawnSync("git", ["-C", root, "rev-parse", "--show-toplevel"], { encoding: "utf8", shell: false, timeout: 10000 });
  const toplevel = top.status === 0 ? top.stdout.trim() : "";
  if (toplevel && !samePath(toplevel, root)) {
    return {
      reason: "not-repository-root",
      message: `${root} is inside the Git repository at ${toplevel} but is not its top level. Poimen configures a whole repository, not a subdirectory. Next: cd ${toplevel}, then rerun.`,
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
