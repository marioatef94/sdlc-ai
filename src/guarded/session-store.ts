import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { repositoryDirectory } from "./publication.js";
import type { SessionChange, SessionStatus } from "./session-types.js";

export interface Snapshot {
  id: string;
  label: string;
  files: SessionChange[];
  policyRevision: string;
}

export interface Milestone {
  id: string;
  changes: SessionChange[];
  digest: string;
  published?: { branch: string; commit: string; digest: string };
  prepared?: { branch: string; commit: string; digest: string; base: string };
}

export interface RecordState {
  session: string;
  owner: string;
  generation: number;
  revision: number;
  phase: SessionStatus["phase"];
  intent: string;
  scope: string[];
  ref: string;
  base: string;
  policyRevision?: string;
  history: Snapshot[];
  milestones: Milestone[];
}

export function digest(data: unknown): string {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

export interface Store {
  all(): RecordState[];
  get(id: string): RecordState;
  save(state: RecordState, recovery?: boolean): void;
  flush(): void;
}

function inside(root: string, location: string): boolean {
  const rel = relative(root, location);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}

function privateStorage(root: string, storage: string): string {
  let ancestor = resolve(storage);
  while (!existsSync(ancestor) && dirname(ancestor) !== ancestor) ancestor = dirname(ancestor);
  if (inside(root, storage) || inside(root, resolve(realpathSync.native(ancestor), relative(ancestor, storage)))) {
    throw new Error("Session storage must be outside the repository.");
  }
  mkdirSync(storage, { recursive: true, mode: 0o700 });
  const directory = realpathSync.native(storage);
  if (inside(root, directory) || lstatSync(storage).isSymbolicLink()) throw new Error("Unsafe session directory.");
  const file = join(directory, "sessions.sqlite");
  for (const location of [directory, file, file + "-journal", file + "-wal", file + "-shm"]) {
    const stat = lstatSync(location, { throwIfNoEntry: false });
    if (!stat) continue;
    if ((location === directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) ||
      (process.getuid && (stat.uid !== process.getuid() || (location === directory && (stat.mode & 0o077))))) {
      throw new Error("Session storage must be private and owned by the current user.");
    }
  }
  return file;
}

export function transaction<T>(root: string, storage: string, operation: (store: Store) => T): T {
  root = realpathSync.native(root);
  const gitDir = repositoryDirectory(root);
  const { dev, ino } = statSync(gitDir, { bigint: true });
  const key = digest([root, gitDir, dev.toString(), ino.toString()]);
  // Load SQLite only for Guarded commands, including on Node 22 where it is experimental.
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
  const db = new DatabaseSync(privateStorage(root, storage));
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE");
    db.exec("CREATE TABLE IF NOT EXISTS sessions(repo TEXT, id TEXT, data TEXT NOT NULL, PRIMARY KEY(repo,id))");
    const parse = (row: { data?: unknown }): RecordState => {
      const state: RecordState = JSON.parse(String(row.data));
      for (const [index, snapshot] of state.history.entries()) {
        if (snapshot.files === null) snapshot.files = state.history[index - 1]!.files;
      }
      return state;
    };
    const result = operation({
      all: () => db.prepare("SELECT data FROM sessions WHERE repo=? ORDER BY rowid DESC").all(key).map(parse),
      get: id => {
        const row = db.prepare("SELECT data FROM sessions WHERE repo=? AND id=?").get(key, id);
        if (!row) throw new Error("Unknown session for this repository.");
        return parse(row);
      },
      save: (state, recovery = false) => {
        // Keep headroom for undo, archive, policy recovery and publication
        // after the normal draft budget is full. Never truncate old evidence.
        let serialized = JSON.stringify(state);
        // Older sessions copied the entire overlay on each policy change.
        // At the recovery cap, encode identical consecutive overlays as a
        // reference to the preceding one, retaining every checkpoint and ID.
        if (recovery && Buffer.byteLength(serialized) > 24 * 1024 * 1024) {
          let previous: string | undefined;
          const history = state.history.map(snapshot => {
            const hash = digest(snapshot.files);
            const duplicate = previous === hash;
            previous = hash;
            return duplicate ? { ...snapshot, files: null } : snapshot;
          });
          serialized = JSON.stringify({ ...state, history });
        }
        if (Buffer.byteLength(serialized) > (recovery ? 24 : 16) * 1024 * 1024) {
          throw new Error("Session history size limit reached. Undo pending changes or archive this session.");
        }
        db.prepare("INSERT INTO sessions VALUES(?,?,?) ON CONFLICT(repo,id) DO UPDATE SET data=excluded.data")
          .run(key, state.session, serialized);
      },
      flush: () => db.exec("COMMIT; BEGIN IMMEDIATE"),
    });
    db.exec("COMMIT");
    return result;
  } finally {
    // Closing an uncommitted database rolls back even after an interrupted writer.
    db.close();
  }
}
