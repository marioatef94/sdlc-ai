import * as fs from "node:fs";
import * as path from "node:path";
import { CliError } from "../types/index.js";

/**
 * Filesystem safety boundary. All managed writes go through applyStaged():
 * plan → validate → stage sibling temp files → atomic rename, with rollback.
 * Never follows a symlink outside the repository root; rejects traversal.
 */

export function readTextIfExists(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}

/** Resolve a repo-relative managed path; reject traversal and out-of-root symlinks. */
export function resolveManagedPath(root: string, relPath: string): string {
  if (path.isAbsolute(relPath) || relPath.split(/[\\/]/).includes("..")) {
    throw new CliError(`Refusing unsafe managed path: ${relPath}`);
  }
  const abs = path.resolve(root, relPath);
  const rootReal = fs.realpathSync(root);
  if (!abs.startsWith(path.resolve(rootReal) + path.sep) && abs !== rootReal) {
    throw new CliError(`Managed path escapes repository root: ${relPath}`);
  }
  // Walk existing ancestors; if any resolves (via symlink) outside root, refuse.
  let dir = path.dirname(abs);
  while (dir.length >= rootReal.length && fs.existsSync(dir)) {
    const real = fs.realpathSync(dir);
    if (!(real === rootReal || real.startsWith(rootReal + path.sep))) {
      throw new CliError(`Refusing to write through a symlink outside the repository: ${relPath}`);
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return abs;
}

export interface StagedWrite {
  relPath: string;
  content: string;
}

/**
 * Two-phase, rollback-safe apply. Stages every file as a sibling temp file,
 * then renames all into place; on any failure restores prior content.
 */
export function applyStaged(root: string, writes: StagedWrite[]): void {
  const staged: Array<{ target: string; tmp: string }> = [];
  const originals = new Map<string, string | undefined>();
  try {
    for (const w of writes) {
      const target = resolveManagedPath(root, w.relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const tmp = `${target}.poimen-tmp-${process.pid}`;
      fs.writeFileSync(tmp, w.content, "utf8");
      originals.set(target, readTextIfExists(target));
      staged.push({ target, tmp });
    }
    for (const s of staged) {
      fs.renameSync(s.tmp, s.target); // same directory → same volume → atomic where supported
    }
  } catch (e) {
    // Roll back: restore originals, remove leftover temp files.
    for (const s of staged) {
      try {
        if (fs.existsSync(s.tmp)) fs.rmSync(s.tmp);
      } catch {
        /* best-effort temp cleanup; original restore below is what matters */
      }
      const orig = originals.get(s.target);
      try {
        if (orig === undefined) {
          if (fs.existsSync(s.target)) fs.rmSync(s.target);
        } else {
          fs.writeFileSync(s.target, orig, "utf8");
        }
      } catch {
        /* keep first error primary */
      }
    }
    throw e instanceof CliError ? e : new CliError(`Apply failed and was rolled back: ${String(e)}`);
  }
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
