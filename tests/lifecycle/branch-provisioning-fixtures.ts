import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach } from "../test-api.js";

export const roots: string[] = [];
afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true });
});

export function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", shell: false });
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(" ")} failed`);
  return result.stdout.trim();
}

export function repo(name: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `poimen branch ${name} `));
  roots.push(root);
  git(root, "init", "-q", "-b", "master");
  git(root, "config", "user.email", "poimen@example.invalid");
  git(root, "config", "user.name", "Poimen Test");
  // Recovery assertions are byte-exact and must not inherit a Windows runner's
  // global checkout conversion policy.
  git(root, "config", "core.autocrlf", "false");
  git(root, "config", "core.eol", "lf");
  fs.writeFileSync(path.join(root, ".gitignore"), ".poimen-local/\n");
  fs.writeFileSync(path.join(root, "README.md"), `${name}\n`);
  fs.writeFileSync(path.join(root, "tracked.txt"), "base\n");
  git(root, "add", ".gitignore", "README.md", "tracked.txt");
  git(root, "commit", "-q", "-m", "initial");
  return root;
}

export function options(root: string, resolutions: Record<string, "carry" | "stage-and-carry" | "manual-clean"> = {}) {
  return {
    taskId: "TASK-42",
    resolutions,
  } as const;
}

export function state(root: string) {
  const status = git(root, "status", "--porcelain=v1", "--untracked-files=normal");
  const untracked = status.split(/\r?\n/).filter((line) => line.startsWith("?? ")).map((line) => line.slice(3));
  return {
    branch: git(root, "branch", "--show-current"),
    head: git(root, "rev-parse", "HEAD"),
    status,
    staged: git(root, "diff", "--cached", "--binary"),
    unstaged: git(root, "diff", "--binary"),
    untracked: Object.fromEntries(untracked.map((file) => [file, fs.readFileSync(path.join(root, file), "utf8")])),
  };
}
