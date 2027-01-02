import * as fs from "node:fs";
import * as path from "node:path";
import { CliError } from "../types/index.js";
import { checkPath, indexState, publishedTip, readBaseFile, repositoryDirectory, sameEntry, tip } from "./publication.js";
import type { SessionStatus } from "./session-types.js";

/** A read-only inspection. Never start Git checkout, stash, merge, fetch or a developer process. */
export function syncPlan(root: string, status: SessionStatus, milestone: string) {
  root = fs.realpathSync.native(root);
  const item = status.milestones.find(m => m.id === milestone);
  if (!item?.branch || !item.commit) throw new CliError("Publish this milestone to a local review branch first.");
  const git = repositoryDirectory(root);
  const ref = status.baseRef;
  const current = tip(root, "HEAD");
  const upstream = tip(root, ref);
  const blockers: string[] = [];
  if (publishedTip(root, item.branch) !== item.commit) blockers.push("review branch no longer points at the published commit");
  for (const marker of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "index.lock"]) {
    if (fs.existsSync(path.join(git, marker))) blockers.push("Git operation in progress: " + marker);
  }
  const paths = item.paths.map(file => {
    checkPath(file);
    const local = sameEntry(root, current, item.commit!, file);
    const integrated = sameEntry(root, upstream, item.commit!, file);
    const index = indexState(root, current, file);
    if (index.staged) blockers.push("index differs from HEAD: " + file);
    let modified = false;
    let location = root;
    for (const segment of file.split("/")) {
      location = path.join(location, segment);
      const info = fs.lstatSync(location, { throwIfNoEntry: false });
      if (!info) break;
      if (info.isSymbolicLink()) { modified = true; break; }
      if (location === path.join(root, file)) {
        modified = !info.isFile() || info.size > 262144 ||
          (process.platform !== "win32" && Boolean(info.mode & 0o100) !== index.executable) ||
          fs.readFileSync(location, "utf8") !== readBaseFile(root, current, file);
      } else if (!info.isDirectory()) { modified = true; break; }
    }
    if (!modified && !fs.existsSync(location)) modified = readBaseFile(root, current, file) !== null;
    if (modified) blockers.push("local content, mode or path differs: " + file);
    return { path: file, matchesHead: local, matchesDefault: integrated };
  });
  return { session: status.session, milestone, current, defaultRef: ref, defaultCommit: upstream,
    paths, blockers, applied: false, action: "Inspect staged and ignored files, open buffers and current remote state. Synchronize manually when editing is paused." };
}
