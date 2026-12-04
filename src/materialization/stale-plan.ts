import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Plan } from "../types/index.js";
import { renderError } from "../ui/presenters/error.js";
import type { Deps } from "../types/index.js";

/**
 * Byte-exact snapshot of every target a plan will create, update or delete, taken at the moment
 * the plan is built. Re-checking it immediately before apply guarantees that an edit made while
 * the human was reviewing the preview or answering the confirmation is never overwritten (SEC-08).
 */
export type PlanTargetSnapshot = ReadonlyMap<string, string>;

function fingerprint(root: string, relPath: string): string {
  try {
    // Identity as well as bytes: retargeting a link (or swapping a file for a link) to
    // same-content data during review must still count as a change.
    const file = path.join(root, relPath);
    const stat = fs.lstatSync(file);
    const identity = stat.isSymbolicLink() ? `link:${fs.readlinkSync(file)}` : `file:${stat.mode & 0o7777}`;
    return `${identity}:${createHash("sha256").update(fs.readFileSync(file)).digest("hex")}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "absent";
    return `unreadable:${(error as NodeJS.ErrnoException).code ?? "error"}`;
  }
}

export function snapshotPlanTargets(root: string, plan: Plan): PlanTargetSnapshot {
  return new Map(plan.entries
    .filter((entry) => entry.action === "CREATE" || entry.action === "UPDATE" || entry.action === "DELETE")
    .map((entry) => [entry.path, fingerprint(root, entry.path)] as const));
}

export function staleTargets(root: string, snapshot: PlanTargetSnapshot): string[] {
  return [...snapshot].filter(([relPath, value]) => fingerprint(root, relPath) !== value).map(([relPath]) => relPath);
}

/** Renders the shared stale-plan error and returns true when any reviewed target changed. */
export function rejectStalePlan(root: string, snapshot: PlanTargetSnapshot, deps: Pick<Deps, "err">): boolean {
  const stale = staleTargets(root, snapshot);
  if (!stale.length) return false;
  renderError(deps, {
    what: "Files changed while the plan was being reviewed",
    why: `Changed since preview: ${stale.join(", ")}. Nothing was applied, so your newer edits are kept.`,
    next: ["Rerun the same command to review a fresh plan."],
  });
  return true;
}
