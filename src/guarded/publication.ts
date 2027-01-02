import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { SessionChange } from "./session-types.js";

// Git for Windows recognizes /dev/null itself. Node's Windows device
// path is not a portable Git configuration path.
export function guardedGitEnvironment() {
  const { PATH, SystemRoot, PATHEXT, USERPROFILE, HOME, TEMP, TMP, WINDIR } = process.env;
  return {
    PATH, SystemRoot,
    ...(process.platform === "win32" && { PATHEXT, USERPROFILE, HOME: HOME || USERPROFILE, TEMP, TMP, WINDIR }),
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_ATTR_NOSYSTEM: "1",
    GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "", GIT_OPTIONAL_LOCKS: "0",
    LC_ALL: "C",
  };
}

function failureReason(error: Error | undefined, status: number | null, stderr: Buffer | null) {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code && /^[A-Z0-9_]{1,24}$/.test(code)) return code;
  const message = stderr?.subarray(0, 2048).toString() ?? "";
  const reason = /dubious ownership/i.test(message) ? "ownership"
    : /not a git repository/i.test(message) ? "not-repository"
    : /config file|bad config|configuration file/i.test(message) ? "config"
    : /permission denied|access is denied/i.test(message) ? "permission"
    : /cannot lock ref/i.test(message) ? "ref-lock"
    : /unknown revision|bad object|not a valid object/i.test(message) ? "object"
    : "git";
  return reason + ":" + (status ?? "interrupted");
}

// Never run a checkout, a content filter, a signing tool, a hook or a lazy fetch.
// Do not inherit Git's directory, index, configuration or transport overrides.
function git(root: string, args: string[], input?: string, index?: string, missing = false): string {
  const result = spawnSync("git", [
    "--no-pager", "--literal-pathspecs", "--no-replace-objects",
    "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false",
    "-c", "core.splitIndex=false", "-c", "core.sparseCheckout=false",
    "-c", "commit.gpgSign=false", "-c", "maintenance.auto=false",
    "-c", "user.name=Poimen", "-c", "user.email=poimen@localhost", ...args,
  ], {
    cwd: root, input, timeout: 15000, maxBuffer: 8 * 1024 * 1024,
    env: {
      ...guardedGitEnvironment(),
      ...(index ? { GIT_INDEX_FILE: index } : {}),
    },
  });
  if (missing && result.status === 1) return "";
  if (result.status !== 0) {
    const reason = failureReason(result.error, result.status, result.stderr);
    throw new Error("Guarded Git " + args[0] + " failed (" + reason + "). Check the repository, branch and available local objects.");
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(result.stdout);
}

export function repositoryDirectory(root: string): string {
  if (realpathSync.native(git(root, ["rev-parse", "--show-toplevel"]).trimEnd()) !== realpathSync.native(root)) {
    throw new Error("Guarded sessions require the repository root.");
  }
  return realpathSync.native(git(root, ["rev-parse", "--absolute-git-dir"]).trimEnd());
}

export function defaultRef(root: string, branch?: string): string {
  if (branch) {
    git(root, ["check-ref-format", "refs/heads/" + branch]);
    return "refs/heads/" + branch;
  }
  const ref = git(root, ["symbolic-ref", "-q", "refs/remotes/origin/HEAD"], undefined, undefined, true).trim();
  if (ref.startsWith("refs/remotes/origin/")) return ref;
  if (git(root, ["remote"]).trim()) throw new Error("Default branch is unknown. Select a local base branch explicitly.");
  const local = git(root, ["symbolic-ref", "HEAD"]).trim();
  if (!local.startsWith("refs/heads/")) throw new Error("Select a local branch.");
  return local;
}

export function tip(root: string, ref: string): string {
  return git(root, ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]).trim();
}

export function checkPath(path: string): void {
  if (!path || /[\\:\x00-\x1f\x7f]/.test(path) || path.split("/").some(
    part => !part || /[. ]$/.test(part) || /^\.git$/i.test(part)
  )) throw new Error("Unsafe session path.");
}

interface Entry { mode: string; oid: string }

function entry(root: string, base: string, path: string): Entry | undefined {
  checkPath(path);
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(base)) throw new Error("Invalid base.");
  const line = git(root, ["ls-tree", "-z", base, "--", path]);
  if (!line) return undefined;
  const match = /^(100644|100755) blob ([a-f0-9]+)\t/.exec(line);
  if (!match || line.slice(match[0].length) !== path + "\0") throw new Error("Only regular tracked files can be changed.");
  return { mode: match[1]!, oid: match[2]! };
}

export function readBaseFile(root: string, base: string, path: string): string | null {
  const file = entry(root, base, path);
  if (!file) return null;
  const text = git(root, ["cat-file", "blob", file.oid]);
  if (text.includes("\0")) throw new Error("Binary files cannot be proposed.");
  return text;
}

export function checkParents(root: string, base: string, path: string): void {
  const parts = path.split("/");
  for (let i = 1; i < parts.length; i++) {
    const line = git(root, ["ls-tree", "-z", base, "--", parts.slice(0, i).join("/")]);
    if (line && !line.startsWith("040000 tree ")) throw new Error("Path crosses a link, file or submodule.");
  }
}

// Compare the spelling of each path component, including directories, links
// and submodules. Git's literal lookup alone misses case and Unicode aliases.
export function checkAliases(root: string, base: string, paths: string[]): void {
  const folded = (path: string) => path.normalize("NFC").toUpperCase().toLowerCase().normalize("NFC");
  const spellings = new Map<string, string>();
  const files = new Set(paths);
  for (const path of paths) {
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const name = parts.slice(0, i).join("/");
      if (name !== path && files.has(name)) throw new Error("Proposed paths overlap.");
      const key = folded(name);
      if (spellings.has(key) && spellings.get(key) !== name) throw new Error("Ambiguous proposed path aliases.");
      spellings.set(key, name);
    }
  }
  for (const name of git(root, ["ls-tree", "-rtz", "--name-only", base]).split("\0")) {
    const spelling = spellings.get(folded(name));
    if (spelling && name !== spelling) throw new Error("A proposed path aliases an existing Git path.");
  }
}

/** Compare raw index entries without asking Git to inspect working files or run clean filters. */
export function indexState(root: string, head: string, path: string) {
  const original = entry(root, head, path);
  const staged = git(root, ["ls-files", "--stage", "-z", "--", path]);
  const expected = original ? original.mode + " " + original.oid + " 0\t" + path + "\0" : "";
  return { staged: staged !== expected, executable: original?.mode === "100755" };
}

export function sameEntry(root: string, a: string, b: string, path: string): boolean {
  const left = entry(root, a, path);
  const right = entry(root, b, path);
  return left?.mode === right?.mode && left?.oid === right?.oid;
}

/** Prepare objects without changing any reference. The actual delta must match the reviewed paths. */
export function prepareCommit(root: string, storage: string, base: string, changes: SessionChange[], id: string): string {
  const dir = mkdtempSync(join(storage, "index-"));
  const index = join(dir, "index");
  try {
    git(root, ["read-tree", base], undefined, index);
    let input = "";
    for (const { path, content } of changes) {
      const file = entry(root, base, path);
      const mode = content === null ? "0" : file?.mode ?? "100644";
      const oid = content === null ? "0".repeat(base.length)
        : git(root, ["hash-object", "-w", "--no-filters", "--stdin"], content, index).trim();
      input += mode + " " + oid + "\t" + path + "\0";
    }
    git(root, ["update-index", "-z", "--index-info"], input, index);
    const tree = git(root, ["write-tree"], undefined, index).trim();
    const paths = git(root, ["diff-tree", "-r", "-z", "--no-renames", "--name-only", base, tree], undefined, index)
      .split("\0").filter(Boolean).sort();
    if (JSON.stringify(paths) !== JSON.stringify(changes.map(change => change.path).sort())) {
      throw new Error("Publication would change additional or unexpected paths.");
    }
    return git(root, ["commit-tree", tree, "-p", base, "-m", "Poimen milestone " + id], undefined, index).trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function createReviewRef(root: string, ref: string, base: string, branch: string, commit: string): void {
  if (publishedTip(root, branch)) throw new Error("Review branch already exists.");
  git(root, ["update-ref", "--no-deref", "--stdin"],
    "start\nverify " + ref + " " + base + "\ncreate refs/heads/" + branch + " " + commit + "\nprepare\ncommit\n");
}

export function publishedTip(root: string, branch: string): string {
  const ref = "refs/heads/" + branch;
  // Even a dangling symbolic ref occupies the intended branch name. It is
  // never proof that our own direct, create-only transaction succeeded.
  const target = git(root, ["symbolic-ref", "--no-recurse", "-q", ref], undefined, undefined, true).trim();
  return target ? "ref: " + target : git(root, ["rev-parse", "--verify", "-q", ref], undefined, undefined, true).trim();
}

export function listBasePaths(root: string, base: string): string[] {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(base)) throw new Error("Invalid base.");
  return git(root, ["ls-tree", "-rz", base]).split("\0")
    .filter(row => /^100(644|755) blob /.test(row))
    .map(row => row.slice(row.indexOf("\t") + 1));
}
