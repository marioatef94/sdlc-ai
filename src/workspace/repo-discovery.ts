import * as fs from "node:fs";
import * as path from "node:path";
import { assertRepoId } from "../config/scope.js";
import { RepoPathError } from "./repo-binding.js";
import { readBoundedText } from "../utils/filesystem.js";
import {
  canonicalRepoPaths, expandHomePath, inferRepoRegistrationDefaults, prepareRepoRegistrations, validateRepoRegistrationPath,
  type RepoRegistrationInput,
} from "./repo-registration.js";

/**
 * Bounded, read-only discovery of Git repositories to register in a workspace (Task 10).
 * Only the given roots are scanned (never the whole machine); nothing is written or initialized.
 */
export type RepoKind = "git-repo" | "linked-worktree" | "submodule";
export interface DiscoveredRepo {
  path: string;
  kind: RepoKind;
  /** The repository contains a workspace/monorepo marker (npm workspaces, pnpm, nx, turbo, lerna, Cargo, go.work). */
  monorepo: boolean;
  suggestedId: string;
}

const EXCLUDED = new Set(["node_modules", "dist", "build", "out", "coverage", "vendor", "target", "__pycache__", ".git", ".next", ".nuxt", ".cache", ".venv", "venv", ".gradle", ".idea", ".vscode", "Pods", "DerivedData"]);
const MAX_DEPTH = 3;
const MAX_DIRECTORIES = 2000;
const MAX_RESULTS = 200;

/** Bounded, non-following read of a repository-controlled file; a FIFO, symlink, oversized or unreadable file yields undefined. */
function readSmall(file: string, maxBytes: number): string | undefined {
  try { return readBoundedText(file, maxBytes, path.basename(file), { noFollow: true }); } catch { return undefined; }
}

function classify(dir: string): { kind: RepoKind } | undefined {
  const dotGit = path.join(dir, ".git");
  const stat = fs.lstatSync(dotGit, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (stat.isDirectory()) return { kind: "git-repo" };
  if (stat.isFile()) {
    const pointer = readSmall(dotGit, 8192);
    if (pointer === undefined) return undefined;
    const target = /^gitdir:\s*(.+)$/m.exec(pointer)?.[1]?.replaceAll("\\", "/") ?? "";
    if (!target) return undefined;
    return { kind: /\/worktrees\/[^/]+\/?$/.test(target) ? "linked-worktree" : "submodule" };
  }
  return undefined;
}

function isMonorepo(dir: string): boolean {
  for (const marker of ["pnpm-workspace.yaml", "lerna.json", "nx.json", "turbo.json", "go.work", "rush.json"]) if (fs.existsSync(path.join(dir, marker))) return true;
  const pkg = readSmall(path.join(dir, "package.json"), 262144);
  if (pkg !== undefined) { try { if (JSON.parse(pkg)?.workspaces) return true; } catch { /* not a node workspace */ } }
  const cargo = readSmall(path.join(dir, "Cargo.toml"), 65536);
  if (cargo !== undefined && /^\[workspace\]/m.test(cargo)) return true;
  return false;
}

/**
 * Scan each root for Git repositories up to a small depth. A discovered repository is listed
 * and never descended into. Roots may be unrelated locations (siblings, other disks).
 */
export function discoverRepositories(controlRoot: string, extraRoots: readonly string[] = []): DiscoveredRepo[] {
  const control = fs.realpathSync.native(controlRoot);
  const roots = [control, ...extraRoots.map((root) => path.resolve(controlRoot, expandHomePath(root))).filter((root) => fs.existsSync(root) && fs.statSync(root).isDirectory())];
  const found = new Map<string, DiscoveredRepo>();
  let visited = 0;
  const visit = (dir: string, depth: number) => {
    if (visited >= MAX_DIRECTORIES || found.size >= MAX_RESULTS) return;
    visited += 1;
    let real: string;
    try { real = fs.realpathSync.native(dir); } catch { return; }
    const repo = real === control ? undefined : classify(real);
    if (repo) {
      found.set(real, { path: real, kind: repo.kind, monorepo: isMonorepo(real), suggestedId: inferRepoRegistrationDefaults(controlRoot, real).id ?? path.basename(real) });
      return;
    }
    if (depth >= MAX_DEPTH) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(real, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || EXCLUDED.has(entry.name) || /^\.[a-z0-9-]+-(project|local)$/.test(entry.name) || entry.name === ".poimen") continue;
      visit(path.join(real, entry.name), depth + 1);
    }
  };
  for (const root of roots) visit(root, 0);
  return [...found.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Turn chosen paths (discovered and/or typed by hand, anywhere on disk) into registration inputs.
 * Every path is validated, duplicates by path or ID are rejected, and IDs stay stable: the repo's
 * own Poimen identity/package name/folder, never a random value.
 */
export function registrationInputsFromPaths(
  controlRoot: string, project: any, local: any, prior: readonly RepoRegistrationInput[], paths: readonly string[],
): RepoRegistrationInput[] {
  const taken = new Set<string>([...(project.workspace?.repos ?? []).map((r: any) => r.id), ...prior.map((r) => r.id)]);
  const seen = new Set<string>(canonicalRepoPaths(controlRoot, local));
  const results: RepoRegistrationInput[] = [];
  for (const raw of paths.map((value) => expandHomePath(value)).filter(Boolean)) {
    let probe: ReturnType<typeof validateRepoRegistrationPath>;
    try { probe = validateRepoRegistrationPath(controlRoot, raw, [...seen]); } catch (error) {
      if (!(error instanceof RepoPathError)) throw error;
      throw new RepoPathError(error.message.includes(raw) ? error.message : `${error.message} (path: ${raw})`, raw);
    }
    if (seen.has(probe.canonicalPath)) throw new RepoPathError(`Repo path appears more than once: ${raw}`, raw);
    seen.add(probe.canonicalPath);
    const defaults = inferRepoRegistrationDefaults(controlRoot, probe.canonicalPath);
    let id = defaults.id ?? path.basename(probe.canonicalPath);
    try { assertRepoId(id); } catch (error) { throw new RepoPathError(`${error instanceof Error ? error.message : String(error)} (path: ${raw})`, raw); }
    if (taken.has(id)) throw new RepoPathError(`Repo ID "${id}" is already in use (from ${raw}). Register this repo with: poimen repo add --path ${raw} --id <unique-id>`, raw);
    taken.add(id);
    results.push({ path: probe.canonicalPath, id, displayName: defaults.displayName, repoType: "unspecified", knowledgePlacementPolicy: "target-repo", enabled: true });
  }
  // Fail early on anything the shared preparation would reject.
  prepareRepoRegistrations(controlRoot, project, local, [...prior, ...results]);
  return results;
}
