import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { CliError } from "../types/index.js";

export type RepoLocalState = "unbound" | "missing" | "unreadable" | "not-git" | "available";

export interface RepoProbe {
  state: RepoLocalState;
  canonicalPath?: string;
  gitBranch?: string;
  gitStatus?: string[];
  inventory?: string[];
  reason?: string;
}

function comparable(value: string): string {
  const normalized = path.normalize(value);
  return process.platform === "win32" ? normalized.toLocaleLowerCase("en-US") : normalized;
}

/** A repository path the person typed is unusable; entering another path can fix it. */
export class RepoPathError extends CliError {
  constructor(message: string, readonly repoPath?: string) { super(message); }
}

export function sameCanonicalPath(left: string, right: string): boolean {
  return comparable(left) === comparable(right);
}

export function probeRepo(controlRoot: string, configuredPath?: string): RepoProbe {
  if (!configuredPath) return { state: "unbound" };
  const resolved = path.resolve(controlRoot, configuredPath);
  if (!fs.existsSync(resolved)) return { state: "missing", canonicalPath: resolved, reason: "configured path does not exist" };
  let canonicalPath: string;
  let stat: fs.Stats;
  try { canonicalPath = fs.realpathSync.native(resolved); stat = fs.statSync(canonicalPath); }
  catch (error) { return { state: "unreadable", canonicalPath: resolved, reason: error instanceof Error ? error.message : String(error) }; }
  if (!stat.isDirectory()) return { state: "unreadable", canonicalPath, reason: "configured path is not a directory" };
  let inventory: string[];
  try { inventory = fs.readdirSync(canonicalPath, { withFileTypes: true }).map((entry) => `${entry.isDirectory() ? "directory" : "file"}:${entry.name}`).sort(); }
  catch (error) { return { state: "unreadable", canonicalPath, reason: error instanceof Error ? error.message : String(error) }; }
  const result = spawnSync("git", ["-C", canonicalPath, "status", "--short", "--branch", "--untracked-files=normal"], { encoding: "utf8", shell: false, timeout: 10_000 });
  if (result.status !== 0) return { state: "not-git", canonicalPath, inventory, reason: (result.stderr || "not a supported Git worktree").trim() };
  const lines = result.stdout.split(/\r?\n/).filter(Boolean);
  return { state: "available", canonicalPath, inventory, gitBranch: lines[0]?.replace(/^##\s*/, "") ?? "unknown", gitStatus: lines.slice(1) };
}

export function assertBindableRepo(controlRoot: string, configuredPath: string, existingCanonicalPaths: string[]): RepoProbe & { state: "available"; canonicalPath: string } {
  const resolved = path.resolve(controlRoot, configuredPath);
  const controlCanonical = fs.realpathSync.native(controlRoot);
  if (fs.existsSync(resolved)) {
    try { if (sameCanonicalPath(fs.realpathSync.native(resolved), controlCanonical)) throw new RepoPathError("The control repo cannot be registered as an external source repo."); }
    catch (error) { if (error instanceof CliError) throw error; }
  }
  const probe = probeRepo(controlRoot, configuredPath);
  if (probe.state !== "available" || !probe.canonicalPath) throw new RepoPathError(`Repo path is ${probe.state}: ${probe.reason ?? configuredPath}.`);
  if (existingCanonicalPaths.some((candidate) => sameCanonicalPath(candidate, probe.canonicalPath!))) throw new RepoPathError("Another repo ID is already bound to this canonical Git repo.");
  return probe as RepoProbe & { state: "available"; canonicalPath: string };
}
