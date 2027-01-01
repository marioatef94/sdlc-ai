import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { NamespaceContext } from "../framework/namespace.js";
import { CliError } from "../types/index.js";
import { readBoundedText, resolveManagedPath } from "../utils/filesystem.js";

export interface Note {
  turn: number;
  paths: string[];
  summary: string;
  verification: string;
  review?: string;
  knowledge?: string;
}

export interface Session {
  agent: string;
  token: string;
  turn: number;
  observedAt?: number;
  ready: boolean;
  finished?: boolean;
  inFlight: string[];
  targets: Record<string, string>;
  reviewed: string[];
  interrupted?: boolean;
  revision: string;
  snapshot: Record<string, string>;
  pending: string[];
  changed: boolean;
  notes: Note[];
  ended?: boolean;
  awaitingPrompt?: boolean;
  review?: string;
}

function git(root: string, args: string[]) {
  return spawnSync("git", ["--no-optional-locks", "-C", root, ...args], {
    encoding: "utf8", timeout: 5000, maxBuffer: 1024 * 1024,
  });
}

function fingerprint(file: string): string {
  const stat = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? [stat.ino, stat.size, stat.mtimeNs, stat.mode].join("/") : "deleted";
}

// Native edits expose their targets even for ignored files absent from Git status.
export function watchTargets(root: string, session: Session, paths: string[]): void {
  const targets = new Map(Object.entries(session.targets));
  for (const file of paths) {
    if (!targets.has(file)) targets.set(file, fingerprint(resolveManagedPath(root, file)));
  }
  session.targets = Object.fromEntries(targets);
}

// Git lists only dirty entries. Include file identity so another edit to an
// already dirty file is visible without copying any source into the journal.
export function snapshot(root: string): Record<string, string> {
  const status = git(root, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]);
  if (status.status !== 0) throw new CliError("Cannot establish a bounded Git working tree baseline.");
  const entries = status.stdout.split("\0").filter(Boolean);
  if (entries.length > 5000) throw new CliError("Too many dirty paths to track. Check ignored build output.");
  return Object.fromEntries(entries.map(entry => {
    const file = entry.slice(3);
    return [file, entry.slice(0, 2) + fingerprint(path.join(root, file))];
  }));
}

export function observe(root: string, session: Session): boolean {
  const current = snapshot(root);
  const paths = new Set([...Object.keys(current), ...Object.keys(session.snapshot)]);
  const changes = [...paths].filter(file => current[file] !== session.snapshot[file]);
  for (const [file, prior] of Object.entries(session.targets)) {
    const updated = fingerprint(resolveManagedPath(root, file));
    if (updated !== prior) changes.push(file);
    session.targets[file] = updated;
  }
  session.pending = [...new Set([...session.pending, ...changes])];
  session.changed ||= changes.length > 0;
  session.snapshot = current;
  return changes.length > 0;
}

const limit = 2 * 1024 * 1024;

export function sessionFile(root: string, ns: NamespaceContext, key: string): string {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new CliError("Invalid iterate session key.");
  const file = resolveManagedPath(root, ns.localDir + "/iterate/" + key + ".json");
  for (const component of [path.join(root, ns.localDir), path.dirname(file), file]) {
    if (fs.lstatSync(component, { throwIfNoEntry: false })?.isSymbolicLink()) throw new CliError("Refusing linked iterate state.");
  }
  return file;
}

export function readSession(file: string): Session | undefined {
  if (!fs.existsSync(file)) return undefined;
  try {
    const state = JSON.parse(readBoundedText(file, limit, "Iterate session"));
    if (typeof state.ready === "boolean" && typeof state.token === "string" && Array.isArray(state.notes) &&
        Array.isArray(state.pending) && Array.isArray(state.inFlight) && state.targets && state.snapshot && Number.isSafeInteger(state.turn)) return state;
  } catch { /* Fall through without exposing journal contents. */ }
  throw new CliError("Iterate state is damaged. Inspect the local session before continuing.");
}

export function saveSession(root: string, file: string, session: Session, previous?: string): void {
  if (git(root, ["check-ignore", "-q", "--", file]).status !== 0) throw new CliError("Iterate state must be Git-ignored and untracked.");
  const serialized = JSON.stringify(session);
  if (Buffer.byteLength(serialized) > limit) throw new CliError("Iterate journal size limit exceeded.");
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + ".lock";
  try { fs.writeFileSync(temp, serialized, { flag: "wx", mode: 0o600 }); }
  catch { throw new CliError("Could not lock Iterate session. Retry or inspect " + temp + " after confirming no writer is active."); }
  try {
    const current = readSession(file);
    if ((current && JSON.stringify(current)) !== previous) throw new CliError("Concurrent iterate update. Retry the operation.");
    fs.renameSync(temp, file);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}
