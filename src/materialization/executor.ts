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
  if (writes.length) applyStaged(target.root, writes);
  for (const entry of deletes) fs.rmSync(resolveManagedPath(target.root, entry.path));
  return writes.length + deletes.length;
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
  const changedPaths = [...new Set([...writes.map((write) => write.relPath), ...deletes.map((entry) => entry.path)])];
  const before = new Map(changedPaths.map((relPath) => [relPath, readTextIfExists(path.join(target.root, relPath))]));
  if (writes.length) applyStaged(target.root, writes);
  for (const entry of deletes) fs.rmSync(resolveManagedPath(target.root, entry.path));
  try {
    validatePersisted();
  } catch (error) {
    const restore = changedPaths
      .filter((relPath) => before.get(relPath) !== undefined)
      .map((relPath) => ({ relPath, content: before.get(relPath)! }));
    if (restore.length) applyStaged(target.root, restore);
    for (const relPath of changedPaths) {
      if (before.get(relPath) === undefined) {
        const created = resolveManagedPath(target.root, relPath);
        if (fs.existsSync(created)) fs.rmSync(created);
      }
    }
    throw error;
  }
  return writes.length + deletes.length;
}
