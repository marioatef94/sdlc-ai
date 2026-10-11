import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { CliError } from "../types/index.js";

/** All concrete task routing metadata must stay physically local, ignored and untracked. */
export function assertLocalRoutingStorage(root: string, relativePath: string, localDir: string, taskId: string): void {
  const rel = relativePath.replaceAll("\\", "/");
  if (!rel.startsWith(`${localDir}/tasks/${taskId}/`) || rel.split("/").includes("..")) throw new CliError("Routing metadata must remain in the task's ignored local tier.");
  let ancestor = path.resolve(root, rel);
  const localRoot = path.resolve(fs.realpathSync(root), localDir);
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const real = fs.realpathSync(ancestor);
  if (real !== localRoot && !real.startsWith(localRoot + path.sep)) throw new CliError("Routing metadata destination aliases outside the local tier.");
  const ignored = spawnSync("git", ["check-ignore", "--no-index", "--quiet", "--", rel], { cwd: root, encoding: "utf8" });
  const tracked = spawnSync("git", ["ls-files", "--error-unmatch", "--", rel], { cwd: root, encoding: "utf8" });
  if (ignored.status !== 0 || tracked.status === 0) throw new CliError("Routing metadata destination must be ignored and untracked.");
}
