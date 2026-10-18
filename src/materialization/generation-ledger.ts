import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { GeneratedClassification, Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { runtimePath } from "../framework/paths.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { sha256 } from "../utils/hashing.js";
import { POIMEN_VERSION } from "../version.js";

/**
 * Generated-file ledger: the committed record of what Poimen itself last
 * wrote to each wholly generated file. It is the only evidence used to tell
 * an unmodified older render (safe to replace) from a human edit (conflict).
 * A matching CLI version is never treated as proof that content is identical,
 * and a file without a ledger entry is never assumed to be Poimen output.
 */
export const LEDGER_FILE = "generated-files.yaml";

export interface LedgerEntry {
  owner: string;
  renderer: string;
  source_contract: string;
  sha256: string;
  cli_version: string;
}

export type LedgerState =
  | { status: "absent"; files: Record<string, LedgerEntry> }
  | { status: "valid"; files: Record<string, LedgerEntry> }
  | { status: "invalid"; reason: string; files: Record<string, LedgerEntry> };

export function ledgerPath(ns: NamespaceContext): string {
  return runtimePath(ns, LEDGER_FILE);
}

/** Line-ending-insensitive content identity, so autocrlf checkouts hash identically. */
export function contentHash(text: string): string {
  return sha256(text.replace(/\r\n/g, "\n"));
}

export function readLedger(root: string, ns: NamespaceContext): LedgerState {
  const text = readTextIfExists(path.join(root, ledgerPath(ns)));
  if (text === undefined) return { status: "absent", files: {} };
  try {
    const doc = parseYaml(text) as { schema_version?: unknown; files?: unknown } | null;
    if (!doc || doc.schema_version !== 1 || typeof doc.files !== "object" || doc.files === null || Array.isArray(doc.files)) {
      return { status: "invalid", reason: "unsupported or missing schema_version/files", files: {} };
    }
    const files: Record<string, LedgerEntry> = {};
    for (const [relPath, value] of Object.entries(doc.files as Record<string, any>)) {
      if (!value || typeof value.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(value.sha256)) {
        return { status: "invalid", reason: `entry ${relPath} has no valid sha256`, files: {} };
      }
      files[relPath] = {
        owner: String(value.owner ?? ""),
        renderer: String(value.renderer ?? ""),
        source_contract: String(value.source_contract ?? ""),
        sha256: value.sha256,
        cli_version: String(value.cli_version ?? ""),
      };
    }
    return { status: "valid", files };
  } catch (error) {
    return { status: "invalid", reason: error instanceof Error ? error.message.split("\n")[0]! : String(error), files: {} };
  }
}

export const CLASSIFICATION_LABEL: Record<GeneratedClassification, string> = {
  "generated-update": "known generated change",
  "local-modification": "local modification",
  "unverified-provenance": "unverified provenance",
};

/**
 * Plan one wholly generated file against its fresh render and the ledger.
 * Only a byte-identical file or a ledger-proven unmodified Poimen render is
 * reconciled automatically; everything else is a CONFLICT that carries the
 * fresh render as `proposedContent` for explicit per-file resolution.
 */
export function planGeneratedFile(
  base: { path: string; owner: string },
  existing: string | undefined,
  rendered: string,
  provenance: { renderer: string; sourceContract: string },
  ledger: LedgerState,
  createReason: string,
): PlanEntry {
  const generated = { ...provenance, renderedSha256: contentHash(rendered) };
  if (existing === undefined) return { ...base, action: "CREATE", reason: createReason, desiredContent: rendered, generated };
  if (existing === rendered) return { ...base, action: "NO_CHANGE", reason: "rendered content already matches", generated };
  const recorded = ledger.files[base.path];
  if (recorded && recorded.sha256 === contentHash(existing)) {
    return {
      ...base, action: "UPDATE", classification: "generated-update", desiredContent: rendered, generated,
      reason: `known generated change: file is unmodified Poimen output (ledger sha256 match, recorded by ${recorded.cli_version || "unknown version"}); replace with the current render`,
    };
  }
  const classification: GeneratedClassification = recorded ? "local-modification" : "unverified-provenance";
  const reason = classification === "local-modification"
    ? "file differs from both the current render and the ledger record of Poimen's last write; requires explicit per-file resolution"
    : ledger.status === "invalid"
      ? "unverified provenance: the generated-file ledger is invalid, so this drift cannot be attributed; requires explicit per-file resolution"
      : "file differs from the current render and has no ledger record of Poimen's last write; requires explicit per-file resolution";
  return { ...base, action: "CONFLICT", classification, reason, proposedContent: rendered, generated };
}

/**
 * Replace the plan's ledger entry with one derived from the plan's final
 * actions: files Poimen will write or already match are recorded; conflicted
 * or explicitly kept files keep their previous record (or none); deleted
 * files are dropped. Unchanged records are never rewritten, so repeated runs
 * are byte-idempotent.
 */
export function withLedgerEntry(plan: Plan, target: TargetRepoContext, ns: NamespaceContext): Plan {
  const relPath = ledgerPath(ns);
  const entries = plan.entries.filter((entry) => entry.path !== relPath);
  const state = readLedger(target.root, ns);
  if (state.status === "invalid") {
    entries.push({ path: relPath, owner: "core", action: "CONFLICT", reason: `generated-file ledger is invalid (${state.reason}); refusing to overwrite it` });
    return { entries };
  }
  const files: Record<string, LedgerEntry> = { ...state.files };
  for (const entry of entries) {
    if (entry.action === "DELETE") { delete files[entry.path]; continue; }
    if (!entry.generated || !["CREATE", "UPDATE", "NO_CHANGE"].includes(entry.action)) continue;
    const next: LedgerEntry = {
      owner: entry.owner,
      renderer: entry.generated.renderer,
      source_contract: entry.generated.sourceContract,
      sha256: entry.generated.renderedSha256,
      cli_version: POIMEN_VERSION,
    };
    const previous = files[entry.path];
    if (previous && previous.sha256 === next.sha256 && previous.owner === next.owner &&
      previous.renderer === next.renderer && previous.source_contract === next.source_contract) continue;
    files[entry.path] = next;
  }
  const content = serializeLedger(files);
  const existing = readTextIfExists(path.join(target.root, relPath));
  entries.push(existing === content
    ? { path: relPath, owner: "core", action: "NO_CHANGE", reason: "generated-file ledger already matches" }
    : { path: relPath, owner: "core", action: existing === undefined ? "CREATE" : "UPDATE", reason: "record sha256 of Poimen-generated files (upgrade provenance)", desiredContent: content });
  return { entries };
}

export function serializeLedger(files: Record<string, LedgerEntry>): string {
  const sorted = Object.fromEntries(Object.keys(files).sort().map((key) => {
    const value = files[key]!;
    return [key, { owner: value.owner, renderer: value.renderer, source_contract: value.source_contract, sha256: value.sha256, cli_version: value.cli_version }];
  }));
  return [
    "# Poimen generated-file ledger. Generated by poimen config/upgrade. Committed. Do not hand-edit.",
    "# sha256 (line-ending-normalized) of what Poimen last wrote to each wholly generated file.",
    "# Upgrades replace a file automatically only when it still matches this record.",
    stringifyYaml({ schema_version: 1, files: sorted }, { lineWidth: 0 }),
  ].join("\n");
}
