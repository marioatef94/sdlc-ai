import { CliError } from "../types/index.js";
import { Plan, TargetRepoContext } from "../types/index.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { applyStaged, readTextIfExists, resolveManagedPath } from "../utils/filesystem.js";
import { planDeletes, planWrites } from "./planner.js";

/**
 * Two-phase apply: the caller must have validated the plan (no conflicts, all
 * content validated). Applies CREATE/UPDATE atomically with rollback.
 */
export function applyPlan(target: TargetRepoContext, plan: Plan): number {
  const writes = planWrites(plan).map((e) => ({ relPath: e.path, content: e.desiredContent! }));
  const deletes = planDeletes(plan);
  return applyChanges(target, writes, deletes);
}

/** Apply, validate the persisted result, and restore the exact prior managed files on failure. */
export function applyPlanWithValidation(
  target: TargetRepoContext,
  plan: Plan,
  validatePersisted: () => void,
): number {
  const writes = planWrites(plan).map((entry) => ({ relPath: entry.path, content: entry.desiredContent! }));
  const deletes = planDeletes(plan);
  if (!writes.length && !deletes.length) {
    validatePersisted();
    return 0;
  }
  return applyChanges(target, writes, deletes, validatePersisted);
}

function applyChanges(
  target: TargetRepoContext,
  writes: Array<{ relPath: string; content: string }>,
  deletes: ReturnType<typeof planDeletes>,
  validatePersisted?: () => void,
): number {
  const changedPaths = [...new Set([...writes.map((write) => write.relPath), ...deletes.map((entry) => entry.path)])];
  const before = new Map(changedPaths.map((relPath) => [relPath, readTextIfExists(path.join(target.root, relPath))]));
  // Original permission bits, so a rollback that recreates a deleted file does not widen it
  // to the umask default (a 0600 file must not come back 0644).
  const modes = new Map<string, number>();
  if (process.platform !== "win32") {
    for (const relPath of changedPaths) {
      const stat = fs.lstatSync(path.join(target.root, relPath), { throwIfNoEntry: false });
      if (stat?.isFile()) modes.set(relPath, stat.mode & 0o1777);
    }
  }
  try {
    if (writes.length) applyStaged(target.root, writes);
    for (const entry of deletes) {
      const resolved = resolveManagedPath(target.root, entry.path);
      if (fs.lstatSync(resolved, { throwIfNoEntry: false })?.isSymbolicLink()) throw new CliError(`Refusing to delete ${entry.path}: it is a symbolic link.`);
      fs.rmSync(resolved);
    }
    validatePersisted?.();
  } catch (error) {
    const restore = changedPaths
      .filter((relPath) => before.get(relPath) !== undefined)
      .map((relPath) => ({ relPath, content: before.get(relPath)!, mode: modes.get(relPath) }));
    if (restore.length) applyStaged(target.root, restore);
    for (const relPath of changedPaths) {
      if (before.get(relPath) === undefined) {
        const created = resolveManagedPath(target.root, relPath);
        const stat = fs.lstatSync(created, { throwIfNoEntry: false });
        // Only remove what this apply created: a regular file. A symlink found here was not
        // written by Poimen and is left in place.
        if (stat && !stat.isSymbolicLink()) fs.rmSync(created);
      }
    }
    throw error;
  }
  return writes.length + deletes.length;
}
