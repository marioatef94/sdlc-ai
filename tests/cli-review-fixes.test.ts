import { afterEach, describe, expect, it } from "./test-api.js";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, makeDeps, makeRepo } from "./helpers.js";
import { collectDiscoveredRegistrations, collectRepoRegistration, repoPathListPrompts, type RepoRegistrationPrompts } from "../src/ui/repo-prompts.js";
import { splitRepoPathList } from "../src/workspace/repo-registration.js";
import { readBoundedYaml } from "../src/utils/yaml-files.js";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "cli.js");
const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });
const run = (args: string[], cwd: string, env: Record<string, string> = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", timeout: 30_000, env: { ...process.env, ...env } });
const repoDir = () => { const r = makeRepo(); dirs.push(r); return r; };

describe("review fixes: CLI text and options", () => {
  it("F-14: the root help points non-interactive configuration at config --agent --yes", () => {
    const help = run(["--help"], os.tmpdir()).stdout;
    expect(help).not.toContain('flags in "setup --help"');
    expect(help).toContain("poimen config --agent <id> --yes");
  });

  it("F-13: the root help adopt example runs without a terminal", () => {
    const help = run(["--help"], os.tmpdir()).stdout;
    expect(help).toContain("poimen knowledge adopt --mode index --dry-run");
    const repo = repoDir();
    expect(run(["config", "--agent", "codex", "--repo-id", "adopt-fixture", "--yes"], repo).status).toBe(0);
    fs.mkdirSync(path.join(repo, "docs")); fs.writeFileSync(path.join(repo, "docs/a.md"), "# A\n");
    expect(run(["knowledge", "adopt", "--mode", "index", "--dry-run"], repo).status).toBe(0);
    expect(run(["knowledge", "adopt", "--mode", "enrich", "--dry-run"], repo).stderr).toContain("not implemented");
    expect(run(["knowledge", "adopt", "--help"], repo).stdout).not.toMatch(/enrich/i);
  });

  it("F-16: task branch and phase commands name the path binding --repo-path; --repo stays as a deprecated alias", () => {
    for (const args of [["task", "branch", "--help"], ["context", "phase-start", "--help"], ["context", "phase-end", "--help"]]) {
      const help = run(args, os.tmpdir()).stdout;
      expect(help).toContain("--repo-path <repo-id=path>");
      expect(help).toContain("deprecated alias of --repo-path");
    }
    const repo = repoDir();
    expect(run(["config", "--agent", "codex", "--repo-id", "phase-fixture", "--yes"], repo).status).toBe(0);
    for (const flag of ["--repo-path", "--repo"]) {
      const res = run(["context", "phase-start", "--task", "t1", "--phase", "requirements", flag, "badvalue"], repo);
      expect(res.stderr).toContain("Invalid --repo-path value");
    }
    expect(run(["knowledge", "refresh", "--help"], os.tmpdir()).stdout).toContain("--dry-run");
  });

  it("F-16: the --dir error says what is actually wrong", () => {
    const repo = repoDir();
    expect(run(["config", "--agent", "codex", "--repo-id", "dir-fixture", "--yes"], repo).status).toBe(0);
    const res = run(["knowledge", "adopt", "--mode", "index", "--dir", "/etc", "--dry-run"], repo);
    expect(res.stderr).toContain("not absolute");
  });

  it("F-24: repo discover expands ~ in --root", () => {
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-home-"))); dirs.push(home);
    spawnSync("git", ["init", "-q", path.join(home, "svc")]);
    const control = repoDir();
    const res = run(["repo", "discover", "--root", "~", "--json"], control, { HOME: home, USERPROFILE: home });
    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout).candidates.map((c: any) => path.basename(c.path))).toContain("svc");
  });

  it("F-24: typed path lists expand ~ and keep an existing path that contains a comma whole", () => {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-split-"))); dirs.push(base);
    fs.mkdirSync(path.join(base, "a,b"));
    expect(splitRepoPathList(`${path.join(base, "a,b")}`, base)).toEqual([path.join(base, "a,b")]);
    expect(splitRepoPathList("one, two ,", base)).toEqual(["one", "two"]);
    expect(splitRepoPathList("~/x", base)[0]).toBe(path.join(os.homedir(), "x"));
  });

  it("F-24: a mistyped manual path is reported and asked again instead of aborting the wizard", async () => {
    const control = repoDir(); const good = repoDir(); spawnSync("git", ["init", "-q", good]);
    const t = makeDeps(); const errors: string[] = [];
    expect(run(["config", "--agent", "codex", "--mode", "workspace", "--workspace-role", "root", "--workspace-id", "ws", "--repo-id", "control", "--yes"], control).status).toBe(0);
    const project = readBoundedYaml(path.join(control, ".poimen-project/project.yaml")); const local = readBoundedYaml(path.join(control, ".poimen-local/config.yaml"));
    const answers = [[path.join(control, "does-not-exist")], [good]];
    const prompts: any = { selectDiscovered: async () => [], manualRepoPaths: async () => answers.shift()!, discoveryRoots: async () => [] };
    const result = await collectDiscoveredRegistrations(control, project, local, [], prompts, { out: t.deps.out, err: (line: string) => { errors.push(line) } });
    expect(result!.map((entry) => entry.path)).toEqual([fs.realpathSync.native(good)]);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join("\n")).toContain(path.join(control, "does-not-exist")); // N-09: the message names the bad path
  });

  it("N-09: only the comma path inside a list is kept whole", () => {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-split-"))); dirs.push(base);
    fs.mkdirSync(path.join(base, "other/a,b"), { recursive: true }); fs.mkdirSync(path.join(base, "svc"));
    expect(splitRepoPathList("svc, other/a,b", base)).toEqual(["svc", "other/a,b"]);
    expect(splitRepoPathList("other/a,b,svc", base)).toEqual(["other/a,b", "svc"]);
    expect(splitRepoPathList("missing, ../x", base)).toEqual(["missing", "../x"]);
  });

  it("N-09: typed relative paths are read against the control root, not the working directory", async () => {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-split-"))); dirs.push(base);
    fs.mkdirSync(path.join(base, "a,b"));
    const prompts = repoPathListPrompts(async () => "a,b");
    expect(await prompts.manualRepoPaths(base)).toEqual(["a,b"]);
    expect(await prompts.discoveryRoots(base)).toEqual(["a,b"]);
  });

  it("N-09: errors that are not about a typed path surface instead of being asked again", async () => {
    const control = repoDir(); const good = repoDir();
    const t = makeDeps();
    let asked = 0;
    const prompts: RepoRegistrationPrompts = {
      addReposNow: async () => true, repoPath: async () => good, repoId: async () => "x", repoDisplayName: async () => "X",
      repoType: async () => "service", addAnotherRepo: async () => false,
      selectDiscovered: async () => [], manualRepoPaths: async () => { asked += 1; return [good]; },
    };
    // Not a workspace control repo: no other path can fix this.
    await expect(collectDiscoveredRegistrations(control, { repo: { id: "solo" } }, {}, [], prompts, t.deps)).rejects.toThrow(/workspace control repo/);
    expect(asked).toBe(1);
    // The one-by-one prompt: a failure that is not the typed path must not loop on "enter another path".
    expect(run(["config", "--agent", "codex", "--mode", "workspace", "--workspace-role", "root", "--workspace-id", "ws", "--repo-id", "control", "--yes"], control).status).toBe(0);
    const project = readBoundedYaml(path.join(control, ".poimen-project/project.yaml"));
    let paths = 0;
    const one: RepoRegistrationPrompts = { ...prompts, repoPath: async () => { paths += 1; if (paths > 3) throw new Error("looped"); return good; } };
    const broken = { err: t.deps.err, out: (line: string) => { if (line.includes("Repo path is available")) throw new Error("output failed"); } };
    await expect(collectRepoRegistration(control, project, {}, [], one, broken)).rejects.toThrow(/output failed/);
    expect(paths).toBe(1);
  });

  it("F-23: a symlinked configuration file is refused with an actionable message", { skip: process.platform === "win32" }, () => {
    const dir = repoDir(); const real = path.join(dir, "real.yaml"); fs.writeFileSync(real, "a: 1\n");
    const link = path.join(dir, "link.yaml"); fs.symlinkSync(real, link);
    expect(() => readBoundedYaml(link, ".poimen-local/config.yaml")).toThrow(/symbolic link[\s\S]*replace the link with a real file/);
  });
});
