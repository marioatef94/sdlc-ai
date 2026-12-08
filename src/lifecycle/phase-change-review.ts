import * as fs from "node:fs";
import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import { CliError } from "../types/index.js";

export type PhaseFileChangeType = "ADDED" | "MODIFIED" | "DELETED" | "RENAMED";
export type PhaseChangeAuthorization = "expected" | "unexpected";
export type PhaseChangeResponsibility = "repository" | "lifecycle-artifact" | "project-knowledge" | "local-runtime";

export interface FileIdentity {
  sha256: string;
  size: number;
  kind: "file" | "symlink";
  /** POSIX executable bit of a regular file; absent on Windows and in baselines recorded before it existed. */
  executable?: boolean;
}

export interface SnapshotFile {
  path: string;
  identity: FileIdentity | null;
  dirty_at_start: boolean;
}

export interface RepositorySnapshot {
  repo_id: string;
  files: SnapshotFile[];
}

export interface AuthorizedWrite {
  repo_id: string;
  pattern: string;
  responsibility?: PhaseChangeResponsibility;
  why?: string;
  review_focus?: string;
}

export interface PhaseChangeBaseline {
  execution_id: string;
  phase: string;
  started_at: string;
  repositories: RepositorySnapshot[];
  authorized_writes: AuthorizedWrite[];
}

export interface PhaseFileChange {
  repo_id: string;
  change: PhaseFileChangeType;
  path: string;
  previous_path?: string;
  authorization: PhaseChangeAuthorization;
  responsibility: PhaseChangeResponsibility;
  why: string;
  review_focus: string;
  before: FileIdentity | null;
  after: FileIdentity | null;
}

export interface PhaseChangeReview {
  execution_id: string;
  phase: string;
  status: string;
  started_at: string;
  completed_at: string;
  changes: PhaseFileChange[];
  excluded_preexisting_changes: number;
}

export interface CaptureRepository {
  repo_id: string;
  root: string;
  include_ignored?: string[];
  normalized_runtime_paths?: string[];
  /** In-memory pre-write content for a managed file that does not exist yet (not persisted in the baseline). */
  virtual_files?: Record<string, string>;
}

interface GitResult { status: number | null; stdout: Buffer; stderr: Buffer }

function git(root: string, args: readonly string[]): GitResult {
  const result = spawnSync("git", ["-C", root, ...args], {
    encoding: "buffer", shell: false, timeout: 30_000, maxBuffer: 64 * 1024 * 1024,
  });
  return { status: result.status, stdout: result.stdout ?? Buffer.alloc(0), stderr: result.stderr ?? Buffer.alloc(0) };
}

function normalizeRelative(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\.\//, "");
}

function assertSafeRelative(value: string): string {
  const normalized = normalizeRelative(value);
  if (!normalized || path.isAbsolute(normalized) || normalized.split("/").includes("..") || normalized === ".git" || normalized.startsWith(".git/")) {
    throw new CliError(`Unsafe phase-change path: ${value}`);
  }
  return normalized;
}

/**
 * Git always reports `/`-separated paths, so a backslash in Git output is a literal filename
 * character (legal on POSIX). Never translate it: `docs\\report.md` and `docs/report.md` are
 * distinct files that must keep distinct identities.
 */
function gitPaths(buffer: Buffer): string[] {
  return buffer.toString("utf8").split("\0").filter(Boolean);
}

function assertSafeGitPath(value: string): string {
  if (!value || value.startsWith("/") || value.split("/").includes("..") || value === ".git" || value.startsWith(".git/")) {
    throw new CliError(`Unsafe phase-change path: ${value}`);
  }
  return value;
}

function dirtyPaths(root: string): Set<string> {
  const result = git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  if (result.status !== 0) throw new CliError(`Could not inspect Git state for phase-change capture: ${result.stderr.toString("utf8").trim()}`);
  const entries = gitPaths(result.stdout);
  const paths = new Set<string>();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry.length < 4) continue;
    const status = entry.slice(0, 2);
    paths.add(entry.slice(3));
    if (status.includes("R") || status.includes("C")) {
      const second = entries[++index];
      if (second) paths.add(second);
    }
  }
  return paths;
}

function walkIgnored(root: string, rel: string, paths: Set<string>): void {
  const safe = assertSafeRelative(rel);
  const absolute = path.resolve(root, safe);
  if (!(absolute === path.resolve(root) || absolute.startsWith(`${path.resolve(root)}${path.sep}`)) || !fs.existsSync(absolute)) return;
  const stat = fs.lstatSync(absolute);
  if (stat.isSymbolicLink() || stat.isFile()) { paths.add(safe); return; }
  if (!stat.isDirectory()) return;
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    if (entry.name === ".git") continue;
    walkIgnored(root, `${safe}/${entry.name}`, paths);
  }
}

function identityFromContent(contentInput: Buffer, relativePath: string, normalizedRuntimePaths: Set<string>): FileIdentity {
  let content = contentInput;
  if (normalizedRuntimePaths.has(relativePath)) {
    try {
      const runtime = parseYaml(content.toString("utf8")) as Record<string, unknown>;
      if (runtime && typeof runtime === "object") {
        delete runtime.active_phase_change;
        delete runtime.phase_change_reviews;
        content = Buffer.from(JSON.stringify(runtime));
      }
    } catch {
      // A malformed runtime file remains hashable as raw bytes and will fail validation elsewhere.
    }
  }
  return { sha256: createHash("sha256").update(content).digest("hex"), size: content.length, kind: "file" };
}

function withMode(identity: FileIdentity, stat: fs.Stats): FileIdentity {
  return process.platform === "win32" ? identity : { ...identity, executable: (stat.mode & 0o111) !== 0 };
}

function identityFor(root: string, relativePath: string, normalizedRuntimePaths: Set<string>, virtualFiles: Readonly<Record<string, string>>): FileIdentity | null {
  const absolute = path.resolve(root, relativePath);
  if (!fs.existsSync(absolute)) return virtualFiles[relativePath] === undefined ? null : identityFromContent(Buffer.from(virtualFiles[relativePath]!, "utf8"), relativePath, normalizedRuntimePaths);
  const stat = fs.lstatSync(absolute);
  if (stat.isSymbolicLink()) {
    const target = fs.readlinkSync(absolute);
    return { sha256: createHash("sha256").update(target, "utf8").digest("hex"), size: Buffer.byteLength(target), kind: "symlink" };
  }
  if (!stat.isFile()) return null;
  return withMode(identityFromContent(fs.readFileSync(absolute), relativePath, normalizedRuntimePaths), stat);
}

export function captureRepositorySnapshot(input: CaptureRepository): RepositorySnapshot {
  const root = fs.realpathSync.native(input.root);
  const tracked = git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  if (tracked.status !== 0) throw new CliError(`Could not enumerate repository files for phase-change capture: ${tracked.stderr.toString("utf8").trim()}`);
  const paths = new Set(gitPaths(tracked.stdout).map(assertSafeGitPath));
  for (const rel of input.include_ignored ?? []) walkIgnored(root, rel, paths);
  for (const rel of Object.keys(input.virtual_files ?? {})) paths.add(assertSafeRelative(rel));
  const dirty = dirtyPaths(root);
  const normalizedRuntimePaths = new Set((input.normalized_runtime_paths ?? []).map(normalizeRelative));
  const files = [...paths].sort().map((relativePath) => ({
    path: relativePath,
    identity: identityFor(root, relativePath, normalizedRuntimePaths, input.virtual_files ?? {}),
    dirty_at_start: dirty.has(relativePath),
  }));
  return { repo_id: input.repo_id, files };
}

export function createPhaseChangeBaseline(
  phase: string,
  repositories: CaptureRepository[],
  authorizedWrites: AuthorizedWrite[],
  startedAt: string,
  executionId: string = randomUUID(),
): PhaseChangeBaseline {
  return {
    execution_id: executionId,
    phase,
    started_at: startedAt,
    repositories: repositories.map(captureRepositorySnapshot),
    authorized_writes: authorizedWrites.map((rule) => ({ ...rule, pattern: assertSafeRelative(rule.pattern) })),
  };
}

function sameIdentity(left: FileIdentity | null | undefined, right: FileIdentity | null | undefined): boolean {
  if (!left || !right) return left == null && right == null;
  // The executable bit is compared only when both snapshots recorded it (older baselines did not).
  const modeChanged = left.executable !== undefined && right.executable !== undefined && left.executable !== right.executable;
  return left.sha256 === right.sha256 && left.size === right.size && left.kind === right.kind && !modeChanged;
}

function globMatches(pattern: string, value: string): boolean {
  let regex = "^";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index]!;
    if (char === "*" && pattern[index + 1] === "*") { regex += ".*"; index += 1; }
    else if (char === "*") regex += "[^/]*";
    else if (char === "?") regex += "[^/]";
    else regex += char.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  }
  return new RegExp(`${regex}$`).test(value);
}

function responsibilityFor(pathname: string): PhaseChangeResponsibility {
  if (pathname.startsWith(".poimen-local/") || pathname.includes("/evidence/") || pathname.includes("/raw/")) return "local-runtime";
  if (pathname.startsWith(".poimen-project/knowledge/") || pathname.startsWith("knowledge/")) return "project-knowledge";
  if (/\/(requirements|analysis|clarification|plan|tasks|implementation|testing|review)\.md$/.test(`/${pathname}`) || pathname.endsWith("/manifest.yaml")) return "lifecycle-artifact";
  return "repository";
}

function ruleFor(repoId: string, pathname: string, rules: AuthorizedWrite[]): AuthorizedWrite | undefined {
  const runtimePath = pathname.replace(/\/context-telemetry\.jsonl$/, "/runtime.yaml");
  return rules.find((candidate) => candidate.repo_id === repoId && globMatches(candidate.pattern, pathname))
    // An older baseline may have captured the runtime rule before telemetry had its own rule.
    ?? (runtimePath !== pathname && rules.some(rule => rule.repo_id === repoId && rule.pattern === runtimePath && rule.responsibility === "local-runtime")
      ? { repo_id: repoId, pattern: pathname, responsibility: "local-runtime", why: "Written by poimen context resolve", review_focus: "Machine-local telemetry only" }
      : undefined);
}

function classifyChange(change: Omit<PhaseFileChange, "authorization" | "responsibility" | "why" | "review_focus">, rules: AuthorizedWrite[]): PhaseFileChange {
  const destinationRule = ruleFor(change.repo_id, change.path, rules);
  // A rename removes its source path: both sides must be authorized, or the removal of an
  // unauthorized file would be hidden behind an authorized destination.
  const sourceAuthorized = change.change !== "RENAMED" || !change.previous_path || Boolean(ruleFor(change.repo_id, change.previous_path, rules));
  const rule = sourceAuthorized ? destinationRule : undefined;
  const responsibility = rule?.responsibility ?? responsibilityFor(change.path);
  return {
    ...change,
    authorization: rule ? "expected" : "unexpected",
    responsibility,
    why: rule?.why ?? (rule ? "Authorized phase output"
      : destinationRule && !sourceAuthorized ? `Rename source ${change.previous_path} is not covered by the phase's authorized write set`
      : "Not covered by the phase's authorized write set or approved scope"),
    review_focus: rule?.review_focus ?? (rule ? "Confirm the intended phase result" : "Scope authorization and unintended side effects"),
  };
}

function rawChanges(baseline: RepositorySnapshot, end: RepositorySnapshot): Array<Omit<PhaseFileChange, "authorization" | "responsibility" | "why" | "review_focus">> {
  const before = new Map(baseline.files.map((file) => [file.path, file.identity]));
  const after = new Map(end.files.map((file) => [file.path, file.identity]));
  const deleted: Array<{ path: string; identity: FileIdentity }> = [];
  const added: Array<{ path: string; identity: FileIdentity }> = [];
  const modified: Array<Omit<PhaseFileChange, "authorization" | "responsibility" | "why" | "review_focus">> = [];
  for (const pathname of new Set([...before.keys(), ...after.keys()])) {
    const oldIdentity = before.get(pathname) ?? null;
    const newIdentity = after.get(pathname) ?? null;
    if (sameIdentity(oldIdentity, newIdentity)) continue;
    if (!oldIdentity && newIdentity) added.push({ path: pathname, identity: newIdentity });
    else if (oldIdentity && !newIdentity) deleted.push({ path: pathname, identity: oldIdentity });
    else modified.push({ repo_id: baseline.repo_id, change: "MODIFIED", path: pathname, before: oldIdentity, after: newIdentity });
  }
  const pairedAdded = new Set<string>();
  const pairedDeleted = new Set<string>();
  const renames: typeof modified = [];
  const deletedByHash = new Map<string, typeof deleted>();
  const addedByHash = new Map<string, typeof added>();
  for (const item of deleted) deletedByHash.set(item.identity.sha256, [...(deletedByHash.get(item.identity.sha256) ?? []), item]);
  for (const item of added) addedByHash.set(item.identity.sha256, [...(addedByHash.get(item.identity.sha256) ?? []), item]);
  for (const [hash, oldItems] of deletedByHash) {
    const newItems = addedByHash.get(hash) ?? [];
    if (oldItems.length !== 1 || newItems.length !== 1) continue;
    const oldItem = oldItems[0]!; const newItem = newItems[0]!;
    if (!sameIdentity(oldItem.identity, newItem.identity)) continue;
    pairedDeleted.add(oldItem.path); pairedAdded.add(newItem.path);
    renames.push({ repo_id: baseline.repo_id, change: "RENAMED", path: newItem.path, previous_path: oldItem.path, before: oldItem.identity, after: newItem.identity });
  }
  return [
    ...modified,
    ...renames,
    ...added.filter((item) => !pairedAdded.has(item.path)).map((item) => ({ repo_id: baseline.repo_id, change: "ADDED" as const, path: item.path, before: null, after: item.identity })),
    ...deleted.filter((item) => !pairedDeleted.has(item.path)).map((item) => ({ repo_id: baseline.repo_id, change: "DELETED" as const, path: item.path, before: item.identity, after: null })),
  ].sort((left, right) => left.path.localeCompare(right.path));
}

export function completePhaseChangeReview(
  baseline: PhaseChangeBaseline,
  repositories: CaptureRepository[],
  status: string,
  completedAt: string,
): PhaseChangeReview {
  const endByRepo = new Map(repositories.map((repo) => [repo.repo_id, captureRepositorySnapshot(repo)]));
  const changes: PhaseFileChange[] = [];
  let excluded = 0;
  for (const before of baseline.repositories) {
    const end = endByRepo.get(before.repo_id);
    if (!end) throw new CliError(`Phase-change completion is missing repository "${before.repo_id}".`);
    const endFiles = new Map(end.files.map((file) => [file.path, file.identity]));
    for (const file of before.files) if (file.dirty_at_start && sameIdentity(file.identity, endFiles.get(file.path))) excluded += 1;
    changes.push(...rawChanges(before, end).map((change) => classifyChange(change, baseline.authorized_writes)));
  }
  return {
    execution_id: baseline.execution_id,
    phase: baseline.phase,
    status,
    started_at: baseline.started_at,
    completed_at: completedAt,
    changes,
    excluded_preexisting_changes: excluded,
  };
}

export function aggregateTaskChanges(reviews: readonly PhaseChangeReview[]): PhaseFileChange[] {
  const paths = new Map<string, { repo_id: string; path: string; before: FileIdentity | null; after: FileIdentity | null; latest: PhaseFileChange }>();
  for (const review of reviews) for (const change of review.changes) {
    if (change.change === "RENAMED" && change.previous_path) {
      const oldKey = `${change.repo_id}\0${change.previous_path}`;
      const newKey = `${change.repo_id}\0${change.path}`;
      const old = paths.get(oldKey);
      paths.set(oldKey, { repo_id: change.repo_id, path: change.previous_path, before: old?.before ?? change.before, after: null, latest: change });
      const destination = paths.get(newKey);
      paths.set(newKey, { repo_id: change.repo_id, path: change.path, before: destination?.before ?? null, after: change.after, latest: change });
    } else {
      const key = `${change.repo_id}\0${change.path}`;
      const existing = paths.get(key);
      paths.set(key, { repo_id: change.repo_id, path: change.path, before: existing?.before ?? change.before, after: change.after, latest: change });
    }
  }
  const byRepo = new Map<string, { before: RepositorySnapshot; end: RepositorySnapshot }>();
  for (const item of paths.values()) {
    const pair = byRepo.get(item.repo_id) ?? { before: { repo_id: item.repo_id, files: [] }, end: { repo_id: item.repo_id, files: [] } };
    pair.before.files.push({ path: item.path, identity: item.before, dirty_at_start: false });
    pair.end.files.push({ path: item.path, identity: item.after, dirty_at_start: false });
    byRepo.set(item.repo_id, pair);
  }
  const changes: PhaseFileChange[] = [];
  for (const pair of byRepo.values()) for (const raw of rawChanges(pair.before, pair.end)) {
    const latest = paths.get(`${raw.repo_id}\0${raw.path}`)?.latest;
    changes.push(latest ? { ...latest, ...raw } : classifyChange(raw, []));
  }
  return changes;
}
