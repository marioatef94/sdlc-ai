import { Plan, TargetRepositoryContext } from "../types/index.js";
import { applyStaged } from "../utils/filesystem.js";
import { planWrites } from "./planner.js";

/**
 * Two-phase apply: the caller must have validated the plan (no conflicts, all
 * content validated). Applies CREATE/UPDATE atomically with rollback.
 */
export function applyPlan(target: TargetRepositoryContext, plan: Plan): number {
  const writes = planWrites(plan).map((e) => ({ relPath: e.path, content: e.desiredContent! }));
  if (writes.length === 0) return 0;
  applyStaged(target.root, writes);
  return writes.length;
}
