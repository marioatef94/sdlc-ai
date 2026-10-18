import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { GeneratedClassification, GeneratedProvenance, Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { runtimePath } from "../framework/paths.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { sha256 } from "../utils/hashing.js";
import { normalizeEol, sameText } from "../utils/eol.js";
import { POIMEN_VERSION } from "../version.js";

/**
 * Generated-file ledger (D-088, schema v2 per D-089): the committed record of
 * what Poimen last delivered to each wholly generated file.
 *
 * - `baseline_sha256` is the pure render last delivered: the verified merge
 *   base for the next upgrade.
 * - `written_sha256` is the content actually written. It differs from the
 *   baseline only after an approved merge or a human-adopted legacy file; the
 *   baseline content is then kept in the content-addressed baseline store so a
 *   later three-way merge has a verifiable base.
 *
 * A matching CLI version is never treated as proof that content is identical,
 * and a file without a ledger entry is never assumed to be Poimen output.
 */
export const LEDGER_FILE = "generated-files.yaml";
export const BASELINE_DIR = "generated-baselines";
export const LEDGER_SCHEMA_VERSION = 2;

export interface LedgerEntry {
  owner: string;
  renderer: string;
  source_contract: string;
  baseline_sha256: string;
  written_sha256: string;
  provenance: GeneratedProvenance;
  cli_version: string;
}

export type LedgerState =
  | { status: "absent"; files: Record<string, LedgerEntry> }
  | { status: "valid"; version: number; files: Record<string, LedgerEntry> }
  | { status: "invalid"; reason: string; files: Record<string, LedgerEntry> };

export function ledgerPath(ns: NamespaceContext): string {
  return runtimePath(ns, LEDGER_FILE);
}

export function baselinePath(ns: NamespaceContext, sha: string): string {
  return runtimePath(ns, `${BASELINE_DIR}/${sha}.baseline`);
}

/** Line-ending-insensitive content identity, so autocrlf checkouts hash identically. */
export function contentHash(text: string): string {
  return sha256(normalizeEol(text));
}

const SHA = /^[0-9a-f]{64}$/;
const PROVENANCE = new Set<GeneratedProvenance>(["render", "merge", "adopted"]);

export function readLedger(root: string, ns: NamespaceContext): LedgerState {
  const text = readTextIfExists(path.join(root, ledgerPath(ns)));
  if (text === undefined) return { status: "absent", files: {} };
  try {
    const doc = parseYaml(text) as { schema_version?: unknown; files?: unknown } | null;
    const version = doc?.schema_version;
    if (!doc || (version !== 1 && version !== 2) || typeof doc.files !== "object" || doc.files === null || Array.isArray(doc.files)) {
      return { status: "invalid", reason: "unsupported or missing schema_version/files", files: {} };
    }
    const files: Record<string, LedgerEntry> = {};
    for (const [relPath, value] of Object.entries(doc.files as Record<string, any>)) {
      // v1 recorded one hash: what Poimen wrote, which was always the pure render.
      const baseline = version === 1 ? value?.sha256 : value?.baseline_sha256;
      const written = version === 1 ? value?.sha256 : value?.written_sha256;
      const provenance = version === 1 ? "render" : value?.provenance;
      if (!value || typeof baseline !== "string" || !SHA.test(baseline) || typeof written !== "string" || !SHA.test(written) || !PROVENANCE.has(provenance)) {
        return { status: "invalid", reason: `entry ${relPath} has no valid baseline/written sha256 or provenance`, files: {} };
      }
      files[relPath] = {
        owner: String(value.owner ?? ""),
        renderer: String(value.renderer ?? ""),
        source_contract: String(value.source_contract ?? ""),
        baseline_sha256: baseline,
        written_sha256: written,
        provenance,
        cli_version: String(value.cli_version ?? ""),
      };
    }
    return { status: "valid", version, files };
  } catch (error) {
    return { status: "invalid", reason: error instanceof Error ? error.message.split("\n")[0]! : String(error), files: {} };
  }
}

/** Read a stored baseline, returning it only when its content matches the hash it is filed under. */
export function readVerifiedBaseline(root: string, ns: NamespaceContext, sha: string): string | undefined {
  if (!SHA.test(sha)) return undefined;
  const text = readTextIfExists(path.join(root, baselinePath(ns, sha)));
  return text !== undefined && contentHash(text) === sha ? text : undefined;
}

export const CLASSIFICATION_LABEL: Record<GeneratedClassification, string> = {
  "generated-update": "known generated change",
  "local-customization": "local customization, no Poimen update",
  "local-modification": "local modification",
  "unverified-provenance": "unverified provenance",
};

/**
 * Plan one wholly generated file against its fresh render and the ledger.
 * Only a content-identical file or a ledger-proven unmodified Poimen render
 * is reconciled automatically; a customization with no new Poimen content is
 * preserved; everything else is a CONFLICT carrying the fresh render as
 * `proposedContent` (and the verified baseline hash, when one exists) for
 * Smart Merge or explicit per-file resolution.
 */
export function planGeneratedFile(
  base: { path: string; owner: string },
  existing: string | undefined,
  rendered: string,
  provenance: { renderer: string; sourceContract: string },
  ledger: LedgerState,
  createReason: string,
): PlanEntry {
  const renderedSha256 = contentHash(rendered);
  const generated = { ...provenance, renderedSha256 };
  if (existing === undefined) return { ...base, action: "CREATE", reason: createReason, desiredContent: rendered, generated };
  if (sameText(existing, rendered)) return { ...base, action: "NO_CHANGE", reason: "rendered content already matches", generated };
  const recorded = ledger.files[base.path];
  const local = contentHash(existing);
  if (recorded && renderedSha256 === recorded.baseline_sha256) {
    return {
      ...base, action: "PRESERVE", classification: "local-customization", generated, proposedContent: rendered, baselineSha256: recorded.baseline_sha256,
      reason: "local customization retained: Poimen has no new content for this file since the recorded baseline",
    };
  }
  if (recorded && local === recorded.written_sha256 && recorded.written_sha256 === recorded.baseline_sha256) {
    return {
      ...base, action: "UPDATE", classification: "generated-update", desiredContent: rendered, generated,
      reason: `known generated change: file is unmodified Poimen output (ledger sha256 match, recorded by ${recorded.cli_version || "unknown version"}); replace with the current render`,
    };
  }
  if (recorded) {
    return {
      ...base, action: "CONFLICT", classification: "local-modification", proposedContent: rendered, generated, baselineSha256: recorded.baseline_sha256,
      reason: "file has local changes and Poimen has new content; Smart Merge can combine them from the verified baseline, or resolve per file",
    };
  }
  return {
    ...base, action: "CONFLICT", classification: "unverified-provenance", proposedContent: rendered, generated,
    reason: ledger.status === "invalid"
      ? "the generated-file ledger is invalid, so this drift cannot be attributed; requires explicit per-file resolution"
      : "file differs from the current render and has no ledger record of Poimen's last write; requires explicit per-file resolution",
  };
}

const RECORDED_ACTIONS = new Set(["CREATE", "UPDATE", "NO_CHANGE"]);
export const BASELINE_PRUNE_REASON = "remove unreferenced Poimen generated-file baseline (content verified against its hash)";

/**
 * Replace the plan's ledger and baseline-store entries with ones derived from
 * the plan's final actions. Files Poimen writes or that already match are
 * recorded; a human-adopted file is recorded with its kept content;
 * conflicted, preserved, or explicitly kept files keep their previous record
 * (or none); deleted files are dropped. Baselines are stored only for files
 * whose written content differs from the pure render, and unreferenced
 * baselines are pruned only after verifying their content. Unchanged records
 * are never rewritten, so repeated runs are byte-idempotent.
 */
export function withLedgerEntry(plan: Plan, target: TargetRepoContext, ns: NamespaceContext): Plan {
  const relPath = ledgerPath(ns);
  const storePrefix = runtimePath(ns, `${BASELINE_DIR}/`);
  const entries = plan.entries.filter((entry) => entry.path !== relPath && !entry.path.startsWith(storePrefix));
  const state = readLedger(target.root, ns);
  if (state.status === "invalid") {
    entries.push({ path: relPath, owner: "core", action: "CONFLICT", reason: `generated-file ledger is invalid (${state.reason}); refusing to overwrite it` });
    return { entries };
  }
  const files: Record<string, LedgerEntry> = { ...state.files };
  const baselines = new Map<string, string>();
  for (const entry of entries) {
    if (entry.action === "DELETE") { delete files[entry.path]; continue; }
    if (!entry.generated) continue;
    const adopted = entry.provenance === "adopted" && entry.recordedContent !== undefined;
    if (!adopted && !RECORDED_ACTIONS.has(entry.action)) continue;
    const written = adopted ? contentHash(entry.recordedContent!)
      : entry.action === "NO_CHANGE" ? entry.generated.renderedSha256 : contentHash(entry.desiredContent!);
    const baseline = entry.generated.renderedSha256;
    if (written !== baseline) {
      if (entry.proposedContent === undefined || contentHash(entry.proposedContent) !== baseline) {
        throw new Error(`internal: ${entry.path} records customized content without its baseline render`);
      }
      baselines.set(baseline, normalizeEol(entry.proposedContent));
    }
    const next: LedgerEntry = {
      owner: entry.owner,
      renderer: entry.generated.renderer,
      source_contract: entry.generated.sourceContract,
      baseline_sha256: baseline,
      written_sha256: written,
      provenance: written === baseline ? "render" : (entry.provenance ?? "merge"),
      cli_version: POIMEN_VERSION,
    };
    const previous = files[entry.path];
    if (previous && previous.baseline_sha256 === next.baseline_sha256 && previous.written_sha256 === next.written_sha256 &&
      previous.provenance === next.provenance && previous.owner === next.owner &&
      previous.renderer === next.renderer && previous.source_contract === next.source_contract) continue;
    files[entry.path] = next;
  }

  const referenced = new Set(Object.values(files).filter((entry) => entry.written_sha256 !== entry.baseline_sha256).map((entry) => entry.baseline_sha256));
  for (const sha of referenced) {
    const blobPath = baselinePath(ns, sha);
    const content = baselines.get(sha);
    if (readVerifiedBaseline(target.root, ns, sha) !== undefined) {
      entries.push({ path: blobPath, owner: "core", action: "NO_CHANGE", reason: "generated-file baseline already stored" });
    } else if (content !== undefined) {
      const exists = readTextIfExists(path.join(target.root, blobPath)) !== undefined;
      entries.push(exists
        ? { path: blobPath, owner: "core", action: "CONFLICT", reason: "stored baseline does not match its hash; refusing to overwrite it" }
        : { path: blobPath, owner: "core", action: "CREATE", reason: "store the pure render that is the merge base for a customized generated file", desiredContent: content });
    }
  }
  for (const blobPath of listStoredBaselines(target.root, ns)) {
    const sha = path.posix.basename(blobPath, ".baseline");
    if (referenced.has(sha)) continue;
    entries.push(readVerifiedBaseline(target.root, ns, sha) !== undefined
      ? { path: blobPath, owner: "core", action: "DELETE", reason: BASELINE_PRUNE_REASON }
      : { path: blobPath, owner: "core", action: "PRESERVE", reason: "unreferenced file in the baseline store does not match a Poimen baseline; never deleted automatically" });
  }

  const content = serializeLedger(files);
  const existing = readTextIfExists(path.join(target.root, relPath));
  entries.push(existing === content
    ? { path: relPath, owner: "core", action: "NO_CHANGE", reason: "generated-file ledger already matches" }
    : { path: relPath, owner: "core", action: existing === undefined ? "CREATE" : "UPDATE", reason: "record baseline and written sha256 of Poimen-generated files (upgrade provenance)", desiredContent: content });
  return { entries };
}

function listStoredBaselines(root: string, ns: NamespaceContext): string[] {
  const dir = path.join(root, runtimePath(ns, BASELINE_DIR));
  let names: string[] = [];
  try { names = fs.readdirSync(dir).filter((name) => name.endsWith(".baseline")).sort(); } catch { return []; }
  return names.map((name) => runtimePath(ns, `${BASELINE_DIR}/${name}`));
}

export function serializeLedger(files: Record<string, LedgerEntry>): string {
  const sorted = Object.fromEntries(Object.keys(files).sort().map((key) => {
    const value = files[key]!;
    return [key, {
      owner: value.owner, renderer: value.renderer, source_contract: value.source_contract,
      baseline_sha256: value.baseline_sha256, written_sha256: value.written_sha256,
      provenance: value.provenance, cli_version: value.cli_version,
    }];
  }));
  return [
    "# Poimen generated-file ledger. Generated by poimen config/upgrade. Committed. Do not hand-edit.",
    "# baseline_sha256: the pure render Poimen last delivered (the merge base for the next upgrade).",
    "# written_sha256: the content written; differs only after an approved merge or adopted legacy file.",
    "# Hashes are line-ending-normalized. Upgrades replace a file automatically only when it is unmodified.",
    stringifyYaml({ schema_version: LEDGER_SCHEMA_VERSION, files: sorted }, { lineWidth: 0 }),
  ].join("\n");
}
