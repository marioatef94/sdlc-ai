import { Plan, PlanEntry } from "../types/index.js";
import { emitDataTable } from "./data-table.js";

const ORDER: Record<string, number> = { CONFLICT: 0, CREATE: 1, UPDATE: 2, PRESERVE: 3, NO_CHANGE: 4, NOT_IMPLEMENTED: 5 };

export function renderPreview(plan: Plan, out: (line: string) => void): void {
  const entries = [...plan.entries].sort((a, b) => (ORDER[a.action]! - ORDER[b.action]!) || a.path.localeCompare(b.path));
  emitDataTable(entries, [
    { header: "ACTION", value: (entry) => displayAction(entry.action) },
    { header: "SCOPE", value: (entry) => entry.owner },
    { header: "PATH", value: (entry) => entry.path },
    { header: "REASON", value: (entry) => entry.reason || "—" },
  ], out);
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.action, (counts.get(e.action) ?? 0) + 1);
  out("");
  out("Summary: " + [...counts.entries()].map(([a, n]) => `${a}=${n}`).join("  "));
}

function displayAction(action: PlanEntry["action"]): string {
  if (action === "NO_CHANGE" || action === "PRESERVE") return "UNCHANGED";
  return action;
}

export function summarizeActions(plan: Plan): Record<string, PlanEntry[]> {
  const by: Record<string, PlanEntry[]> = {};
  for (const e of plan.entries) (by[e.action] ??= []).push(e);
  return by;
}
