import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import {
  aggregateTaskChanges,
  completePhaseChangeReview,
  createPhaseChangeBaseline,
  type AuthorizedWrite,
  type CaptureRepository,
} from "../../src/lifecycle/phase-change-review.js";
import { renderPhaseChangeReview, renderTaskChangeReview } from "../../src/rendering/phase-change-review.js";
import { runPhaseChangeEndCommand, runPhaseChangeStartCommand } from "../../src/commands/phase-change-command.js";
import { phaseSummaryHook } from "../../src/commands/summary-hook.js";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { loadFramework } from "../../src/config/framework-loader.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true }); });

function git(root: string, ...args: string[]): void {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", shell: false });
  if (result.status !== 0) throw new Error(result.stderr);
}

function repo(id = "app"): CaptureRepository {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-phase-change-"));
  dirs.push(root);
  git(root, "init", "-q");
  git(root, "config", "user.email", "tests@poimen.dev");
  git(root, "config", "user.name", "Poimen Tests");
  fs.writeFileSync(path.join(root, ".gitignore"), ".poimen-local/\n");
  fs.writeFileSync(path.join(root, "modified.txt"), "before\n");
  fs.writeFileSync(path.join(root, "deleted.txt"), "delete me\n");
  fs.writeFileSync(path.join(root, "renamed.txt"), "rename me\n");
  git(root, "add", "."); git(root, "commit", "-qm", "fixture");
  return { repo_id: id, root };
}

const rules = (id = "app"): AuthorizedWrite[] => [{
  repo_id: id, pattern: "**", responsibility: "repository", why: "Approved task scope", review_focus: "Behavior",
}];

describe("phase-scoped file-change identity", () => {
  it("classifies add, modify, delete, and reliable exact-content rename", () => {
    const target = repo();
    const baseline = createPhaseChangeBaseline("implementation", [target], rules(), "2026-08-26T10:00:00Z", "run-1" as any);
    fs.writeFileSync(path.join(target.root, "added.txt"), "new\n");
    fs.writeFileSync(path.join(target.root, "modified.txt"), "after\n");
    fs.rmSync(path.join(target.root, "deleted.txt"));
    fs.renameSync(path.join(target.root, "renamed.txt"), path.join(target.root, "moved.txt"));
    const review = completePhaseChangeReview(baseline, [target], "passed", "2026-08-26T10:01:00Z");
    expect(review.changes.map((change) => [change.change, change.path])).toEqual([
      ["ADDED", "added.txt"], ["DELETED", "deleted.txt"], ["MODIFIED", "modified.txt"], ["RENAMED", "moved.txt"],
    ]);
    expect(review.changes.find((change) => change.change === "RENAMED")?.previous_path).toBe("renamed.txt");
  });

  it("keeps a literal-backslash filename distinct from the slash path it resembles (R08)", () => {
    if (process.platform === "win32") return; // backslash is a separator on Windows
    const target = repo();
    fs.mkdirSync(path.join(target.root, "docs"));
    fs.writeFileSync(path.join(target.root, "docs", "report.md"), "real\n");
    fs.writeFileSync(path.join(target.root, "docs\\report.md"), "lookalike\n");
    git(target.root, "add", "."); git(target.root, "commit", "-qm", "both");
    const baseline = createPhaseChangeBaseline("implementation", [target], rules(), "2026-08-26T10:00:00Z", "run-1" as any);
    expect(baseline.repositories[0]!.files.filter((file) => file.path.endsWith("report.md")).map((file) => file.path).sort()).toEqual(["docs/report.md", "docs\\report.md"]);
    fs.writeFileSync(path.join(target.root, "docs\\report.md"), "changed lookalike\n");
    const review = completePhaseChangeReview(baseline, [target], "passed", "2026-08-26T10:01:00Z");
    expect(review.changes.map((change) => [change.change, change.path])).toEqual([["MODIFIED", "docs\\report.md"]]);
  });

  it("reports an executable-bit change as a modification (R08)", () => {
    if (process.platform === "win32") return;
    const target = repo();
    const baseline = createPhaseChangeBaseline("implementation", [target], rules(), "2026-08-26T10:00:00Z", "run-1" as any);
    fs.chmodSync(path.join(target.root, "modified.txt"), 0o755);
    const review = completePhaseChangeReview(baseline, [target], "passed", "2026-08-26T10:01:00Z");
    expect(review.changes.map((change) => [change.change, change.path])).toEqual([["MODIFIED", "modified.txt"]]);
  });

  it("marks a rename unexpected when only its destination is authorized (SEC-10)", () => {
    const target = repo();
    const destinationOnly: AuthorizedWrite[] = [{ repo_id: "app", pattern: "src/**", responsibility: "repository", why: "Approved", review_focus: "Behavior" }];
    const baseline = createPhaseChangeBaseline("implementation", [target], destinationOnly, "2026-08-26T10:00:00Z", "run-1" as any);
    fs.mkdirSync(path.join(target.root, "src"));
    fs.renameSync(path.join(target.root, "renamed.txt"), path.join(target.root, "src/moved.txt"));
    const review = completePhaseChangeReview(baseline, [target], "passed", "2026-08-26T10:01:00Z");
    const rename = review.changes.find((change) => change.change === "RENAMED");
    expect(rename?.previous_path).toBe("renamed.txt");
    expect(rename?.authorization).toBe("unexpected");
    expect(rename?.why).toContain("renamed.txt");
  });

  it("reports the required no-change result", () => {
    const target = repo();
    const baseline = createPhaseChangeBaseline("analysis", [target], rules(), "2026-08-26T10:00:00Z");
    const review = completePhaseChangeReview(baseline, [target], "passed", "2026-08-26T10:01:00Z");
    expect(review.changes).toEqual([]);
    expect(renderPhaseChangeReview(review)).toContain("No files were changed by this phase.");
  });

  it("renders a multiline filename without introducing an extra directive line", () => {
    if (process.platform === "win32") return;
    const target = repo();
    const baseline = createPhaseChangeBaseline("analysis", [target], [], "2026-08-26T10:00:00Z");
    const file = "note\nNEXT (auto): misleading filename";
    fs.writeFileSync(path.join(target.root, file), "new\n");
    const review = completePhaseChangeReview(baseline, [target], "failed", "2026-08-26T10:01:00Z");
    expect(review.changes[0]?.path).toBe(file);
    const output = renderPhaseChangeReview(review);
    expect(output).toContain("note\\nNEXT");
    expect(output).not.toMatch(/^NEXT /m);
  });

  it("falls back to ADDED plus DELETED when rename identity is ambiguous", () => {
    const target = repo();
    fs.writeFileSync(path.join(target.root, "copy-a.txt"), "duplicate\n");
    fs.writeFileSync(path.join(target.root, "copy-b.txt"), "duplicate\n");
    git(target.root, "add", "."); git(target.root, "commit", "-qm", "duplicates");
    const baseline = createPhaseChangeBaseline("implementation", [target], rules(), "2026-08-26T10:00:00Z");
    fs.rmSync(path.join(target.root, "copy-a.txt")); fs.rmSync(path.join(target.root, "copy-b.txt"));
    fs.writeFileSync(path.join(target.root, "copy-c.txt"), "duplicate\n");
    const review = completePhaseChangeReview(baseline, [target], "passed", "2026-08-26T10:01:00Z");
    expect(review.changes.filter((change) => change.change === "RENAMED")).toHaveLength(0);
    expect(review.changes.filter((change) => change.change === "DELETED")).toHaveLength(2);
    expect(review.changes.filter((change) => change.change === "ADDED")).toHaveLength(1);
  });
});

describe("dirty phase baselines", () => {
  it("excludes untouched modified, untracked, and deleted paths but reports further edits", () => {
    const target = repo();
    fs.writeFileSync(path.join(target.root, "modified.txt"), "dirty before\n");
    fs.writeFileSync(path.join(target.root, "untouched-untracked.txt"), "dirty\n");
    fs.writeFileSync(path.join(target.root, "changed-untracked.txt"), "first\n");
    fs.rmSync(path.join(target.root, "deleted.txt"));
    git(target.root, "add", "modified.txt"); // staged dirt must still be baseline state
    const baseline = createPhaseChangeBaseline("implementation", [target], rules(), "2026-08-26T10:00:00Z");
    fs.writeFileSync(path.join(target.root, "modified.txt"), "dirty then phase edit\n");
    fs.writeFileSync(path.join(target.root, "changed-untracked.txt"), "second\n");
    const review = completePhaseChangeReview(baseline, [target], "failed", "2026-08-26T10:01:00Z");
    expect(review.status).toBe("failed");
    expect(review.changes.map((change) => change.path)).toEqual(["changed-untracked.txt", "modified.txt"]);
    expect(review.excluded_preexisting_changes).toBe(2);
  });

  it("does not let review bookkeeping make runtime.yaml report itself", () => {
    const target = repo();
    const runtime = ".poimen-local/tasks/T-1/runtime.yaml";
    fs.mkdirSync(path.dirname(path.join(target.root, runtime)), { recursive: true });
    fs.writeFileSync(path.join(target.root, runtime), "schema_version: 1\ntask_id: T-1\nphase_executions: []\n");
    target.include_ignored = [".poimen-local"];
    target.normalized_runtime_paths = [runtime];
    const baseline = createPhaseChangeBaseline("analysis", [target], [{ repo_id: "app", pattern: runtime }], "2026-08-26T10:00:00Z");
    fs.writeFileSync(path.join(target.root, runtime), "schema_version: 1\ntask_id: T-1\nphase_executions: []\nactive_phase_change: {execution_id: x}\nphase_change_reviews: []\n");
    const review = completePhaseChangeReview(baseline, [target], "passed", "2026-08-26T10:01:00Z");
    expect(review.changes).toEqual([]);
    fs.writeFileSync(path.join(target.root, runtime), "schema_version: 1\ntask_id: T-1\nphase_executions: [{phase: analysis}]\nactive_phase_change: {execution_id: x}\n");
    expect(completePhaseChangeReview(baseline, [target], "passed", "2026-08-26T10:02:00Z").changes[0]?.path).toBe(runtime);
  });
});

describe("governance, workspace, and presentation", () => {
  it("classifies authorization and every responsibility without hiding unexpected changes", () => {
    const target = repo();
    target.include_ignored = [".poimen-local"];
    const authorized: AuthorizedWrite[] = [
      { repo_id: "app", pattern: "src/**", responsibility: "repository" },
      { repo_id: "app", pattern: ".poimen-project/tasks/T-1/implementation.md", responsibility: "lifecycle-artifact" },
      { repo_id: "app", pattern: ".poimen-project/knowledge/api.md", responsibility: "project-knowledge" },
      { repo_id: "app", pattern: ".poimen-local/tasks/T-1/evidence/**", responsibility: "local-runtime" },
    ];
    const baseline = createPhaseChangeBaseline("implementation", [target], authorized, "2026-08-26T10:00:00Z");
    for (const [file, content] of [
      ["src/foo.ts", "code"], [".poimen-project/tasks/T-1/implementation.md", "record"],
      [".poimen-project/knowledge/api.md", "knowledge"], [".poimen-local/tasks/T-1/evidence/test.log", "raw"],
      ["package.json", "unexpected"],
    ] as [string, string][]) { fs.mkdirSync(path.dirname(path.join(target.root, file)), { recursive: true }); fs.writeFileSync(path.join(target.root, file), content); }
    const review = completePhaseChangeReview(baseline, [target], "conditionally-passed", "2026-08-26T10:01:00Z");
    expect(review.changes.map((change) => change.responsibility).sort()).toEqual(["lifecycle-artifact", "local-runtime", "project-knowledge", "repository", "repository"]);
    expect(review.changes.find((change) => change.path === "package.json")?.authorization).toBe("unexpected");
    const output = renderPhaseChangeReview(review);
    expect(output).toContain("Human Review — File Changes");
    expect(output).toContain("! Unexpected change");
    expect(output).toContain("Unexpected / out-of-scope changes: 1");
    expect(output).not.toMatch(/\x1b\[/);
    expect(output).not.toContain(target.root);
    expect(output).not.toContain("raw\n");
  });

  it("keeps identical relative paths distinct across repositories and isolated roots", () => {
    const first = repo("web-app"); const second = repo("api-service");
    const baseline = createPhaseChangeBaseline("implementation", [first, second], [...rules("web-app"), ...rules("api-service")], "2026-08-26T10:00:00Z");
    fs.writeFileSync(path.join(first.root, "modified.txt"), "web\n");
    fs.writeFileSync(path.join(second.root, "modified.txt"), "api\n");
    const review = completePhaseChangeReview(baseline, [first, second], "passed", "2026-08-26T10:01:00Z");
    expect(review.changes.map((change) => `${change.repo_id}:${change.path}`)).toEqual(["web-app:modified.txt", "api-service:modified.txt"]);
    const output = renderPhaseChangeReview(review);
    expect(output).toContain("web-app:modified.txt"); expect(output).toContain("api-service:modified.txt");
  });

  it("captures mutations in a real isolated linked worktree", () => {
    const main = repo("app");
    const linkedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-linked-parent-"));
    fs.rmSync(linkedRoot, { recursive: true }); dirs.push(linkedRoot);
    git(main.root, "worktree", "add", "-q", "-b", "task-phase-review", linkedRoot, "HEAD");
    const linked: CaptureRepository = { repo_id: "app", root: linkedRoot };
    const baseline = createPhaseChangeBaseline("implementation", [linked], rules(), "2026-08-26T10:00:00Z");
    fs.writeFileSync(path.join(linkedRoot, "modified.txt"), "isolated change\n");
    const review = completePhaseChangeReview(baseline, [linked], "passed", "2026-08-26T10:01:00Z");
    expect(review.changes.map((change) => change.path)).toEqual(["modified.txt"]);
  });

  it("retains writes for a blocked/waiting exit using the existing pending phase status", () => {
    const target = repo();
    const baseline = createPhaseChangeBaseline("clarification", [target], rules(), "2026-08-26T10:00:00Z");
    fs.writeFileSync(path.join(target.root, "modified.txt"), "written before waiting\n");
    const review = completePhaseChangeReview(baseline, [target], "pending", "2026-08-26T10:01:00Z");
    expect(review.status).toBe("pending");
    expect(renderPhaseChangeReview(review)).toContain("modified.txt");
  });

  it("retains phase attribution on rerun/retry and derives cumulative Human Review", () => {
    const target = repo();
    const firstBase = createPhaseChangeBaseline("implementation", [target], rules(), "2026-08-26T10:00:00Z", "attempt-1" as any);
    fs.writeFileSync(path.join(target.root, "modified.txt"), "failed attempt\n");
    const first = completePhaseChangeReview(firstBase, [target], "failed", "2026-08-26T10:01:00Z");
    const retryBase = createPhaseChangeBaseline("implementation", [target], rules(), "2026-08-26T10:02:00Z", "attempt-2" as any);
    fs.writeFileSync(path.join(target.root, "modified.txt"), "successful retry\n");
    const retry = completePhaseChangeReview(retryBase, [target], "passed", "2026-08-26T10:03:00Z");
    expect(first.execution_id).not.toBe(retry.execution_id);
    expect(aggregateTaskChanges([first, retry])).toHaveLength(1);
    const output = renderTaskChangeReview([first, retry]);
    expect(output).toContain("Human Review — Task Changes");
    expect(output).toContain("implementation");
  });

  it("removes a task-level change when a later phase restores the first baseline identity", () => {
    const target = repo();
    const original = fs.readFileSync(path.join(target.root, "modified.txt"), "utf8");
    const firstBase = createPhaseChangeBaseline("implementation", [target], rules(), "2026-08-26T10:00:00Z");
    fs.writeFileSync(path.join(target.root, "modified.txt"), "temporary\n");
    const first = completePhaseChangeReview(firstBase, [target], "passed", "2026-08-26T10:01:00Z");
    const secondBase = createPhaseChangeBaseline("testing", [target], rules(), "2026-08-26T10:02:00Z");
    fs.writeFileSync(path.join(target.root, "modified.txt"), original);
    const second = completePhaseChangeReview(secondBase, [target], "passed", "2026-08-26T10:03:00Z");
    expect(aggregateTaskChanges([first, second])).toEqual([]);
  });
});

describe("machine-local phase review orchestration", () => {
  it("persists, resumes, completes, and retries without self-attributing a new runtime file", () => {
    const target = repo();
    fs.mkdirSync(path.join(target.root, ".acme"), { recursive: true });
    fs.mkdirSync(path.join(target.root, ".acme-project"), { recursive: true });
    fs.writeFileSync(path.join(target.root, ".acme", "manifest.yaml"), [
      "schema_version: 1", "engine: {id: poimen, cli_package: poimen, cli_version: test, framework_version: test}",
      "namespace: {id: acme, display_name: Acme, locked: true}",
      "paths: {runtime: .acme, project: .acme-project, local: .acme-local, tasks: .acme-local/tasks}",
      "commands: {skill_prefix: acme}", "identity: {mode: standalone, repo: {id: app}}", "",
    ].join("\n"));
    fs.writeFileSync(path.join(target.root, ".acme-project", "project.yaml"), "schema_version: 1\nrepo: {id: app}\n");
    git(target.root, "add", "."); git(target.root, "commit", "-qm", "configured");
    const output: string[] = [];
    let tick = 0;
    const deps = { out: (line: string) => output.push(line), now: () => `2026-08-26T10:0${tick++}:00Z` };
    const start = { task: "T-1", phase: "requirements", repo: [`app=${target.root}`], authorizedWrite: ["app=modified.txt"], resume: false, json: true };
    expect(runPhaseChangeStartCommand(target.root, start, deps)).toBe(0);
    const localTask = ".acme-local/tasks/T-1";
    const runtimePath = path.join(target.root, localTask, "runtime.yaml");
    const firstRuntime = parseYaml(fs.readFileSync(runtimePath, "utf8")) as any;
    const firstId = firstRuntime.active_phase_change.execution_id;
    expect(runPhaseChangeStartCommand(target.root, { ...start, resume: true }, deps)).toBe(0);
    expect((parseYaml(fs.readFileSync(runtimePath, "utf8")) as any).active_phase_change.execution_id).toBe(firstId);
    fs.writeFileSync(path.join(target.root, "modified.txt"), "phase write\n");
    fs.mkdirSync(path.join(target.root, localTask, "envelopes"));
    fs.writeFileSync(path.join(target.root, localTask, "envelopes/requirements-source-reader-1.yaml"), "worker: requirements-source-reader\n");
    fs.writeFileSync(path.join(target.root, localTask, "effective-guardrails.yaml"), "rules: []\n");
    fs.writeFileSync(path.join(target.root, localTask, "context-telemetry.jsonl"), "{}\n");
    fs.writeFileSync(path.join(target.root, localTask, "skill-routing.jsonl"), "{}\n");
    fs.writeFileSync(path.join(target.root, localTask, "unapproved.yaml"), "unexpected: true\n");
    expect(runPhaseChangeEndCommand(target.root, { task: "T-1", phase: "requirements", status: "failed", repo: [`app=${target.root}`], json: false }, deps)).toBe(0);
    const completed = parseYaml(fs.readFileSync(runtimePath, "utf8")) as any;
    expect(completed.active_phase_change).toBe(undefined);
    const changes = completed.phase_change_reviews[0].changes;
    const expected = changes.filter((change: any) => change.authorization === "expected").map((change: any) => change.path).sort();
    expect(expected).toEqual([
      `${localTask}/context-telemetry.jsonl`, `${localTask}/effective-guardrails.yaml`, `${localTask}/envelopes/requirements-source-reader-1.yaml`,
      `${localTask}/skill-routing.jsonl`, "modified.txt",
    ]);
    expect(changes.filter((change: any) => change.authorization === "unexpected").map((change: any) => change.path)).toEqual([`${localTask}/unapproved.yaml`]);
    expect(output.at(-1)).toMatch(/Human Review — File Changes[\s\S]*\nPhase summary unavailable: check the task records\.\n\nSHOW: .*\nNEXT \(manual\):/);
    expect(runPhaseChangeStartCommand(target.root, start, deps)).toBe(0);
    const retry = parseYaml(fs.readFileSync(runtimePath, "utf8")) as any;
    expect(retry.active_phase_change.execution_id).not.toBe(firstId);
  });
});

describe("phase-end Auto Mode records", () => {
  function autoTask(authorizedBy: string) {
    const target = repo();
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(target.root, file)), { recursive: true });
      fs.writeFileSync(path.join(target.root, file), text);
    };
    write(".acme/manifest.yaml", [
      "schema_version: 1", "engine: {id: poimen, cli_package: poimen, cli_version: test, framework_version: test}",
      "namespace: {id: acme, display_name: Acme, locked: true}",
      "paths: {runtime: .acme, project: .acme-project, local: .acme-local, tasks: .acme-local/tasks}",
      "commands: {skill_prefix: acme}", "identity: {mode: standalone, repo: {id: app}}", "",
    ].join("\n"));
    write(".acme-project/project.yaml", "schema_version: 1\nrepo: {id: app}\n");
    const manifest = parseYaml(loadFramework().readText("templates/task-manifest.yaml")) as any;
    manifest.task.id = "T-1";
    manifest.lifecycle.execution_mode = "auto";
    manifest.lifecycle.workflow_selection.mode = "auto";
    manifest.lifecycle.current_phase = "requirements";
    Object.assign(manifest.lifecycle.auto_run, { status: "running", authorized_by: authorizedBy, authorized_at: "2026-08-01T10:00:00Z", source_reference: "request" });
    const manifestFile = ".acme-local/tasks/T-1/manifest.yaml";
    write(manifestFile, "# keep this comment\n" + stringifyYaml(manifest));
    const output: string[] = [];
    const deps = { out: (line: string) => output.push(line), now: () => "2026-08-26T10:00:00Z" };
    const repoArg = [`app=${target.root}`];
    runPhaseChangeStartCommand(target.root, { task: "T-1", phase: "requirements", repo: repoArg, authorizedWrite: [], resume: false, json: true }, deps);
    const end = () => runPhaseChangeEndCommand(target.root, { task: "T-1", phase: "requirements", status: "failed", repo: repoArg, json: false }, deps);
    return { root: target.root, end, output, read: () => fs.readFileSync(path.join(target.root, manifestFile), "utf8") };
  }

  it("persists the pause it tells the agent to make", () => {
    const task = autoTask("Dana Reviewer");
    task.end();
    expect(task.output.at(-1)).toContain("NEXT (auto, paused)");
    const auto = (parseYaml(task.read()) as any).lifecycle.auto_run;
    expect(auto.status).toBe("paused");
    expect(auto.paused_at_phase).toBe("requirements");
    expect(auto.pause_reason.length > 0).toBe(true);
    expect(task.read()).toContain("# keep this comment");
  });

  it("shows the engineer the summary through the agent hook, only after a real phase-end", () => {
    const task = autoTask("Dana Reviewer");
    task.end();
    const input = (command: string, stdout: string) => JSON.stringify({ cwd: os.tmpdir(), tool_name: "Bash", tool_input: { command }, tool_response: { stdout } });
    const command = `cd "${task.root}" && poimen context phase-end --task T-1 --phase requirements --status failed`;
    const message = JSON.parse(phaseSummaryHook(input(command, task.output.at(-1)!))!).systemMessage;
    expect(message).toContain("`T-1`");
    expect(message).toContain("#### Needs your attention");
    expect(phaseSummaryHook(input("poimen context phase-end --help", "Usage"))).toBe(undefined);
    expect(phaseSummaryHook(input("ls", task.output.at(-1)!))).toBe(undefined);
    expect(phaseSummaryHook(input(command.replace("T-1", "../x"), task.output.at(-1)!))).toBe(undefined);
    expect(phaseSummaryHook("not json")).toBe(undefined);
  });

  it("always asks for the full summary at a stop, even when the hook is installed", () => {
    const task = autoTask("Dana Reviewer");
    fs.mkdirSync(path.join(task.root, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(task.root, ".claude", "settings.json"), JSON.stringify({ hooks: { PostToolUse: [{ hooks: [{ command: "poimen context summary-hook || true" }] }] } }));
    const previous = process.env.CLAUDECODE;
    process.env.CLAUDECODE = "1";
    try { task.end(); } finally { if (previous === undefined) delete process.env.CLAUDECODE; else process.env.CLAUDECODE = previous; }
    expect(task.output.at(-1)).toContain("Paste the phase summary above unchanged");
  });

  it("accepts a person's name in any script", () => {
    for (const name of ["李明", "Дмитрий Иванов", "प्रिया"]) autoTask(name).end();
  });

  it("switches the summary hook off on request", () => {
    const input = JSON.stringify({ tool_name: "Bash", tool_input: { command: "poimen context phase-end --task T-1 --phase requirements" }, tool_response: { stdout: "NEXT" } });
    expect(phaseSummaryHook(input, { POIMEN_SUMMARY_HOOK: "off" })).toBe(undefined);
  });

  it("rejects a placeholder in place of the human's name, naming the fix", () => {
    for (const name of ["requesting-human", "synthetic-human-test-response", "the user", "codex"]) {
      expect(() => autoTask(name).end()).toThrow(/git config user\.name/);
    }
  });
});
