import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { CliError } from "../types/index.js";

/**
 * Filesystem safety boundary. All managed writes go through applyStaged():
 * plan → validate → stage sibling temp files → atomic rename, with rollback.
 * Never follows a symlink outside the repo root; rejects traversal.
 */

/** Read repository-controlled text with an upper bound so a hostile file cannot exhaust memory (SEC-11). */
export function readBoundedText(file: string, maxBytes: number, label: string): string {
  const size = fs.statSync(file).size;
  if (size > maxBytes) throw new CliError(`${label} is too large (${size} bytes; limit ${maxBytes}). No files were changed.`);
  return fs.readFileSync(file, "utf8");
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
  if (options.append) fs.appendFileSync(abs, content, { mode: options.mode });
  else fs.writeFileSync(abs, content, { mode: options.mode });
}

export interface StagedWrite {
  relPath: string;
  content: string;
  /**
   * Permission bits for a file this write creates (e.g. 0o600 for private machine-local
   * state). An existing file always keeps its own mode, so a replacement never broadens it.
   */
  mode?: number;
}

type OriginalState = { kind: "missing" } | { kind: "file"; content: Buffer; mode: number } | { kind: "link"; target: string };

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
      if (!originals.has(target)) originals.set(target, captureOriginal(target));
      const original = originals.get(target)!;
      const tmp = `${target}.poimen-tmp-${process.pid}-${randomUUID()}`;
      // Replacement keeps the existing file's permissions (R12): a private 0600 file must
      // not come back 0644 merely because the umask applied to the fresh temp file.
      writeWithMode(tmp, w.content, original.kind === "file" ? original.mode : w.mode);
      staged.push({ target, tmp });
    }
    for (const s of staged) {
      renameWithRetry(s.tmp, s.target, renameSync, retryCount, retryDelayMs);
      committed.add(s.target);
    }
  } catch (e) {
    // Roll back: restore originals, remove leftover temp files.
    for (const s of staged) {
      try {
        if (fs.existsSync(s.tmp)) fs.rmSync(s.tmp);
      } catch {
        /* best-effort temp cleanup; original restore below is what matters */
      }
      // Only restore targets whose rename actually happened; untouched targets keep their
      // current state (including symlinks, which must never be written through).
      if (!committed.has(s.target)) continue;
      committed.delete(s.target);
      const orig = originals.get(s.target);
      try {
        if (fs.lstatSync(s.target, { throwIfNoEntry: false })) fs.rmSync(s.target);
        if (orig?.kind === "file") writeWithMode(s.target, orig.content, orig.mode);
        else if (orig?.kind === "link") fs.symlinkSync(orig.target, s.target);
      } catch {
        /* keep first error primary */
      }
    }
    throw e instanceof CliError ? e : new CliError(`Apply failed and was rolled back: ${String(e)}`);
  }
}

function captureOriginal(target: string): OriginalState {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return { kind: "missing" };
  if (stat.isSymbolicLink()) return { kind: "link", target: fs.readlinkSync(target) };
  return { kind: "file", content: fs.readFileSync(target), mode: stat.mode & 0o777 };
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
