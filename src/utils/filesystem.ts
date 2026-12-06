import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { CliError } from "../types/index.js";

/**
 * Filesystem safety boundary. All managed writes go through applyStaged():
 * plan → validate → stage sibling temp files → atomic rename, with rollback.
 * Never follows a symlink outside the repo root; rejects traversal.
 */

/** Default per-file ceiling for repository-controlled knowledge/context text. */
export const MAX_REPOSITORY_TEXT_BYTES = 2 * 1024 * 1024;

/** Shared aggregate byte allowance across many bounded reads (one validation run). */
export interface ReadBudget {
  remaining: number;
  readonly total: number;
  readonly label: string;
}

export function createReadBudget(total: number, label: string): ReadBudget {
  return { remaining: total, total, label };
}

/**
 * Open a repository-controlled file exactly once and return a descriptor that is
 * guaranteed (by fstat on that same descriptor) to be a regular file. Opening with
 * O_NONBLOCK means a FIFO never blocks the CLI, and the isFile() check then refuses
 * FIFOs, devices and directories before any byte is read. `noFollow` adds O_NOFOLLOW
 * where the platform has it (not Windows). Caller must close the descriptor.
 */
export function openRegularFile(file: string, label: string, options: { noFollow?: boolean } = {}): number {
  const c = fs.constants;
  let flags = c.O_RDONLY | (c.O_NONBLOCK ?? 0);
  if (options.noFollow) flags |= c.O_NOFOLLOW ?? 0;
  let fd: number;
  try {
    fd = fs.openSync(file, flags);
  } catch (e: unknown) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ELOOP") throw new CliError(`${label} is a symbolic link and was refused. Poimen reads repository files only when they are regular files, so replace the link with a real file (copy its content). No files were changed.`);
    throw e;
  }
  try {
    if (!fs.fstatSync(fd).isFile()) {
      throw new CliError(`${label} is not a regular file (FIFO, device or directory) and was refused. No files were changed.`);
    }
  } catch (e) {
    fs.closeSync(fd);
    throw e;
  }
  return fd;
}

/**
 * Read repository-controlled text with an upper bound so a hostile file cannot exhaust
 * memory (SEC-11). One descriptor is used for the type check and the read, and at most
 * maxBytes+1 bytes are read, so a file that grows after the check is still bounded.
 * An optional budget caps the aggregate bytes across several reads.
 */
export function readBoundedText(
  file: string,
  maxBytes: number,
  label: string,
  options: { noFollow?: boolean; budget?: ReadBudget } = {},
): string {
  const fd = openRegularFile(file, label, options);
  try {
    const chunks: Buffer[] = [];
    let total = 0;
    const limit = maxBytes + 1;
    const chunk = Buffer.alloc(Math.min(64 * 1024, limit));
    while (total < limit) {
      const want = Math.min(chunk.length, limit - total);
      let count: number;
      try {
        count = fs.readSync(fd, chunk, 0, want, null);
      } catch (e: unknown) {
        if ((e as NodeJS.ErrnoException).code === "EAGAIN") break;
        throw e;
      }
      if (count === 0) break;
      chunks.push(Buffer.from(chunk.subarray(0, count)));
      total += count;
    }
    if (total > maxBytes) throw new CliError(`${label} is too large (more than ${maxBytes} bytes; limit ${maxBytes}). No files were changed.`);
    const budget = options.budget;
    if (budget) {
      if (total > budget.remaining) {
        throw new CliError(`${budget.label} exceeded the aggregate read budget of ${budget.total} bytes while reading ${label}. No files were changed.`);
      }
      budget.remaining -= total;
    }
    return Buffer.concat(chunks, total).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

const TEXT_READ_LIMIT = 8 * 1024 * 1024;

/** Bounded read of an optional managed file; missing is undefined, non-regular or oversized is an error. */
export function readTextIfExists(file: string): string | undefined {
  try {
    return readBoundedText(file, TEXT_READ_LIMIT, file);
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}

/**
 * Read a repo file for previews/diffs only when it is contained in the repo: a symlink that
 * resolves outside the root (or any unreadable/oversized file) yields undefined, so a preview
 * can never disclose content from outside the repository.
 */
export function readContainedTextIfExists(root: string, rel: string): string | undefined {
  try {
    const rootReal = fs.realpathSync(root);
    const abs = path.join(rootReal, rel);
    assertNoSymlinkEscape(rootReal, abs, rel);
    return readTextIfExists(abs);
  } catch {
    return undefined;
  }
}

function isWithin(rootReal: string, candidate: string): boolean {
  // Windows paths are case-insensitive and realpath may expand an 8.3 component or
  // return different casing for an existing ancestor. Containment must follow the
  // platform's path semantics rather than reject an in-root path spuriously.
  const root = process.platform === "win32" ? rootReal.toLowerCase() : rootReal;
  const value = process.platform === "win32" ? candidate.toLowerCase() : candidate;
  return value === root || value.startsWith(root + path.sep);
}

/**
 * Refuse when any existing component of `abs` (every ancestor from the real root
 * downward, and the leaf itself) resolves outside `rootReal` through a symlink.
 * Checking from the root down matters: a linked ancestor above a not-yet-created
 * directory must still be caught before `mkdirSync({ recursive: true })` runs.
 */
/**
 * Git metadata is never a managed destination, whether named directly or reached through an
 * in-repo alias (a parent symlink resolving into .git). Compared case-insensitively because
 * default macOS and Windows filesystems are.
 */
export function assertNotGitMetadata(rootReal: string, abs: string, label: string): void {
  let existing = abs;
  const rest: string[] = [];
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  let canonical = abs;
  try { canonical = path.join(fs.realpathSync(existing), ...rest); } catch { /* keep lexical path */ }
  for (const candidate of [abs, canonical]) {
    const rel = path.relative(rootReal, candidate);
    // Any ".git" segment: the repository's own metadata or a nested repository's.
    if (rel.split(path.sep).some((segment) => segment.toLowerCase() === ".git")) throw new CliError(`Refusing to write into Git metadata: ${label}`);
  }
}

export function assertNoSymlinkEscape(rootReal: string, abs: string, label: string): void {
  const rel = path.relative(rootReal, abs);
  if (rel === "") return;
  assertNotGitMetadata(rootReal, abs, label);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new CliError(`Managed path escapes repo root: ${label}`);
  }
  let current = rootReal;
  for (const segment of rel.split(path.sep)) {
    current = path.join(current, segment);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(current);
    } catch (e: unknown) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return; // nothing below exists yet
      throw e;
    }
    if (stat.isSymbolicLink()) {
      let real: string;
      try {
        real = fs.realpathSync(current);
      } catch {
        throw new CliError(`Refusing to write through a dangling symlink: ${label}`);
      }
      if (!isWithin(rootReal, real)) {
        throw new CliError(`Refusing to write through a symlink outside the repo: ${label}`);
      }
    }
  }
}

/** Resolve a repo-relative managed path; reject traversal and out-of-root symlinks. */
export function resolveManagedPath(root: string, relPath: string): string {
  if (path.isAbsolute(relPath) || relPath.split(/[\\/]/).includes("..")) {
    throw new CliError(`Refusing unsafe managed path: ${relPath}`);
  }
  // Resolve against the real root so a symlinked ancestor (e.g. macOS wires
  // os.tmpdir() /var -> /private/var) does not make an in-root path look external.
  const rootReal = fs.realpathSync(root);
  const abs = path.resolve(rootReal, relPath);
  if (!isWithin(rootReal, abs)) {
    throw new CliError(`Managed path escapes repo root: ${relPath}`);
  }
  assertNoSymlinkEscape(rootReal, abs, relPath);
  return abs;
}

/** Contained write for paths outside applyStaged (task state, backups, appends). */
export function writeContainedFile(
  root: string,
  absTarget: string,
  content: string | Uint8Array,
  options: { append?: boolean; mode?: number; exclusive?: boolean } = {},
): void {
  const rootReal = fs.realpathSync(root);
  const parentReal = (() => {
    // Resolve the deepest existing ancestor so a pre-existing /var -> /private/var style
    // alias on the target does not look external.
    let dir = path.dirname(path.resolve(absTarget));
    const missing: string[] = [];
    for (;;) {
      try {
        return path.join(fs.realpathSync(dir), ...missing.reverse());
      } catch (e: unknown) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        const parent = path.dirname(dir);
        if (parent === dir) throw e;
        missing.push(path.basename(dir));
        dir = parent;
      }
    }
  })();
  const abs = path.join(parentReal, path.basename(absTarget));
  if (!isWithin(rootReal, abs)) throw new CliError(`Refusing to write outside ${rootReal}: ${absTarget}`);
  assertNoSymlinkEscape(rootReal, abs, path.relative(rootReal, abs));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  assertNoSymlinkEscape(rootReal, abs, path.relative(rootReal, abs));
  // O_NOFOLLOW (where available) closes the window between the check and the open; `exclusive`
  // (O_EXCL) guarantees an existing file, such as an earlier recovery backup, is never replaced.
  const c = fs.constants;
  const flags = c.O_WRONLY | c.O_CREAT | (c.O_NOFOLLOW ?? 0)
    | (options.exclusive ? c.O_EXCL : options.append ? c.O_APPEND : c.O_TRUNC);
  const fd = fs.openSync(abs, flags, options.mode ?? 0o666);
  try {
    // writeSync may write fewer bytes than requested; a recovery backup must be complete.
    const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : content;
    let offset = 0;
    while (offset < bytes.length) offset += fs.writeSync(fd, bytes, offset, bytes.length - offset);
  } finally {
    fs.closeSync(fd);
  }
}

export interface StagedWrite {
  relPath: string;
  content: string;
  /**
   * Permission bits for a file this write creates (e.g. 0o600 for private machine-local
   * state). An existing file always keeps its own mode, so a replacement never broadens it.
   */
  mode?: number;
  /** Apply `mode` even when replacing an existing file (recovery restores recorded modes atomically). */
  forceMode?: boolean;
}

type OriginalState = { kind: "missing" } | { kind: "file"; content: Buffer; mode: number } | { kind: "link"; target: string; mode: number };

const POSIX_MODES = process.platform !== "win32";

/** Create `file` exclusively with `content`, then pin `mode` exactly (the umask only narrows). */
function writeWithMode(file: string, content: string | Buffer, mode: number | undefined): void {
  fs.writeFileSync(file, content, { flag: "wx", ...(mode === undefined ? {} : { mode }) });
  if (mode !== undefined && POSIX_MODES) fs.chmodSync(file, mode);
}

export interface ApplyStagedOptions {
  renameSync?: (oldPath: string, newPath: string) => void;
  retryCount?: number;
  retryDelayMs?: number;
}

const RETRYABLE_RENAME_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

function isRetryableRenameError(error: unknown): boolean {
  return error instanceof Error && RETRYABLE_RENAME_CODES.has((error as NodeJS.ErrnoException).code ?? "");
}

function sleepSync(delayMs: number): void {
  if (delayMs <= 0) return;
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, delayMs);
}

function renameWithRetry(
  oldPath: string,
  newPath: string,
  renameSync: (oldPath: string, newPath: string) => void,
  retryCount: number,
  retryDelayMs: number,
  beforeAttempt: () => void = () => undefined,
): void {
  for (let attempt = 0; ; attempt += 1) {
    // Re-validated before every attempt, including retries after a delay.
    beforeAttempt();
    try {
      renameSync(oldPath, newPath);
      return;
    } catch (error) {
      if (!isRetryableRenameError(error) || attempt >= retryCount) throw error;
      sleepSync(retryDelayMs);
    }
  }
}

/**
 * Two-phase, rollback-safe apply. Stages every file as a sibling temp file,
 * then renames all into place; on any failure restores prior content.
 */
export function applyStaged(root: string, writes: StagedWrite[], options: ApplyStagedOptions = {}): void {
  const staged: Array<{ target: string; tmp: string; content: string; canonical: string; mode?: number }> = [];
  const originals = new Map<string, OriginalState>();
  const renameSync = options.renameSync ?? fs.renameSync;
  const retryCount = options.retryCount ?? 4;
  const retryDelayMs = options.retryDelayMs ?? 25;
  const committed = new Set<string>();
  try {
    for (const w of writes) {
      const target = resolveManagedPath(root, w.relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      // Re-check after creating directories: nothing may have been created through a link.
      resolveManagedPath(root, w.relPath);
      // Poimen does not manage symlinked files: writing through a link could reach another file,
      // replacing it loses the link, and neither can be reliably rolled back or recovered.
      // Refused before anything is written, with a clear way out.
      if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw new CliError(`${w.relPath} is a symbolic link. Poimen does not manage symlinked files: replace it with a regular file (or remove it) and rerun. No files were changed.`);
      }
      // Compare canonical destinations, case-insensitively: two in-repo parent aliases or two
      // spellings of one file on a case-insensitive filesystem must not collapse silently.
      const canonical = path.join(fs.realpathSync(path.dirname(target)), path.basename(target)).toLowerCase();
      const duplicate = staged.find((entry) => entry.canonical === canonical);
      if (duplicate) {
        // Adapters that share a native directory may plan the same file twice; identical content
        // and mode are written once, anything else is refused.
        if (duplicate.content === w.content && duplicate.mode === w.mode) continue;
        throw new CliError(`Refusing to apply two different planned writes to the same file: ${w.relPath}`);
      }
      if (!originals.has(target)) originals.set(target, captureOriginal(target));
      const original = originals.get(target)!;
      const tmp = `${target}.poimen-tmp-${process.pid}-${randomUUID()}`;
      // Replacement keeps the existing file's permissions (R12): a private 0600 file must
      // not come back 0644 merely because the umask applied to the fresh temp file.
      writeWithMode(tmp, w.content, w.forceMode && w.mode !== undefined ? w.mode : original.kind === "missing" ? w.mode : original.mode);
      staged.push({ target, tmp, content: w.content, canonical, mode: w.mode });
    }
    const rootReal = fs.realpathSync(root);
    for (const s of staged) {
      // Re-validate immediately before committing: a parent swapped for a link after staging
      // must not redirect the rename outside the repo.
      const recheck = () => assertNoSymlinkEscape(rootReal, path.dirname(s.target), path.relative(rootReal, s.target));
      renameWithRetry(s.tmp, s.target, renameSync, retryCount, retryDelayMs, recheck);
      committed.add(s.target);
    }
  } catch (e) {
    // Roll back: restore originals, remove leftover temp files. Every restore is re-validated
    // against the repo root, and any restore that could not be completed is reported.
    const rootReal = fs.realpathSync(root);
    const unrestored: string[] = [];
    for (const s of staged) {
      try {
        // The temp file is a sibling of the target: only remove it while its parent is still contained.
        assertNoSymlinkEscape(rootReal, path.dirname(s.tmp), path.relative(rootReal, s.tmp));
        if (fs.lstatSync(s.tmp, { throwIfNoEntry: false })) fs.rmSync(s.tmp);
      } catch {
        /* best-effort temp cleanup; original restore below is what matters */
      }
      // Only restore targets whose rename actually happened; untouched targets keep their
      // current state (including symlinks, which must never be written through).
      if (!committed.has(s.target)) continue;
      committed.delete(s.target);
      const orig = originals.get(s.target);
      try {
        assertNoSymlinkEscape(rootReal, path.dirname(s.target), path.relative(rootReal, s.target));
        if (fs.lstatSync(s.target, { throwIfNoEntry: false })) fs.rmSync(s.target);
        if (orig?.kind === "file") writeWithMode(s.target, orig.content, orig.mode);
        else if (orig?.kind === "link") fs.symlinkSync(orig.target, s.target);
      } catch {
        unrestored.push(path.relative(rootReal, s.target));
      }
    }
    if (unrestored.length) {
      const error = new CliError(`Apply failed and rollback is incomplete; restore these files from Git or backups: ${unrestored.join(", ")}. Cause: ${e instanceof Error ? e.message : String(e)}`);
      error.state = `Rollback incomplete for ${unrestored.length} file(s).`;
      throw error;
    }
    throw e instanceof CliError ? e : new CliError(`Apply failed and was rolled back: ${String(e)}`);
  }
}

function captureOriginal(target: string): OriginalState {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return { kind: "missing" };
  if (stat.isSymbolicLink()) {
    // A file that replaces a link takes the referent's permissions (private when unknown), so
    // content read through a link to a 0600 file never becomes world-readable.
    let mode = 0o600;
    try { const referent = fs.statSync(target); if (referent.isFile()) mode = referent.mode & 0o777; } catch { /* dangling: keep private */ }
    return { kind: "link", target: fs.readlinkSync(target), mode };
  }
  // Keep the sticky bit and rwx bits. setuid/setgid (0o6000) are dropped deliberately: a
  // Poimen-managed file must never become (or stay) set-id through a replacement.
  return { kind: "file", content: fs.readFileSync(target), mode: stat.mode & 0o1777 };
}

/** Recursive relative-path → content map (for tests and snapshots). */
export function snapshotDir(root: string): Map<string, string> {
  const map = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) map.set(path.relative(root, full).replaceAll("\\", "/"), fs.readFileSync(full, "utf8"));
    }
  };
  walk(root);
  return map;
}

/**
 * Plan-level guard, run while a plan is validated and before any backup, journal or write:
 * Poimen never creates, updates or deletes a path that is a symbolic link.
 */
export function assertNoSymlinkTargets(root: string, relPaths: readonly string[]): void {
  const linked = relPaths.filter((relPath) => fs.lstatSync(path.join(root, relPath), { throwIfNoEntry: false })?.isSymbolicLink());
  if (linked.length) {
    throw new CliError(`${linked.join(", ")} ${linked.length === 1 ? "is a symbolic link" : "are symbolic links"}. Poimen does not manage symlinked files: replace ${linked.length === 1 ? "it" : "them"} with a regular file (or remove ${linked.length === 1 ? "it" : "them"}) and rerun. No files were changed.`);
  }
}
