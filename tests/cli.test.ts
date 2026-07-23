import { describe, expect, it, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "./helpers.js";
import { runConfigCommand } from "../src/commands/config-command.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, "..", "dist", "cli.js");

function runCli(args: string[], cwd: string) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", timeout: 30_000 });
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

describe("cli surface", () => {
  it("poimen --help lists setup, config, and init", () => {
    const res = runCli(["--help"], os.tmpdir());
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("config");
    expect(res.stdout).toContain("setup");
    expect(res.stdout).toContain("init");
  });

  it("poimen config --help and init --help document the flags", () => {
    const setup = runCli(["setup", "--help"], os.tmpdir());
    expect(setup.status).toBe(0);
    expect(setup.stdout).toContain("--dry-run");
    const c = runCli(["config", "--help"], os.tmpdir());
    expect(c.status).toBe(0);
    expect(c.stdout).toContain("--agent");
    expect(c.stdout).toContain("--dry-run");
    expect(c.stdout).toContain("--yes");
    const i = runCli(["init", "--help"], os.tmpdir());
    expect(i.status).toBe(0);
    expect(i.stdout).toContain("--here");
    expect(i.stdout).toContain("--refresh");
  });

  it("setup fails clearly without an interactive terminal and emits no ANSI sequences", () => {
    const res = runCli(["setup"], os.tmpdir());
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("poimen config");
    expect(res.stdout + res.stderr).not.toContain("\u001b[");
  });

  it("CI runs the canonical validation commands with least-privilege permissions", () => {
    const workflow = fs.readFileSync(path.resolve(HERE, "..", ".github/workflows/ci.yml"), "utf8");
    for (const command of ["npm ci", "npm run build", "npm test", "npm run test:package", "git diff --check"]) expect(workflow).toContain(command);
    expect(workflow).toContain("contents: read");
    expect(workflow).not.toMatch(/\brun:\s+npm publish\b/i);
  });

  it("workspace repository commands and compatibility aliases remain discoverable", () => {
    const workspace = runCli(["workspace", "--help"], os.tmpdir());
    expect(workspace.status).toBe(0);
    expect(workspace.stdout).toContain("repository");
    expect(workspace.stdout).toContain("add-repository");
    expect(workspace.stdout).toContain("connect-repository");
    expect(workspace.stdout).toContain("inspect-repository");
    const repository = runCli(["workspace", "repository", "--help"], os.tmpdir());
    expect(repository.status).toBe(0);
    for (const command of ["add", "bind", "list", "show", "inspect", "init", "remove"]) expect(repository.stdout).toContain(command);
  });

  it("poimen --version prints the documented package version", () => {
    const res = runCli(["--version"], os.tmpdir());
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("0.1.0");
  });

  it("first config runs in a bare application repository containing no .poimen/** (or any Poimen path)", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-empty-"));
    dirs.push(empty);
    expect(fs.existsSync(path.join(empty, ".poimen"))).toBe(false);
    const res = runCli(["config", "--agent", "claude-code", "--dry-run"], empty);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("Poimen configuration plan for agent");
    // Framework assets came from the installed package, not from the target repository.
    expect(fs.existsSync(path.join(empty, ".poimen"))).toBe(false);
    expect(fs.existsSync(path.join(empty, "framework"))).toBe(false);
  });

  it("unknown agent fails catalog membership with a clear error and zero writes", async () => {
    const repo = makeRepo();
    dirs.push(repo);
    const before = snapshot(repo);
    const { deps } = makeDeps();
    await expect(runConfigCommand(repo, { agent: "cursor", dryRun: false, yes: false }, deps)).rejects.toThrow(
      /Unknown AI coding agent: "cursor"/,
    );
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
  });

  it("legacy openai id is rejected; OpenAI Codex uses the codex adapter id", async () => {
    const repo = makeRepo();
    dirs.push(repo);
    const before = snapshot(repo);
    const { deps } = makeDeps();
    await expect(runConfigCommand(repo, { agent: "openai", dryRun: false, yes: false }, deps)).rejects.toThrow(
      /Unknown AI coding agent: "openai"/,
    );
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
  });

  it("legacy ambiguous antigravity id is blocked with explicit choices and zero writes", async () => {
    const repo = makeRepo();
    dirs.push(repo);
    const before = snapshot(repo);
    const { deps, errors } = makeDeps();
    const code = await runConfigCommand(repo, { agent: "antigravity", dryRun: false, yes: false }, deps);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain('The legacy "antigravity" adapter combined two different Google coding agents.');
    expect(errors.join("\n")).toContain("poimen config --agent gemini-cli");
    expect(errors.join("\n")).toContain("poimen config --agent antigravity-cli");
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
  });
});
