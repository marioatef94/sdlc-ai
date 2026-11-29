import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { CliError } from "../types/index.js";

/**
 * Filesystem safety boundary. All managed writes go through applyStaged():
 * plan → validate → stage sibling temp files → atomic rename, with rollback.
 * Never follows a symlink outside the repo root; rejects traversal.
 */

/**
 * Read repository-controlled text with an upper bound so a hostile file cannot exhaust memory
 * (SEC-11). One descriptor is opened and checked to be a regular file, and the bytes actually
 * read are capped, so a FIFO/device or a file growing after the check cannot bypass the limit.
 */
export function readBoundedText(file: string, maxBytes: number, label: string): string {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0));
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new CliError(`${label} is not a regular file. No files were changed.`);
    if (stat.size > maxBytes) throw new CliError(`${label} is too large (${stat.size} bytes; limit ${maxBytes}). No files were changed.`);
    const buffer = Buffer.alloc(maxBytes + 1);
    let total = 0;
    for (;;) {
      const read = fs.readSync(fd, buffer, total, buffer.length - total, null);
      if (read === 0) break;
      total += read;
      if (total > maxBytes) throw new CliError(`${label} is too large (more than ${maxBytes} bytes). No files were changed.`);
    }
    return buffer.subarray(0, total).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

export function readTextIfExists(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}

function isWithin(rootReal: string, candidate: string): boolean {
  return candidate === rootReal || candidate.startsWith(rootReal + path.sep);
}

/**
 * Refuse when any existing component of `abs` (every ancestor from the real root
 * downward, and the leaf itself) resolves outside `rootReal` through a symlink.
 * Checking from the root down matters: a linked ancestor above a not-yet-created
 * directory must still be caught before `mkdirSync({ recursive: true })` runs.
 */
export function assertNoSymlinkEscape(rootReal: string, abs: string, label: string): void {
  const rel = path.relative(rootReal, abs);
  if (rel === "") return;
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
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
  options: { append?: boolean; mode?: number } = {},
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
  // O_NOFOLLOW (where the platform has it) closes the window between the check and the open.
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | (options.append ? fs.constants.O_APPEND : fs.constants.O_TRUNC) | (fs.constants.O_NOFOLLOW ?? 0);
  const fd = fs.openSync(abs, flags, options.mode ?? 0o666);
  try {
    fs.writeSync(fd, typeof content === "string" ? Buffer.from(content, "utf8") : content);
  } finally {
    fs.closeSync(fd);
  }
}

export interface StagedWrite {
  relPath: string;
  content: string;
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
): void {
  for (let attempt = 0; ; attempt += 1) {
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
  const staged: Array<{ target: string; tmp: string }> = [];
  const originals = new Map<string, { kind: "missing" } | { kind: "file"; content: Buffer } | { kind: "link"; target: string }>();
  const renameSync = options.renameSync ?? fs.renameSync;
  const retryCount = options.retryCount ?? 4;
  const retryDelayMs = options.retryDelayMs ?? 25;
  const committed = new Set<string>();
  try {
    for (const w of writes) {
      let target = resolveManagedPath(root, w.relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      // Re-check after creating directories: nothing may have been created through a link.
      resolveManagedPath(root, w.relPath);
      // An in-repo leaf symlink (e.g. CLAUDE.md -> AGENTS.md) is updated through to its target,
      // never replaced; resolveManagedPath has already refused links that leave the repo.
      if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) target = fs.realpathSync(target);
      const tmp = `${target}.poimen-tmp-${process.pid}-${randomUUID()}`;
      fs.writeFileSync(tmp, w.content, { encoding: "utf8", flag: "wx" });
      staged.push({ target, tmp });
      if (!originals.has(target)) originals.set(target, captureOriginal(target));
    }
    const rootReal = fs.realpathSync(root);
    for (const s of staged) {
      // Re-validate immediately before committing: a parent swapped for a link after staging
      // must not redirect the rename outside the repo.
      assertNoSymlinkEscape(rootReal, path.dirname(s.target), path.relative(rootReal, s.target));
      renameWithRetry(s.tmp, s.target, renameSync, retryCount, retryDelayMs);
      committed.add(s.target);
    }
  } catch (e) {
    // Roll back: restore originals, remove leftover temp files. Every restore is re-validated
    // against the repo root, and any restore that could not be completed is reported.
    const rootReal = fs.realpathSync(root);
    const unrestored: string[] = [];
    for (const s of staged) {
      try {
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
        if (orig?.kind === "file") fs.writeFileSync(s.target, orig.content, { flag: "wx" });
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

function captureOriginal(target: string): { kind: "missing" } | { kind: "file"; content: Buffer } | { kind: "link"; target: string } {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return { kind: "missing" };
  if (stat.isSymbolicLink()) return { kind: "link", target: fs.readlinkSync(target) };
  return { kind: "file", content: fs.readFileSync(target) };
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
