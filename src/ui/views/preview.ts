import type { Deps, Plan, PlanEntry } from "../../types/index.js";
import type { NamespaceContext } from "../../framework/namespace.js";
import { emitDataTable } from "../data-table.js";
import { count } from "../prompt-theme.js";

/**
 * Mutation preview with progressive disclosure. The grouped summary is the
 * default human view; the flat file-level table is available on demand and
 * is always printed for dry-run and non-interactive output, where nothing
 * may be hidden behind a prompt.
 */

const ORDER: Record<string, number> = { CONFLICT: 0, NOT_IMPLEMENTED: 1, DELETE: 2, CREATE: 3, UPDATE: 4, PRESERVE: 5, NO_CHANGE: 6 };

/** Below this many pending writes the grouped summary adds nothing; show detail directly. */
const DETAIL_THRESHOLD = 10;

interface BoundaryGroup {
  label: string;
  location: string;
  order: number;
}

function classifyBoundary(entry: PlanEntry, ns: NamespaceContext): BoundaryGroup {
  const path = entry.path.replaceAll("\\", "/");
  if (path === ns.runtimeDir || path.startsWith(`${ns.runtimeDir}/`)) {
    return { label: "Tracked framework contracts", location: `${ns.runtimeDir}/`, order: 0 };
  }
  if (path === ns.projectDir || path.startsWith(`${ns.projectDir}/`)) {
    return { label: "Tracked project state", location: `${ns.projectDir}/`, order: 1 };
  }
  if (path === ns.localDir || path.startsWith(`${ns.localDir}/`)) {
    return { label: "Local bindings", location: `${ns.localDir}/`, order: 2 };
  }
  if (!path.includes("/")) {
    return { label: "Managed root files", location: path, order: 4 };
  }
  return { label: "Agent materializations", location: `${path.split("/")[0]}/`, order: 3 };
}

function isPendingWrite(entry: PlanEntry): boolean {
  return entry.action === "CREATE" || entry.action === "UPDATE" || entry.action === "DELETE";
}

function isBlocked(entry: PlanEntry): boolean {
  return entry.action === "CONFLICT" || entry.action === "NOT_IMPLEMENTED";
}

function actionPhrase(creates: number, updates: number, deletes: number, blocked: number): string {
  const parts: string[] = [];
  if (creates) parts.push(`${creates} to create`);
  if (updates) parts.push(`${updates} to update`);
  if (deletes) parts.push(`${deletes} to remove`);
  if (blocked) parts.push(`${blocked} blocked`);
  return parts.length ? parts.join(", ") : "unchanged";
}

/** Sentence-form totals: "132 files to create, 0 to update." */
export function previewTotals(plan: Plan): string {
  const creates = plan.entries.filter((entry) => entry.action === "CREATE").length;
  const updates = plan.entries.filter((entry) => entry.action === "UPDATE").length;
  const deletes = plan.entries.filter((entry) => entry.action === "DELETE").length;
  const blocked = plan.entries.filter(isBlocked).length;
  const base = `${count(creates, "file")} to create, ${updates} to update.${deletes ? ` ${deletes} to remove.` : ""}`;
  return blocked ? `${base} ${count(blocked, "change is", "changes are")} blocked.` : base;
}

export function renderGroupedPreview(plan: Plan, ns: NamespaceContext, out: (line: string) => void): void {
  const groups = new Map<string, BoundaryGroup & { locations: Set<string>; creates: number; updates: number; deletes: number; blocked: number }>();
  for (const entry of plan.entries) {
    const boundary = classifyBoundary(entry, ns);
    const group = groups.get(boundary.label) ??
      { ...boundary, locations: new Set<string>(), creates: 0, updates: 0, deletes: 0, blocked: 0 };
    group.locations.add(boundary.location);
    if (entry.action === "CREATE") group.creates += 1;
    if (entry.action === "UPDATE") group.updates += 1;
    if (entry.action === "DELETE") group.deletes += 1;
    if (isBlocked(entry)) group.blocked += 1;
    groups.set(boundary.label, group);
  }
  const rows = [...groups.values()]
    .filter((group) => group.creates || group.updates || group.deletes || group.blocked)
    .sort((a, b) => a.order - b.order);
  const labelWidth = Math.max(...rows.map((row) => row.label.length), 0);
  const locationWidth = Math.max(...rows.map((row) => [...row.locations].sort().join(" ").length), 0);
  for (const row of rows) {
    const locations = [...row.locations].sort().join(" ");
    out(`  ${row.label.padEnd(labelWidth)}  ${locations.padEnd(locationWidth)}  ${actionPhrase(row.creates, row.updates, row.deletes, row.blocked)}`);
  }
  out("");
  out(`  ${previewTotals(plan)}`);
}

/** Flat file-level table; the technical detail view behind the grouped summary. */
export function renderPreviewDetail(plan: Plan, out: (line: string) => void): void {
  const entries = [...plan.entries].sort((a, b) => (ORDER[a.action]! - ORDER[b.action]!) || a.path.localeCompare(b.path));
  emitDataTable(entries, [
    { header: "ACTION", value: (entry) => displayAction(entry.action) },
    { header: "SCOPE", value: (entry) => entry.owner === "core" ? "Framework" : entry.owner },
    { header: "PATH", value: (entry) => entry.path },
    { header: "REASON", value: (entry) => entry.reason || "—" },
  ], out, { width: Math.max(process.stdout.columns ?? 0, 160), maxCellWidth: 72 });
}

function displayAction(action: PlanEntry["action"]): string {
  if (action === "NO_CHANGE" || action === "PRESERVE") return "UNCHANGED";
  if (action === "CONFLICT" || action === "NOT_IMPLEMENTED") return "BLOCKED";
  return action;
}

export interface PreviewDisclosureOptions {
  /** Print the full file table unconditionally (dry-run, --yes, non-interactive). */
  forceDetail: boolean;
  /** An interactive terminal is attached, so detail may be offered via prompt. */
  interactive: boolean;
}

/**
 * Grouped summary first; file-level detail on demand. Blocked entries are
 * always listed in full — a blocked plan may never hide its conflicts.
 */
export async function renderPreviewWithDisclosure(
  plan: Plan,
  ns: NamespaceContext,
  deps: Pick<Deps, "out" | "confirm">,
  options: PreviewDisclosureOptions,
): Promise<void> {
  const pending = plan.entries.filter((entry) => isPendingWrite(entry) || isBlocked(entry));
  if (pending.length === 0) {
    // No-op plans never dump the full unchanged ledger.
    deps.out(previewTotals(plan));
    return;
  }
  if (pending.length <= DETAIL_THRESHOLD) {
    renderPreviewDetail(plan, deps.out);
    deps.out("");
    deps.out(previewTotals(plan));
    return;
  }
  renderGroupedPreview(plan, ns, deps.out);
  const blocked = plan.entries.filter(isBlocked);
  if (blocked.length) {
    deps.out("");
    renderPreviewDetail({ entries: blocked }, deps.out);
  }
  const showDetail = options.forceDetail ||
    (options.interactive && await deps.confirm("Review the full file list?"));
  if (showDetail) {
    deps.out("");
    deps.out("Detailed file preview");
    deps.out("---------------------");
    renderPreviewDetail(plan, deps.out);
  }
}

export function summarizeActions(plan: Plan): Record<string, PlanEntry[]> {
  const by: Record<string, PlanEntry[]> = {};
  for (const e of plan.entries) (by[e.action] ??= []).push(e);
  return by;
}
