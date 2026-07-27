import { Plan, TargetRepoContext } from "../types/index.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { applyStaged, readTextIfExists, resolveManagedPath } from "../utils/filesystem.js";
import { planWrites } from "./planner.js";

/**
 * Two-phase apply: the caller must have validated the plan (no conflicts, all
 * content validated). Applies CREATE/UPDATE atomically with rollback.
 */
export function applyPlan(target: TargetRepoContext, plan: Plan): number {
  const writes = planWrites(plan).map((e) => ({ relPath: e.path, content: e.desiredContent! }));
  if (writes.length === 0) return 0;
  applyStaged(target.root, writes);
  return writes.length;
}

/** Apply, validate the persisted result, and restore the exact prior managed files on failure. */
export function applyPlanWithValidation(
  target: TargetRepoContext,
  plan: Plan,
  validatePersisted: () => void,
): number {
  const writes = planWrites(plan).map((entry) => ({ relPath: entry.path, content: entry.desiredContent! }));
  if (!writes.length) {
    validatePersisted();
    return 0;
  }
  const before = new Map(writes.map((write) => [
    write.relPath,
    readTextIfExists(path.join(target.root, write.relPath)),
  ]));
  applyStaged(target.root, writes);
  try {
    validatePersisted();
  } catch (error) {
    const restore = writes
      .filter((write) => before.get(write.relPath) !== undefined)
      .map((write) => ({ relPath: write.relPath, content: before.get(write.relPath)! }));
    if (restore.length) applyStaged(target.root, restore);
    for (const write of writes) {
      if (before.get(write.relPath) === undefined) {
        const created = resolveManagedPath(target.root, write.relPath);
        if (fs.existsSync(created)) fs.rmSync(created);
      }
    }
    throw error;
  }
  return writes.length;
}
