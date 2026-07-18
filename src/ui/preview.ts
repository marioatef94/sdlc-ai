import { Plan, PlanEntry } from "../types/index.js";

const ORDER: Record<string, number> = { CONFLICT: 0, CREATE: 1, UPDATE: 2, PRESERVE: 3, NO_CHANGE: 4, NOT_IMPLEMENTED: 5 };

export function renderPreview(plan: Plan, out: (line: string) => void): void {
  const entries = [...plan.entries].sort((a, b) => (ORDER[a.action]! - ORDER[b.action]!) || a.path.localeCompare(b.path));
  const width = Math.max(...entries.map((e) => e.action.length));
  for (const e of entries) {
    out(`${e.action.padEnd(width)}  ${e.path}`);
    if (e.action === "CONFLICT") {
      out(`${"".padEnd(width)}  Reason: ${e.reason}`);
      out(`${"".padEnd(width)}  No conflicting file was modified.`);
    } else if (e.reason) {
      out(`${"".padEnd(width)}  ${e.reason}`);
    }
  }
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.action, (counts.get(e.action) ?? 0) + 1);
  out("");
  out("Summary: " + [...counts.entries()].map(([a, n]) => `${a}=${n}`).join("  "));
}

export function summarizeActions(plan: Plan): Record<string, PlanEntry[]> {
  const by: Record<string, PlanEntry[]> = {};
  for (const e of plan.entries) (by[e.action] ??= []).push(e);
  return by;
}
