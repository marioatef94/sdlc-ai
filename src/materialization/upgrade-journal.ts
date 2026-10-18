import * as fs from "node:fs";
import * as path from "node:path";
import { Plan, TargetRepoContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { localPath } from "../framework/paths.js";
import { applyStaged, readTextIfExists, resolveManagedPath } from "../utils/filesystem.js";
import { CliError } from "../types/index.js";
import { POIMEN_VERSION } from "../version.js";
import { contentHash } from "./generation-ledger.js";
import { applyPlanWithValidation } from "./executor.js";
import { planDeletes, planWrites } from "./planner.js";

/**
 * Durable upgrade apply (D-089). Before any workspace file changes, the
 * original of every file the plan will update or delete is copied to
 * `<local>/upgrade-backups/<stamp>/files/` and a journal records each file's
 * before/after hash with status `in-progress`. The in-process apply is still
 * atomic with rollback; the journal covers interruption (a killed process).
 * An `in-progress` journal blocks later upgrades until `--recover`, which
 * restores originals only for files whose current content is a recognized
 * before/after state and refuses (changing nothing) if any file was edited
 * since.
 */

export type JournalStatus = "in-progress" | "complete" | "rolled-back" | "recovered";

export interface JournalFile {
  path: string;
  existed: boolean;
  before_sha256?: string;
  /** Planned content hash; absent for a deletion. */
  after_sha256?: string;
}

export interface UpgradeJournal {
  schema_version: 1;
  id: string;
  status: JournalStatus;
  cli_version: string;
  created_at: string;
  files: JournalFile[];
}

export function backupStamp(now: string): string {
  return now.replace(/[:.]/g, "-");
}

export function journalDir(ns: NamespaceContext, stamp: string): string {
  return localPath(ns, `upgrade-backups/${stamp}`);
}

function journalFile(root: string, ns: NamespaceContext, stamp: string): string {
  return path.join(root, journalDir(ns, stamp), "journal.json");
}

function writeJournal(root: string, ns: NamespaceContext, journal: UpgradeJournal): void {
  const file = journalFile(root, ns, journal.id);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(journal, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
}

export function readJournals(root: string, ns: NamespaceContext): UpgradeJournal[] {
  const dir = path.join(root, localPath(ns, "upgrade-backups"));
  let names: string[] = [];
  try { names = fs.readdirSync(dir).sort(); } catch { return []; }
  const journals: UpgradeJournal[] = [];
  for (const name of names) {
    const text = readTextIfExists(path.join(dir, name, "journal.json"));
    if (text === undefined) continue;
    try { journals.push(JSON.parse(text) as UpgradeJournal); } catch { /* unreadable journal: reported by caller as unknown */ }
  }
  return journals;
}

export function incompleteJournals(root: string, ns: NamespaceContext): UpgradeJournal[] {
  return readJournals(root, ns).filter((journal) => journal.status === "in-progress");
}

/** Back up originals and write the in-progress journal. Writes nothing in the workspace itself. */
export function beginJournal(target: TargetRepoContext, ns: NamespaceContext, plan: Plan, requestedStamp: string, now: string): UpgradeJournal {
  const files: JournalFile[] = [];
  // Never reuse an existing backup directory: pick the first free suffix.
  let stamp = requestedStamp;
  for (let n = 2; fs.existsSync(path.join(target.root, journalDir(ns, stamp))); n++) {
    if (n > 1000) throw new CliError(`Cannot allocate an upgrade backup directory under ${journalDir(ns, "")}.`);
    stamp = `${requestedStamp}-${n}`;
  }
  const dir = path.join(target.root, journalDir(ns, stamp));
  fs.mkdirSync(path.join(dir, "files"), { recursive: true });
  const record = (relPath: string, after?: string): void => {
    const before = readTextIfExists(resolveManagedPath(target.root, relPath));
    if (before !== undefined) {
      const backup = path.join(dir, "files", ...relPath.split("/"));
      fs.mkdirSync(path.dirname(backup), { recursive: true });
      fs.writeFileSync(backup, before, "utf8");
    }
    files.push({
      path: relPath, existed: before !== undefined,
      ...(before !== undefined ? { before_sha256: contentHash(before) } : {}),
      ...(after !== undefined ? { after_sha256: contentHash(after) } : {}),
    });
  };
  for (const entry of planWrites(plan)) record(entry.path, entry.desiredContent!);
  for (const entry of planDeletes(plan)) record(entry.path);
  const journal: UpgradeJournal = { schema_version: 1, id: stamp, status: "in-progress", cli_version: POIMEN_VERSION, created_at: now, files };
  writeJournal(target.root, ns, journal);
  return journal;
}

/** Journal + backups, then the atomic validated apply; the journal is marked complete or rolled-back. */
export function applyPlanWithJournal(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  validatePersisted: () => void,
  stamp: string,
  now: string,
): { count: number; backupDir: string } {
  const journal = beginJournal(target, ns, plan, stamp, now);
  try {
    const count = applyPlanWithValidation(target, plan, validatePersisted);
    writeJournal(target.root, ns, { ...journal, status: "complete" });
    return { count, backupDir: journalDir(ns, journal.id) };
  } catch (error) {
    writeJournal(target.root, ns, { ...journal, status: "rolled-back" });
    throw error;
  }
}

export interface RecoveryReport { restored: string[]; removed: string[]; unchanged: string[]; problems: string[] }

/**
 * Restore an interrupted upgrade from its journal. Every file is checked
 * first; if any file's current content is neither its recorded original nor
 * its planned result, nothing is changed and the problems are reported.
 */
export function recoverJournal(target: TargetRepoContext, ns: NamespaceContext, journal: UpgradeJournal): RecoveryReport {
  const report: RecoveryReport = { restored: [], removed: [], unchanged: [], problems: [] };
  const dir = path.join(target.root, journalDir(ns, journal.id));
  const restores: Array<{ relPath: string; content: string }> = [];
  const removals: string[] = [];
  for (const file of journal.files) {
    const current = readTextIfExists(resolveManagedPath(target.root, file.path));
    const currentHash = current === undefined ? undefined : contentHash(current);
    if (file.existed) {
      if (currentHash === file.before_sha256) { report.unchanged.push(file.path); continue; }
      const appliedOrMissing = current === undefined ? file.after_sha256 === undefined : currentHash === file.after_sha256;
      const backup = readTextIfExists(path.join(dir, "files", ...file.path.split("/")));
      if (!appliedOrMissing) report.problems.push(`${file.path}: changed after the interrupted upgrade; restore it manually from ${journalDir(ns, journal.id)}/files/`);
      else if (backup === undefined || contentHash(backup) !== file.before_sha256) report.problems.push(`${file.path}: backup is missing or does not match its recorded hash`);
      else restores.push({ relPath: file.path, content: backup });
    } else {
      if (current === undefined) { report.unchanged.push(file.path); continue; }
      if (currentHash === file.after_sha256) removals.push(file.path);
      else report.problems.push(`${file.path}: was created by the interrupted upgrade and changed since; left in place`);
    }
  }
  if (report.problems.length) return report;
  if (restores.length) applyStaged(target.root, restores);
  for (const relPath of removals) fs.rmSync(resolveManagedPath(target.root, relPath));
  report.restored = restores.map((item) => item.relPath);
  report.removed = removals;
  writeJournal(target.root, ns, { ...journal, status: "recovered" });
  return report;
}
