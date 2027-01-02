import { describe, expect, it, afterEach } from "./test-api.js";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { cleanup, makeDeps, makePlainDir, makeRepo, snapshot, snapshotsEqual } from "./helpers.js";
import { runConfigCommand } from "../src/commands/config-command.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, "..", "dist", "cli.js");
const PACKAGE_VERSION = JSON.parse(fs.readFileSync(path.resolve(HERE, "..", "package.json"), "utf8")).version as string;

function runCli(args: string[], cwd: string) {
  // Hermetic: output must not depend on whether the tests run inside a Claude Code session.
  const { CLAUDECODE: _session, POIMEN_SUMMARY_HOOK: _hook, ...env } = process.env;
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", timeout: 30_000, env });
}

function runCliWithoutGit(args: string[], cwd: string) {
  const emptyBin = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-nogit-bin-"));
  dirs.push(emptyBin);
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", timeout: 30_000, env: { ...process.env, PATH: emptyBin } });
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

describe("cli surface", () => {
  it("poimen --help lists setup, status, config, and focused resource commands", () => {
    const res = runCli(["--help"], os.tmpdir());
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("config");
    expect(res.stdout).toContain("setup");
    expect(res.stdout).toMatch(/^\s+status\b/m);
    expect(res.stdout).toContain("poimen status     Inspect readiness and health");
    for (const group of ["Getting started:", "Daily operations:", "Resource management:", "Maintenance:"]) expect(res.stdout).toContain(group);
    expect(res.stdout).not.toMatch(/^\s+init\b/m);
    expect(res.stdout).toMatch(/^\s+repo\b/m);
    expect(res.stdout).toMatch(/^\s+integration\b/m);
    expect(res.stdout).toMatch(/^\s+task\b/m);
    // Internal agent-plumbing is hidden by default but stays functional and discoverable.
    for (const internal of ["workspace", "lifecycle", "context"]) expect(res.stdout).not.toMatch(new RegExp(`^\\s+${internal}\\b`, "m"));
    const all = runCli(["--help-all"], os.tmpdir());
    expect(all.status).toBe(0);
    expect(all.stdout).toContain("Advanced / internal:");
    for (const internal of ["workspace", "lifecycle", "context"]) expect(all.stdout).toMatch(new RegExp(`^\\s+${internal}\\b`, "m"));
    expect(runCli(["workspace", "--help"], os.tmpdir()).status).toBe(0);
  });

  it("aligns every option description, including built-in --help and --version, in one column", () => {
    for (const args of [["--help"], ["setup", "--help"], ["config", "--help"], ["repo", "add", "--help"]]) {
      const res = runCli(args, os.tmpdir());
      expect(res.status).toBe(0);
      const block = res.stdout.split("Options:\n")[1]!.split("\n\n")[0]!;
      const rows = block.split("\n").filter((line) => /^ {2}-/.test(line));
      expect(rows.length).toBeGreaterThan(0);
      const columns = new Set(rows.map((line) => line.search(/\S/u) + line.trimStart().search(/ {2}\S/u) + 2));
      expect(columns.size).toBe(1);
    }
  });

  it("poimen setup and config help document only configuration flags", () => {
    const setup = runCli(["setup", "--help"], os.tmpdir());
    expect(setup.status).toBe(0);
    expect(setup.stdout).toContain("--dry-run");
    const c = runCli(["config", "--help"], os.tmpdir());
    expect(c.status).toBe(0);
    expect(c.stdout).toContain("--agent");
    expect(c.stdout).toContain("--integration");
    expect(c.stdout).not.toContain(["--manage", "-integrations"].join(""));
    expect(c.stdout).toContain("--dry-run");
    expect(c.stdout).toContain("--yes");
    expect(c.stdout).toContain("--repo-id");
    expect(c.stdout).toContain("--base-branch");
    expect(c.stdout.toLowerCase()).not.toContain("precedence");

    const repo = runCli(["repo", "--help"], os.tmpdir());
    expect(repo.status).toBe(0);
    expect(repo.stdout).toMatch(/^\s+update\b/m);
    const update = runCli(["repo", "update", "--help"], os.tmpdir());
    expect(update.status).toBe(0);
    expect(update.stdout).toContain("--base-branch");
  });

  it("rejects the removed integration option", () => {
    const result = runCli(["config", ["--manage", "-integrations"].join("")], makeRepo());
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Unknown option");
    expect(result.stderr).toContain("--help");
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

  it("removed command routes are rejected", () => {
    for (const args of [["init"], ["connect", "workspace"]]) {
      const result = runCli(args, os.tmpdir());
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("Unknown command");
    }
  });

  it("poimen --version prints the documented package version", () => {
    const res = runCli(["--version"], os.tmpdir());
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe(PACKAGE_VERSION);
  });

  it("preserves equals-form, repeated options, positional validation, and paths containing spaces", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "poimen cli space "));
    dirs.push(empty);
    expect(spawnSync("git", ["-C", empty, "init", "-q"]).status).toBe(0);
    const repeated = runCli(["config", "--agent=claude-code", "--agent", "codex", "--dry-run"], empty);
    expect(repeated.status).toBe(0);
    expect(repeated.stdout).toContain("Poimen configuration plan for");

    const missing = runCli(["agent", "add"], empty);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("Missing required argument 'agent-id'. Run: poimen agent add --help");
    expect(missing.stderr).not.toContain("Error:");

    const spacedPath = runCli(["repo", "update", "service-a", "--path", path.join(empty, "repo with spaces"), "--dry-run"], empty);
    expect(spacedPath.status).toBe(1);
    expect(spacedPath.stderr).not.toContain("too many arguments");
    expect(spacedPath.stderr).not.toMatch(/unknown option/i);
  });

  it("keeps help, version, and non-TTY bare output wordmark-free", () => {
    for (const args of [["--help"], ["--version"], []] as const) {
      const res = runCli([...args], os.tmpdir());
      const output = res.stdout + res.stderr;
      expect(output).not.toContain("AI-assisted engineering delivery");
      expect(output).not.toContain("\u001b[38;5;214m");
      expect(output).not.toContain("╷╭───╮");
      expect(output).not.toContain("████");
      expect(output).not.toContain("Poimen CLI v0.1.0");
    }
  });

  it("first config runs in a bare application repo containing no .poimen/** (or any Poimen path)", () => {
    const empty = makeRepo();
    dirs.push(empty);
    expect(fs.existsSync(path.join(empty, ".poimen"))).toBe(false);
    const res = runCli(["config", "--agent", "claude-code", "--dry-run"], empty);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("Poimen configuration plan for");
    // Framework assets came from the installed package, not from the target repo.
    expect(fs.existsSync(path.join(empty, ".poimen"))).toBe(false);
    expect(fs.existsSync(path.join(empty, "framework"))).toBe(false);
  });

  it("config and status enforce the Git prerequisite (non-Git directory)", () => {
    const plain = makePlainDir();
    dirs.push(plain);
    const before = snapshot(plain);
    for (const args of [["config", "--agent", "claude-code", "--repo-id", "plain-dir", "--yes"], ["config", "--agent", "claude-code", "--mode", "workspace", "--workspace-id", "ws", "--repo-id", "plain-dir", "--yes"]]) {
      const res = runCli(args, plain);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("ERROR");
      expect(res.stderr).toContain("not inside a Git work tree");
      expect(res.stderr).toContain("git init");
    }
    expect(snapshotsEqual(before, snapshot(plain))).toBe(true);
    const status = runCli(["status"], plain);
    expect(status.stdout).toMatch(/BLOCKED\s+.*not inside a Git work tree/);
    expect(status.stdout).not.toContain("required readiness is satisfied");
  });

  it("rejects an unknown option even when --help is present", () => {
    for (const args of [["status", "--bogus", "--help"], ["status", "-h", "--bogus"]]) {
      const res = runCli(args, os.tmpdir());
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("Unknown option '--bogus'");
      expect(res.stderr).toContain("Run: poimen status --help");
      expect(res.stdout).not.toContain("Usage");
    }
    const ok = runCli(["status", "--help"], os.tmpdir());
    expect(ok.status).toBe(0);
  });

  it("config refuses a subdirectory of a Git repository with zero writes and names the top level", () => {
    const parent = makeRepo(); dirs.push(parent);
    const child = path.join(parent, "child-folder");
    fs.mkdirSync(child);
    const before = snapshot(parent);
    const res = runCli(["config", "--agent", "claude-code", "--repo-id", "child", "--yes"], child);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("configures a whole repository");
    const displayedTop = res.stderr.match(/Next: cd (.+), then rerun\./)?.[1];
    expect(displayedTop ? fs.realpathSync.native(displayedTop) : null).toBe(fs.realpathSync.native(parent));
    expect(snapshotsEqual(before, snapshot(parent))).toBe(true);
    expect(fs.existsSync(path.join(child, ".poimen-project"))).toBe(false);
  });

  it("ignores repository-selecting Git environment variables from a plain directory", () => {
    const repo = makeRepo(); dirs.push(repo);
    const plain = makePlainDir(); dirs.push(plain);
    const before = snapshot(plain);
    const res = spawnSync(process.execPath, [CLI, "config", "--agent", "codex", "--repo-id", "sample", "--yes"], {
      cwd: plain, encoding: "utf8", env: { ...process.env, GIT_DIR: path.join(repo, ".git") },
    });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("not inside a Git work tree");
    expect(snapshotsEqual(before, snapshot(plain))).toBe(true);
  });

  it("config accepts a linked worktree and a submodule root as their own top level", () => {
    const git = (cwd: string, ...args: string[]) => {
      const r = spawnSync("git", ["-c", "protocol.file.allow=always", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
      if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    };
    const main = makeRepo(); dirs.push(main);
    fs.writeFileSync(path.join(main, "a.txt"), "a");
    git(main, "add", "."); git(main, "commit", "-qm", "init");
    const linked = path.join(os.tmpdir(), `poimen-linked-${process.pid}-${Date.now()}`);
    dirs.push(linked);
    git(main, "worktree", "add", "-q", "-b", "wt", linked);
    const wt = runCli(["config", "--agent", "claude-code", "--repo-id", "linked", "--dry-run"], linked);
    expect(wt.status).toBe(0);

    const outer = makeRepo(); dirs.push(outer);
    git(outer, "submodule", "add", "-q", main, "sub");
    const sub = runCli(["config", "--agent", "claude-code", "--repo-id", "sub", "--dry-run"], path.join(outer, "sub"));
    expect(sub.status).toBe(0);
  });

  it("config, status and task branch name Git as the problem when git is not executable", () => {
    const repo = makeRepo();
    dirs.push(repo);
    const before = snapshot(repo);
    const config = runCliWithoutGit(["config", "--agent", "claude-code", "--repo-id", "nogit-repo", "--yes"], repo);
    expect(config.status).toBe(1);
    expect(config.stderr).toContain("Git is required but could not be executed");
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
    const status = runCliWithoutGit(["status"], repo);
    expect(status.stdout).toMatch(/BLOCKED\s+Git is required but could not be executed/);

    expect(runCli(["config", "--agent", "claude-code", "--repo-id", "nogit-repo", "--yes"], repo).status).toBe(0);
    const branch = runCliWithoutGit(["task", "branch", "--task", "local-nogit", "--branch", "task/nogit", "--json"], repo);
    expect(branch.status).toBe(1);
    expect(branch.stderr).not.toContain("Invalid task branch name");
    expect(branch.stderr).toMatch(/Git/);
  });

  it("phase-end appends SHOW and one final NEXT line in text and JSON, and the last summary can be recovered", () => {
    const repo = makeRepo();
    dirs.push(repo);
    const setup = runCli(["config", "--agent", "claude-code", "--agent", "codex", "--repo-id", "phase-fixture", "--yes"], repo);
    expect(setup.status).toBe(0);
    const task = "local-phase-end";
    const taskDir = path.join(repo, ".poimen-local", "tasks", task);
    const manifest = parseYaml(fs.readFileSync(path.join(HERE, "..", "framework", "templates", "task-manifest.yaml"), "utf8"));
    manifest.task = { id: task, title: "Phase-end fixture" };
    manifest.phases.requirements = "passed";
    manifest.lifecycle.current_phase = "analysis";
    manifest.lifecycle.execution_mode = "auto";
    manifest.lifecycle.workflow_selection.mode = "auto";
    manifest.lifecycle.workflow_selection.status.requirements = "completed";
    manifest.lifecycle.workflow_selection.status.analysis = "in-progress";
    Object.assign(manifest.lifecycle.auto_run, {
      status: "running", authorized_by: "Fixture Engineer",
      authorized_at: "2026-12-02T10:00:00Z", source_reference: "CLI test",
    });
    Object.assign(manifest.approvals.requirements, { status: "not-required", reason: "Auto mode explicitly authorized" });
    const args = ["--task", task, "--phase", "requirements", "--repo", `phase-fixture=${repo}`];
    const next = "NEXT (auto): continue now with Analysis (Claude Code /poimen-analysis, Codex $poimen-analysis). Do not stop and do not ask: no pause condition is recorded.";
    for (const format of ["text", "json", "manual", "human-review", "unavailable"]) {
      const record = structuredClone(manifest);
      if (format === "manual") {
        record.lifecycle.execution_mode = "manual";
        record.lifecycle.workflow_selection.mode = "manual";
        Object.assign(record.lifecycle.auto_run, { status: "not-requested", authorized_by: null, authorized_at: null, source_reference: null });
        record.approvals.requirements.status = "pending";
      }
      if (format === "human-review") {
        record.lifecycle.current_phase = "human-review";
        record.phases.ai_review = "passed";
        Object.assign(record.lifecycle.workflow_selection.status, { ai_review: "completed", human_review: "in-progress" });
        for (const gate of ["scope", "plan"]) {
          Object.assign(record.approvals[gate], { status: "not-required", reason: "Auto mode explicitly authorized" });
        }
      }
      const phaseArgs = format === "human-review" ? ["--task", task, "--phase", "review", "--repo", `phase-fixture=${repo}`] : args;
      const start = runCli(["context", "phase-start", ...phaseArgs], repo);
      expect(start.status, start.stderr).toBe(0);
      fs.mkdirSync(taskDir, { recursive: true });
      fs.writeFileSync(path.join(taskDir, "manifest.yaml"), stringifyYaml(record));
      if (format === "unavailable") {
        fs.mkdirSync(path.join(taskDir, "reports"), { recursive: true });
        fs.writeFileSync(path.join(taskDir, "reports", "testing-results.json"), '{"test_cases":{}}');
      }
      const end = runCli(["context", "phase-end", ...phaseArgs, "--status", "passed", ...(format === "json" ? ["--json"] : [])], repo);
      expect(end.status, end.stderr).toBe(0);
      if (format === "json") {
        const report = JSON.parse(end.stdout);
        expect(report).toMatchObject({
          phase: "requirements", status: "passed", changes: [],
          summary: { phase: { id: "requirements", status: "passed" } }, next,
        });
        expect(report.show).toMatch(/^SHOW: .*poimen task summary --last/);
        continue;
      }
      const [show, directive] = end.stdout.trimEnd().split("\n").slice(-2);
      expect(show).toMatch(/^SHOW: .*poimen task summary --last/);
      expect(end.stdout.match(/^NEXT .*$/gm)).toEqual([directive]);
      if (format === "text") {
        expect(end.stdout).toMatch(/Human Review — File Changes[\s\S]*### ✅ Requirements complete/);
        expect(directive).toBe(next);
        expect(show).toContain("before any other tool call");
        expect(show).toContain("After posting the summary, load the next phase's workflow file");
      } else if (format === "manual" || format === "human-review") {
        expect(directive).toMatch(format === "manual" ? /^NEXT \(manual\)/ : /^NEXT \(human review\)/);
        expect(show).toContain("Your final reply to the engineer must begin with");
      } else {
        expect(end.stdout).toContain("Phase summary unavailable: check the task records.");
        expect(show).toContain("Your final reply to the engineer must begin with");
        expect(directive).toBe(
          "NEXT (auto, paused): stop and ask the engineer: The phase summary is unavailable; check the task records before continuing.",
        );
      }
    }

    fs.rmSync(path.join(taskDir, "reports"), { recursive: true });
    const analysis = ["--task", task, "--phase", "analysis", "--repo", `phase-fixture=${repo}`];
    expect(runCli(["context", "phase-start", ...analysis], repo).status).toBe(0);
    manifest.phases.analysis = "passed";
    manifest.lifecycle.current_phase = "clarification";
    fs.writeFileSync(path.join(taskDir, "manifest.yaml"), stringifyYaml(manifest));
    const ended = runCli(["context", "phase-end", ...analysis, "--status", "passed"], repo);
    expect(ended.status, ended.stderr).toBe(0);
    for (const [id, phase, modified] of [["older-active", "analysis", 1], ["newer-closed", "done", 2_000_000_000]] as const) {
      const candidate = structuredClone(manifest);
      candidate.task.id = id;
      candidate.lifecycle.current_phase = phase;
      const dir = path.join(path.dirname(taskDir), id);
      fs.mkdirSync(dir);
      const file = path.join(dir, "manifest.yaml");
      fs.writeFileSync(file, stringifyYaml(candidate));
      fs.utimesSync(file, modified, modified);
    }
    const last = runCli(["task", "summary", "--last"], repo);
    expect(last.status, last.stderr).toBe(0);
    expect(last.stdout).toMatch(/^### ✅ Analysis complete/);
    expect(ended.stdout).toContain(last.stdout.trimEnd());
  });

  it("approve --json keeps stdout a pure JSON document and prompts on the terminal stream", () => {
    // Needs util-linux `script` to provide a pseudo-terminal for stdin/stderr.
    if (process.platform !== "linux" || spawnSync("script", ["--version"]).status !== 0) return;
    const repo = makeRepo();
    dirs.push(repo);
    expect(runCli(["config", "--agent", "claude-code", "--repo-id", "json-closure", "--yes"], repo).status).toBe(0);
    const taskDir = path.join(repo, ".poimen-local", "tasks", "t1");
    fs.mkdirSync(taskDir, { recursive: true });
    fs.writeFileSync(path.join(taskDir, "manifest.yaml"), "task: {id: t1}\nlifecycle:\n  current_phase: implementation\n  execution_mode: manual\nphases: {testing: pending, ai_review: pending}\napprovals:\n  human_review: {status: pending, history: []}\n");
    const stdoutFile = path.join(repo, "..", `approve-json-${path.basename(repo)}.out`);
    dirs.push(stdoutFile);
    const env = { ...process.env } as NodeJS.ProcessEnv;
    for (const name of ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CODEX_SANDBOX", "CODEX_SANDBOX_NETWORK_DISABLED", "CODEX_THREAD_ID", "GEMINI_CLI"]) delete env[name];
    const command = `${JSON.stringify(process.execPath)} ${JSON.stringify(CLI)} approve --task t1 --abandon --decided-by Tester --source-reference e2e --json > ${JSON.stringify(stdoutFile)}`;
    const res = spawnSync("sh", ["-c", `(sleep 2; printf '\\r'; sleep 2) | script -qec ${JSON.stringify(command)} /dev/null`], { cwd: repo, encoding: "utf8", env, timeout: 30_000 });
    expect(res.stdout).toContain("Record the human closure decision");
    expect(res.status).toBe(0);
    const parsed = JSON.parse(fs.readFileSync(stdoutFile, "utf8"));
    expect(parsed).toEqual({ task_id: "t1", disposition: "abandon", ok: true, reasons: [] });
  });

  it("knowledge status and sources reject --repo with --all the same way (exit 1, no stdout)", () => {
    const repo = makeRepo();
    dirs.push(repo);
    expect(runCli(["config", "--agent", "claude-code", "--repo-id", "knowledge-repo", "--yes"], repo).status).toBe(0);
    for (const sub of ["status", "sources"]) {
      const res = runCli(["knowledge", sub, "--repo", "knowledge-repo", "--all", "--json"], repo);
      expect(res.status).toBe(1);
      expect(res.stdout).toBe("");
      expect(res.stderr).toContain("Provide either --repo <repo-id> or --all, not both.");
    }
  });

  it("usage errors use one clean path for positionals and for unknown commands with --help", () => {
    const dir = os.tmpdir();
    const extra = runCli(["status", "extra"], dir);
    expect(extra.status).toBe(1);
    expect(extra.stderr).toContain("Too many arguments: extra. Run: poimen status --help");
    expect(extra.stderr).not.toContain("Error:");
    const missing = runCli(["repo", "remove"], dir);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("Missing required argument 'repo-id'. Run: poimen repo remove --help");
    for (const args of [["bogus", "--help"], ["repo", "bogus", "--help"]]) {
      const res = runCli(args, dir);
      expect(res.status).toBe(1);
      expect(res.stdout).toBe("");
      expect(res.stderr).toContain(`Unknown command '${args[args.length - 2]}'`);
    }
    expect(runCli(["repo", "--help"], dir).status).toBe(0);
  });

  it("help text matches real behavior for task history and approve eligibility", () => {
    const config = runCli(["config", "--help"], os.tmpdir()).stdout;
    const historyLine = config.split("\n").find((line) => line.includes("--task-history"))!;
    expect(historyLine).not.toContain("prefer poimen setup");
    expect(historyLine).toContain("first configuration");
    expect(runCli(["setup", "--help"], os.tmpdir()).stdout).not.toContain("--task-history");
    const approve = runCli(["approve", "--help"], os.tmpdir()).stdout;
    expect(approve).toContain("approve a task awaiting human review");
    expect(approve).toContain("abandon any task that has no closure decision yet");
    const flat = approve.replace(/\s+/g, " ");
    expect(flat).toContain("recorded lifecycle selection that satisfies the selection rules");
    expect(flat).toContain("every selected phase completed and passed");
    expect(flat).not.toContain("requires human_review.status: pending and passed testing/ai_review");
  });

  it("governance docs classify approval eligibility as partially enforced and list the checks", () => {
    const doc = fs.readFileSync(path.join(process.cwd(), "docs", "governance-controls.md"), "utf8");
    const row = doc.split("\n").find((line) => line.startsWith("| Approval eligibility"))!;
    expect(row).toContain("Partially enforced");
    expect(row).not.toContain("Technically enforced");
    expect(doc).toContain("## What approval eligibility checks");
    expect(doc).toContain("poimen lifecycle select");
  });

  it("unknown agent fails catalog membership with a clear error and zero writes", async () => {
    const repo = makeRepo();
    dirs.push(repo);
    const before = snapshot(repo);
    const { deps } = makeDeps();
    await expect(runConfigCommand(repo, { agent: ["cursor"], dryRun: false, yes: false }, deps)).rejects.toThrow(/not supported by this public beta/);
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
  });

  it("legacy openai id is rejected; OpenAI Codex uses the codex adapter id", async () => {
    const repo = makeRepo();
    dirs.push(repo);
    const before = snapshot(repo);
    const { deps } = makeDeps();
    await expect(runConfigCommand(repo, { agent: ["openai"], dryRun: false, yes: false }, deps)).rejects.toThrow(/not supported by this public beta/);
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
  });

  it("legacy internal adapter aliases are rejected without advertising future adapters", async () => {
    const repo = makeRepo();
    dirs.push(repo);
    const before = snapshot(repo);
    const { deps } = makeDeps();
    await expect(runConfigCommand(repo, { agent: ["antigravity"], dryRun: false, yes: false }, deps)).rejects.toThrow(/not supported by this public beta/);
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
  });
});
