import assert from "node:assert/strict";
import test from "node:test";
import * as fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { sha256 } from "../../src/utils/hashing.js";
import { cleanup, makeDeps, makePlainDir, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runGoalCommand } from "../../src/commands/goal-command.js";
import { parseGoalArtifact } from "../../src/goal/execution.js";
import { installation, localSetup } from "../../src/guarded/local.js";
import { workflowContext } from "../../src/guarded/workflow.js";

const flags = {
  request: "Fix empty parser options", scope: ["src/parser", "tests/parser"],
  criterion: ["Parser rejects an empty option", "Parser accepts a valid option"],
  validation: ["Run negative parser tests", "Run positive parser tests"],
};

test("confirmed Goals are immediately eligible for a bounded launch and resume without resetting history", async t => {
  const root = makeRepo();
  const home = makePlainDir();
  const prior = process.env.POIMEN_HOME;
  process.env.POIMEN_HOME = home;
  t.after(() => {
    cleanup(root);
    cleanup(home);
    if (prior === undefined) delete process.env.POIMEN_HOME; else process.env.POIMEN_HOME = prior;
  });
  const at = new Date().toISOString();
  const delayed = new Date(Date.parse(at) - 60 * 60_000).toISOString();
  const id = "GOAL-" + delayed.slice(0, 4) + "-001";
  const { deps } = makeDeps({ now: () => at });
  localSetup(root, {});
  await assert.rejects(runGoalCommand(root, "start", flags, deps, {}), /configured/);
  assert.equal(await runConfigCommand(root, { agent: ["codex"], dryRun: false, yes: true }, deps), 0);
  localSetup(root, {}, true);
  const base = join(root, ".poimen-project");
  const goalDir = join(base, "goals", id);
  const projectPath = join(base, "project.yaml");
  const project = parse(fs.readFileSync(projectPath, "utf8"));
  project.goal.max_fix_cycles = 2;
  fs.writeFileSync(projectPath, stringify(project));
  const cli = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
  const preview = execFileSync(process.execPath, [cli, "goal", "start", "--dry-run", "--request", flags.request,
    ...flags.scope.flatMap(file => ["--scope", file]),
    ...flags.criterion.flatMap((criterion, index) => ["--criterion", criterion, "--validation", flags.validation[index]!])],
  { cwd: root, encoding: "utf8" });
  assert.match(preview, /GC-002/);
  assert.match(preview, /dry_run_completed/);
  assert.match(preview, /tests\/parser/);
  await assert.rejects(runGoalCommand(root, "start", flags, { ...deps, confirm: async () => false }, {}), /Cancelled/);
  await assert.rejects(runGoalCommand(root, "start", flags, deps, { CLAUDECODE: "1" }), /human-only/);
  for (const bad of [{ scope: ["../escape"] }, { scope: ["."] }, { validation: [] }, { risk: "high" },
    { request: "Deploy the fix to production" }, { request: "Redesign authentication" },
    { criterion: ["works correctly"], validation: ["inspect"] }]) {
    await assert.rejects(runGoalCommand(root, "start", { ...flags, ...bad }, deps, {}));
  }
  for (const unsafe of [
    { criterion: ["Deploy to production when tests pass"], validation: ["Run parser tests"] },
    { criterion: ["Parser rejects empty values"], validation: ["Drop the database"] },
  ]) {
    await assert.rejects(runGoalCommand(root, "start", { ...flags, ...unsafe, dryRun: true }, deps, {}), /Goal cannot perform/);
  }
  assert.equal(fs.existsSync(goalDir), false);
  let time = delayed;
  await runGoalCommand(root, "start", flags, { ...deps, now: () => time, confirm: async () => { time = at; return true; } }, {});
  const contract = () => fs.readFileSync(join(goalDir, "goal.md"), "utf8");
  const first = contract();
  const goal = parseGoalArtifact(first);
  assert.equal(goal.id, id);
  assert.equal(goal.status, "in_progress");
  assert.deepEqual((goal.history as { at: string }[]).map(entry => entry.at), [delayed, at]);
  assert.equal(goal.completion_criteria[1]?.validation, flags.validation[1]);
  assert.equal((goal.budget as { max_fix_cycles: number }).max_fix_cycles, 2);
  const resultFile = join(goalDir, "result.md");
  const priorResult = fs.readFileSync(resultFile, "utf8");
  assert.equal(workflowContext(installation(root), "goal", { agent: "codex", goal: id, edit: true }, flags.scope), first + "\n" + sha256(priorResult));
  await runGoalCommand(root, "resume", { goal: id }, deps, {});
  assert.equal(contract(), first);
  fs.writeFileSync(join(root, "request.txt"), flags.request);
  const fromFile = { ...flags, request: undefined, fromFile: "request.txt" };
  await assert.rejects(runGoalCommand(root, "start", fromFile, { ...deps, confirm: async () => {
    fs.writeFileSync(join(root, "request.txt"), "Fix a different parser behavior");
    return true;
  } }, {}), /changed during confirmation/);
  await runGoalCommand(root, "start", fromFile, deps, {});
  assert.equal(contract(), first);
  const nextId = at.slice(0, 4) === delayed.slice(0, 4) ? id.replace(/001$/, "002") : "GOAL-" + at.slice(0, 4) + "-001";
  assert.ok(fs.existsSync(join(base, "goals", nextId, "goal.md")));
  const excluded = first.replace("excludes: []", "excludes: [src/parser/private]");
  fs.writeFileSync(join(goalDir, "goal.md"), excluded);
  await runGoalCommand(root, "resume", { goal: id }, deps, {});
  assert.equal(contract(), excluded);
  const launch = (scope: string[]) => workflowContext(installation(root), "goal", { agent: "codex", goal: id, edit: true }, scope);
  assert.ok(launch(["src/parser/public"]).includes(excluded));
  for (const scope of [[], ["src/parser"], ["src/parser/private"], ["src/parser/private/file"]]) {
    assert.throws(() => launch(scope), /scope/);
  }
  fs.writeFileSync(resultFile, priorResult.replace('stop_reason: ""', 'stop_reason: "Review required"'));
  await assert.rejects(runGoalCommand(root, "resume", { goal: id }, deps, {}), /Reconcile/);
  assert.equal(contract(), excluded);
  project.goal.enabled = false;
  fs.writeFileSync(projectPath, stringify(project));
  await assert.rejects(runGoalCommand(root, "start", flags, deps, {}), /disabled/);
});
