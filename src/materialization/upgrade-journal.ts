import * as fs from "node:fs";
import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";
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
  /** Permission bits of the original file, so recovery never widens them. */
  before_mode?: number;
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

/** Journal ids are directory names we generated: a timestamp with an optional numeric suffix. */
const JOURNAL_ID_SHAPE = /^[0-9A-Za-z][0-9A-Za-z-]*$/;

export function assertJournalId(stamp: string): void {
  if (!JOURNAL_ID_SHAPE.test(stamp)) throw new CliError(`Refusing journal with unsafe id "${stamp}".`);
}

/**
 * Paths a Poimen upgrade can legitimately write. A journal is untrusted input
 * (it lives in a writable, often agent-accessible directory), so recovery never
 * restores outside this set and never inside .git.
 */
export function isRecoverableManagedPath(ns: NamespaceContext, relPath: string): boolean {
  const normalized = relPath.split("\\").join("/");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) return false;
  const parts = normalized.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || part.toLowerCase() === ".git")) return false;
  const lower = normalized.toLowerCase();
  const prefixes = [ns.runtimeDir, ns.projectDir, ".claude", ".agents", ".codex", ".gemini", ".github/agents", ".github/instructions", ".github/prompts"]
    .map((dir) => dir.split("\\").join("/").replace(/^\.\//, "").replace(/\/+$/, "").toLowerCase());
  if (prefixes.some((dir) => dir && lower.startsWith(`${dir}/`))) return true;
  return ["agents.md", "claude.md", "gemini.md", ".gitignore", ".github/copilot-instructions.md"].includes(lower);
}

export function journalDir(ns: NamespaceContext, stamp: string): string {
  assertJournalId(stamp);
  return localPath(ns, `upgrade-backups/${stamp}`);
}

function journalFileRel(ns: NamespaceContext, stamp: string): string {
  return `${journalDir(ns, stamp)}/journal.json`;
}

/**
 * Journal and backup paths are resolved against the owning repository with the shared
 * containment checks (R05): a backup tree, journal directory, or local-state directory
 * redirected through a symlink outside the repository is refused, never read or written.
 */
function journalFile(root: string, ns: NamespaceContext, stamp: string): string {
  return resolveManagedPath(root, journalFileRel(ns, stamp));
}

function backupFile(root: string, ns: NamespaceContext, stamp: string, relPath: string): string {
  return resolveManagedPath(root, `${journalDir(ns, stamp)}/files/${relPath}`);
}

function writeJournal(root: string, ns: NamespaceContext, journal: UpgradeJournal): void {
  const file = journalFile(root, ns, journal.id);
  // Unique, exclusive, private temp file: a pre-planted journal.json.tmp link is never followed (SEC-05).
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(journal, null, 2)}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
  try {
    // Re-check after staging so the rename never lands through a link swapped in meanwhile.
    journalFile(root, ns, journal.id);
    fs.renameSync(tmp, file);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

export function readJournals(root: string, ns: NamespaceContext): UpgradeJournal[] {
  const dir = resolveManagedPath(root, localPath(ns, "upgrade-backups"));
  let names: string[] = [];
  try { names = fs.readdirSync(dir).sort(); } catch { return []; }
  const journals: UpgradeJournal[] = [];
  for (const name of names) {
    if (!JOURNAL_ID_SHAPE.test(name)) continue;
    const text = readTextIfExists(journalFile(root, ns, name));
    if (text === undefined) continue;
    try {
      const parsed = JSON.parse(text) as UpgradeJournal;
      // The directory name is authoritative; never trust an id stored inside the file.
      if (!JOURNAL_ID_SHAPE.test(name) || !parsed || !Array.isArray(parsed.files)) continue;
      journals.push({ ...parsed, id: name });
    } catch { /* unreadable journal: reported by caller as unknown */ }
  }
  return journals;
}

/**
 * A recorded mode comes from a machine-local but untrusted journal: keep only rwx bits and never
 * allow group/other write or any special bit. Absent or malformed values fall back to private 0600.
 */
function safeRecordedMode(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? (value & 0o755) : 0o600;
}

/** True when the file is a regular file with the recorded content (and mode, when recorded). */
function matchesBefore(root: string, file: JournalFile): boolean {
  const resolved = resolveManagedPath(root, file.path);
  const stat = fs.lstatSync(resolved, { throwIfNoEntry: false });
  if (!file.existed) return stat === undefined;
  if (!stat || !stat.isFile()) return false;
  if (contentHash(fs.readFileSync(resolved, "utf8")) !== file.before_sha256) return false;
  return file.before_mode === undefined || !POSIX || (stat.mode & 0o777) === safeRecordedMode(file.before_mode);
}

const POSIX = process.platform !== "win32";

export function incompleteJournals(root: string, ns: NamespaceContext): UpgradeJournal[] {
  return readJournals(root, ns).filter((journal) => journal.status === "in-progress");
}

/** Preview hashes use exact bytes, including line endings. Undefined means the target was absent. */
export function upgradeTargetHash(root: string, relPath: string): string | undefined {
  try {
    const resolved = resolveManagedPath(root, relPath);
    // Identity as well as bytes: record every lexical path component so retargeting an
    // in-repository parent symlink cannot pass freshness merely because the destination
    // contains a same-byte, same-mode file.
    const rootReal = fs.realpathSync(root);
    let current = rootReal;
    const identity: string[] = [];
    for (const segment of relPath.split(/[\\/]/).filter(Boolean)) {
      current = path.join(current, segment);
      const stat = fs.lstatSync(current);
      identity.push(stat.isSymbolicLink()
        ? `${segment}=link:${fs.readlinkSync(current)}`
        : `${segment}=${stat.isDirectory() ? "dir" : "file"}:${stat.mode & 0o7777}`);
    }
    return `${JSON.stringify(identity)}:${createHash("sha256").update(fs.readFileSync(resolved)).digest("hex")}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export function changedUpgradeTargets(root: string, reviewed: ReadonlyMap<string, string | undefined>): string[] {
  return [...reviewed].filter(([relPath, hash]) => {
    try { return upgradeTargetHash(root, relPath) !== hash; }
    catch { return true; }
  }).map(([relPath]) => relPath);
}

export function staleUpgradeMessage(paths: string[]): string {
  return `Files changed or could not be verified since preview: ${paths.join(", ")}. Rerun upgrade to review the current files.`;
}

/** Back up originals and write the in-progress journal. Writes nothing in the workspace itself. */
export function beginJournal(target: TargetRepoContext, ns: NamespaceContext, plan: Plan, requestedStamp: string, now: string): UpgradeJournal {
  const files: JournalFile[] = [];
  // Never reuse an existing backup directory. mkdir without `recursive` is atomic, so two
  // concurrent upgrades can never share one (SEC-05). Backups are private to the user.
  const parentRel = localPath(ns, "upgrade-backups");
  fs.mkdirSync(resolveManagedPath(target.root, parentRel), { recursive: true, mode: 0o700 });
  let stamp = requestedStamp;
  let dir = "";
  for (let n = 2; ; n++) {
    if (n > 1000) throw new CliError(`Cannot allocate an upgrade backup directory under ${parentRel}.`);
    dir = resolveManagedPath(target.root, journalDir(ns, stamp));
    try {
      fs.mkdirSync(dir, { mode: 0o700 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      stamp = `${requestedStamp}-${n}`;
    }
  }
  fs.mkdirSync(path.join(dir, "files"), { mode: 0o700 });
  const record = (relPath: string, after?: string): void => {
    const resolved = resolveManagedPath(target.root, relPath);
    const before = readTextIfExists(resolved);
    const beforeMode = before !== undefined ? fs.statSync(resolved).mode & 0o1777 : undefined;
    if (before !== undefined) {
      const backup = backupFile(target.root, ns, stamp, relPath);
      fs.mkdirSync(path.dirname(backup), { recursive: true, mode: 0o700 });
      backupFile(target.root, ns, stamp, relPath);
      fs.writeFileSync(backup, before, { encoding: "utf8", flag: "wx", mode: 0o600 });
    }
    files.push({
      path: relPath, existed: before !== undefined,
      ...(before !== undefined ? { before_sha256: contentHash(before), before_mode: beforeMode } : {}),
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
  reviewed?: ReadonlyMap<string, string | undefined>,
): { count: number; backupDir: string } {
  const assertCurrent = () => {
    if (!reviewed) return;
    const changed = changedUpgradeTargets(target.root, reviewed);
    if (changed.length) throw new CliError(staleUpgradeMessage(changed));
  };
  assertCurrent();
  const journal = beginJournal(target, ns, plan, stamp, now);
  try {
    assertCurrent();
  } catch (error) {
    // Nothing was applied: close the journal so it never blocks later upgrades or recovery.
    writeJournal(target.root, ns, { ...journal, status: "rolled-back" });
    throw error;
  }
  try {
    const count = applyPlanWithValidation(target, plan, validatePersisted);
    writeJournal(target.root, ns, { ...journal, status: "complete" });
    return { count, backupDir: journalDir(ns, journal.id) };
  } catch (error) {
    // Mark the journal rolled-back only when every file is verifiably back in its original
    // state; otherwise leave it in progress so `poimen upgrade --recover` still finds it.
    // Type and mode count too: a link replaced by a same-content regular file is not restored.
    let restored = false;
    try { restored = journal.files.every((file) => matchesBefore(target.root, file)); } catch { restored = false; }
    if (restored) writeJournal(target.root, ns, { ...journal, status: "rolled-back" });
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
  assertJournalId(journal.id);
  // Validate the journal's own location before trusting anything read through it.
  journalFile(target.root, ns, journal.id);
  const restores: Array<{ relPath: string; content: string; mode?: number; forceMode?: boolean }> = [];
  const removals: string[] = [];
  for (const file of journal.files) {
    if (!isRecoverableManagedPath(ns, String(file.path))) {
      report.problems.push(`${String(file.path)}: not a Poimen-managed path; recovery refuses to touch it`);
      continue;
    }
    const current = readTextIfExists(resolveManagedPath(target.root, file.path));
    const currentHash = current === undefined ? undefined : contentHash(current);
    if (file.existed) {
      if (currentHash === file.before_sha256) {
        // Same bytes but a different recorded mode: rewrite atomically with the recorded mode.
        const currentMode = POSIX ? fs.statSync(resolveManagedPath(target.root, file.path)).mode & 0o777 : undefined;
        // Narrow only: a recorded mode can remove permissions that widened, never add any.
        const narrowed = currentMode === undefined ? undefined : currentMode & safeRecordedMode(file.before_mode);
        if (POSIX && file.before_mode !== undefined && narrowed !== undefined && narrowed !== currentMode) {
          restores.push({ relPath: file.path, content: current!, mode: narrowed, forceMode: true });
        } else report.unchanged.push(file.path);
        continue;
      }
      const appliedOrMissing = current === undefined ? file.after_sha256 === undefined : currentHash === file.after_sha256;
      const backup = readTextIfExists(backupFile(target.root, ns, journal.id, file.path));
      if (!appliedOrMissing) report.problems.push(`${file.path}: changed after the interrupted upgrade; restore it manually from ${journalDir(ns, journal.id)}/files/`);
      else if (backup === undefined || contentHash(backup) !== file.before_sha256) report.problems.push(`${file.path}: backup is missing or does not match its recorded hash`);
      else restores.push({ relPath: file.path, content: backup, mode: safeRecordedMode(file.before_mode), forceMode: true });
    } else {
      if (current === undefined) { report.unchanged.push(file.path); continue; }
      if (currentHash === file.after_sha256) removals.push(file.path);
      else report.problems.push(`${file.path}: was created by the interrupted upgrade and changed since; left in place`);
    }
  }
  if (report.problems.length) return report;
  // Validate the complete operation before any mutation: every removal target and the
  // journal state file must resolve inside the repository, or nothing changes.
  for (const relPath of removals) {
    const resolved = resolveManagedPath(target.root, relPath);
    if (fs.lstatSync(resolved, { throwIfNoEntry: false })?.isSymbolicLink()) report.problems.push(`${relPath}: is a symbolic link; recovery leaves it in place`);
  }
  if (report.problems.length) return report;
  journalFile(target.root, ns, journal.id);
  // Modes are applied to the staged file before it is renamed into place (forceMode), so there is
  // no window in which restored bytes are visible with the wrong permissions.
  if (restores.length) applyStaged(target.root, restores);
  const removed: string[] = [];
  for (const relPath of removals) {
    // Re-checked at deletion time as well as during validation above.
    const resolved = resolveManagedPath(target.root, relPath);
    if (fs.lstatSync(resolved, { throwIfNoEntry: false })?.isSymbolicLink()) { report.problems.push(`${relPath}: became a symbolic link during recovery; left in place`); continue; }
    fs.rmSync(resolved);
    removed.push(relPath);
  }
  report.restored = restores.map((item) => item.relPath);
  report.removed = removed;
  // A late race can be detected only after earlier safe restores/removals happened. Keep
  // the journal open and report the exact partial result instead of claiming success.
  if (report.problems.length) return report;
  writeJournal(target.root, ns, { ...journal, status: "recovered" });
  return report;
}
