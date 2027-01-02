import * as assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { parse, stringify } from "yaml";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { parseGoalArtifact } from "../../src/goal/execution.js";
import { workflowContext } from "../../src/guarded/workflow.js";
import { guardContext, type Installation } from "../../src/guarded/policy.js";

const framework = loadFramework();
const agent = "codex";
const task = "local-parser";
const goal = "GOAL-2026-002";
const start = new Date(Date.now() - 60_000).toISOString();
const passed = "## Readiness validation (M — performed by an independent validator, NOT the plan author)\n" +
  "```\nSTATUS: PASS\nSUMMARY: Ready\nDETAILS: Reviewed\n```\n";
const gate = "## Plan gate (M)\n- Decision: approved\n";
const plan = passed + gate;

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "poimen-workflow-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const ns = buildNamespaceContext("acme");
  const location: Installation = {
    root, ns, configured: true, project: "test", storage: "", file: "",
    install: { schema: 1, version: "test", project: "test", namespace: ns.id, agents: [agent], configured: true },
  };
  function write(file: string, content: string) {
    const destination = join(root, file);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content);
  }
  write(ns.runtimeDir + "/manifest.yaml", stringify({
    schema_version: 1, engine: { id: "poimen" }, namespace: { id: ns.id },
    paths: { runtime: ns.runtimeDir, project: ns.projectDir, local: ns.localDir, tasks: ns.tasksDir },
    identity: { mode: "standalone", repo: { id: "api" } },
  }));
  write(ns.projectDir + "/project.yaml", stringify({
    ai_agents: { codex: { enabled: true } }, repo: { id: "api" },
    goal: { enabled: true, max_fix_cycles: 3, max_duration_minutes: 45 },
  }));
  const dir = ns.tasksDir + "/" + task;
  const manifest = parse(framework.readText("templates/task-manifest.yaml"));
  manifest.task.id = task;
  manifest.repos.primary = "api";
  manifest.repos.affected = [{ name: "api", role: "current-owner", access: "read-write", change_expected: true, expected_areas: ["src/parser/**", "tests"] }];
  manifest.lifecycle.current_phase = "implementation";
  const status = manifest.lifecycle.workflow_selection.status;
  for (const phase of ["requirements", "analysis", "clarification", "plan"]) {
    manifest.phases[phase] = "passed";
    status[phase] = "completed";
  }
  manifest.phases.readiness_validation = "passed";
  status.implementation = "in-progress";
  manifest.phases.tasks = status.tasks = "skipped";
  manifest.lifecycle.tasks_skip_reason = "Small approved change";
  for (const name of ["requirements", "scope", "plan"]) {
    Object.assign(manifest.approvals[name], { status: "approved", decided_by: "human:amy", decided_at: start, source_reference: "ticket-1" });
  }
  const implementation = (scope = ["src/parser"], markdown = plan) => {
    write(dir + "/manifest.yaml", stringify(manifest));
    write(dir + "/plan.md", markdown);
    return workflowContext(location, "implementation", { agent, task, edit: true }, scope);
  };
  return { write, manifest, status, implementation, location, dir };
}

test("a project and task cannot substitute a different repository for the runtime identity", t => {
  const { manifest, implementation, write, location } = fixture(t);
  write(location.ns.projectDir + "/project.yaml", stringify({
    ai_agents: { codex: { enabled: true } }, repo: { id: "web" },
  }));
  manifest.repos.primary = manifest.repos.affected[0].name = "web";
  assert.throws(() => implementation(), /identity/);
  assert.throws(() => guardContext(location, [], []), /identity/);
  assert.throws(() => workflowContext(location, "iterate", { agent, edit: true }, ["src"]), /identity/);
});

test("requires an explicit writable affected repository and approved path prefixes, even for the primary", t => {
  const { manifest, implementation } = fixture(t);
  const repo = manifest.repos.affected[0];
  assert.ok(implementation(["src/parser/options.ts", "tests"]).includes(plan));
  repo.change_expected = "true";
  manifest.repos.primary = "other";
  assert.ok(implementation().includes(task));
  manifest.repos.primary = "api";
  for (const value of [false, "false", "unknown"]) {
    repo.change_expected = value;
    assert.throws(() => implementation(), /read-write/);
  }
  repo.change_expected = true;
  for (const scope of [["."], ["src"], ["src/parser-new"], ["tests", "deploy"]]) {
    assert.throws(() => implementation(scope), /approved change areas/);
  }
  repo.access = "read-only-analysis";
  assert.throws(() => implementation(), /read-write/);
  repo.access = "read-write";
  repo.expected_areas = [];
  assert.throws(() => implementation(), /approved change areas/);
  manifest.repos.affected = [];
  assert.throws(() => implementation(), /read-write/);
});

test("rejects stale selection outcomes and automated attempts to resume an approved task", t => {
  const { manifest, status, implementation } = fixture(t);
  for (const stale of ["pending", "blocked", "in-progress"]) {
    status.plan = stale;
    assert.throws(() => implementation(), /prerequisite/);
  }
  status.plan = "completed";
  status.implementation = "completed";
  assert.throws(() => implementation(), /active phase/);
  status.implementation = "pending";
  manifest.lifecycle.execution_mode = manifest.lifecycle.workflow_selection.mode = "auto";
  Object.assign(manifest.lifecycle.auto_run, { status: "running", authorized_by: "human:amy", authorized_at: start,
    source_reference: "request", resumed_by: "human:max", resumed_at: start });
  assert.ok(implementation().includes(plan));
  manifest.lifecycle.auto_run.resumed_by = "Codex";
  assert.throws(() => implementation(), /active phase/);
});

test("binds unique current readiness and plan decisions to the manifest", t => {
  const { implementation, manifest } = fixture(t);
  const old = "## Prior discussion\n- Decision: approved\n";
  const rejected = gate.replace("approved", "rejected");
  for (const markdown of [
    old + passed + rejected, passed + gate + "- Decision: rejected\n",
    passed + gate + rejected, passed + passed.replace("PASS", "FAIL") + gate,
    passed.replace("PASS", "PASS\nSTATUS: FAIL") + gate,
    "<!--\n" + passed + "-->\n" + gate,
    passed + "```md\n" + gate + "```\n",
    passed + gate.replace("approved", "superseded"),
  ]) assert.throws(() => implementation(undefined, markdown), /Reconcile plan/);
  manifest.phases.readiness_validation = "conditionally-passed";
  assert.throws(() => implementation(), /Reconcile plan/);
  const compatible = passed.replace("PASS", "conditionally-passed") + gate;
  assert.ok(implementation(undefined, compatible).includes(compatible));
});

test("testing checks current implementation evidence and rejects edits for both test workflows", t => {
  const { location, status, manifest, dir, write } = fixture(t);
  manifest.lifecycle.current_phase = "testing";
  manifest.phases.implementation = "passed";
  status.implementation = "completed";
  status.testing = "in-progress";
  write(dir + "/plan.md", plan);
  write(dir + "/manifest.yaml", stringify(manifest));
  assert.ok(workflowContext(location, "testing", { agent, task }, ["tests"]).includes(plan));
  assert.equal(workflowContext(location, "standalone-test", { agent }, ["tests"]), "");
  assert.throws(() => workflowContext(location, "testing", { agent, task, edit: true }, ["tests"]), /cannot write/);
  assert.throws(() => workflowContext(location, "standalone-test", { agent, edit: true }, ["tests"]), /cannot write/);
  status.implementation = "pending";
  write(dir + "/manifest.yaml", stringify(manifest));
  assert.throws(() => workflowContext(location, "testing", { agent, task }, ["tests"]), /prerequisite/);
});

test("Goal launch checks budget, current catalog and complete session scope", t => {
  const { location, write } = fixture(t);
  const contract = {
    schema_version: 1, id: goal, title: "Parser fix", original_request: "Fix the parser for missing flags.",
    completion_criteria: [{ id: "GC-001", criterion: "Parser rejects missing required flags", validation: "Parser tests" }],
    scope: { includes: ["src/parser"], excludes: ["src/parser/private"] }, constraints: ["Keep public API stable"],
    risk: "low", suitability: "eligible", profile: "bug-fix", status: "in_progress", selected_knowledge: [],
    selected_guardrails: { catalog_version: framework.guardrailCatalog.catalogVersion,
      catalog_hash: framework.guardrailCatalog.catalogHash, rules: ["PG-001"], unsatisfied: [] },
    capability_profile: "parent-only", validation_expectations: ["Parser tests pass"],
    independent_review: { required: true, reviewer_context: null }, human_clarifications: [],
    budget: { max_fix_cycles: 3, max_parallel_workers: 1, max_duration_minutes: 45, fix_cycles_used: 1 },
    external_actions_excluded: ["deploy"], history: [{ status: "in_progress", at: start, reason: "Started" }], dry_run: false,
  };
  const result = { ...parseGoalArtifact(framework.readText("templates/goal-result.md")), goal_id: goal, final_status: "in_progress" };
  function launch(scope = ["src/parser/args"], overrides: Record<string, unknown> = {}) {
    write(location.ns.projectDir + "/goals/" + goal + "/result.md", "```yaml\n" + stringify({ ...result, ...overrides }) + "```\n");
    write(location.ns.projectDir + "/goals/" + goal + "/goal.md", "```yaml\n" + stringify(contract) + "```\n");
    return workflowContext(location, "goal", { agent, goal, edit: true }, scope);
  }
  const evidence = launch();
  assert.ok(evidence.includes(goal));
  const original = contract.original_request;
  for (const request of ["Deploy the fix to production", "Redesign authentication", "Rotate the API keys"]) {
    contract.original_request = request;
    assert.throws(() => launch(), /eligibility/);
  }
  contract.original_request = original;
  contract.validation_expectations.push("Drop the database");
  assert.throws(() => launch(), /eligibility/);
  contract.validation_expectations.pop();
  assert.notEqual(launch(undefined, { unfinished_scope: ["src/parser/args"] }), evidence);
  for (const change of [
    { goal_id: "GOAL-2026-003" }, { final_status: "cancelled" }, { budget_stop_reason: "budget exhausted" },
    { stop_reason: "halt" }, { scope_expanded: true }, { external_actions_performed: ["deploy"] },
    { unsatisfied_guardrails: ["PG-001"] },
  ]) assert.throws(() => launch(undefined, change), /Goal result/);
  for (const scope of [["src/parser"], ["src/parser/private/test"], ["src/parser-new"], ["src/parser/args", "src/other"]]) {
    assert.throws(() => launch(scope), /eligibility/);
  }
  contract.history.push({ status: "cancelled", at: new Date(Date.now() - 30_000).toISOString(), reason: "Cancelled" });
  assert.throws(() => launch(), /history/);
  contract.history.push({ status: "in_progress", at: new Date().toISOString(), reason: "Stale resume" });
  assert.throws(() => launch(), /transition/);
  contract.history.splice(1);
  contract.selected_guardrails.catalog_hash = "stale";
  assert.throws(() => launch(), /eligibility/);
  contract.selected_guardrails.catalog_hash = framework.guardrailCatalog.catalogHash;
  contract.budget.fix_cycles_used = 3;
  assert.throws(() => launch(), /budget/);
  contract.budget.max_fix_cycles = 9;
  assert.throws(() => launch(), /budget/);
  contract.budget.fix_cycles_used = 2;
  contract.history.unshift({ status: "in_progress", at: new Date(Date.now() - 46 * 60000).toISOString(), reason: "Previous run" });
  assert.throws(() => launch(), /budget/);
  contract.history = [];
  assert.throws(() => launch(), /budget/);
});
