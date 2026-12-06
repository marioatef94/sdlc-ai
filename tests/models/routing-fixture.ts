import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse, stringify } from "yaml";
import { loadFramework } from "../../src/config/framework-loader.js";
import { capabilityProfiles } from "../../src/models/configuration.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { makeDeps, makeRepo } from "../helpers.js";

/** Shared fixtures for the routing test files (split to keep each file within the per-file test timeout). */

export const ctx = loadFramework();
export const project = { ai_agents: { codex: { enabled: true }, "claude-code": { enabled: true } } };
export const state = () => ({ installed: true, available: true, verification_status: "passed", model_mapping: Object.fromEntries(capabilityProfiles.map(c => [c, `local-${c}`])), model_mapping_verification: Object.fromEntries(capabilityProfiles.map(c => [c, { status: "passed", verified_at: "2026-10-04T00:00:00Z" }])) });
/** Claude Code's Agent tool takes model aliases per invocation, so its fixture maps capabilities to aliases. */
export const claudeState = () => ({ ...state(), model_mapping: Object.fromEntries(capabilityProfiles.map(c => [c, c === "fast-bounded-worker" ? "haiku" : c === "balanced-engineering" ? "sonnet" : "opus"])) });
export const local = () => ({ agents: { codex: state(), "claude-code": state() } });
/** Temporary repositories created by `fixture`; each test file cleans them up in its own afterEach. */
export const dirs: string[] = [];

export async function fixture(mode: "auto" | "manual" = "auto", createTask = true, agent: "codex" | "claude-code" = "codex") {
  const root = makeRepo(); dirs.push(root);
  assert.equal(spawnSync("git", ["init", "-q", "-b", "master"], {cwd:root}).status, 0);
  const t = makeDeps({ probeVersion: () => ({ ok: true, output: "codex 0.145.0" }) });
  assert.equal(await runConfigCommand(root, { agent: [agent], taskHistory: "tracked", dryRun: false, yes: true }, t.deps), 0, JSON.stringify({ errors: t.errors, conflicts: t.output.filter(line => /CONFLICT/.test(line)) }));
  const write = (rel: string, value: any) => { const file = path.join(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, stringify(value)); };
  const lp = ".poimen-local/config.yaml";
  const l = parse(fs.readFileSync(path.join(root, lp), "utf8")); l.agents[agent] = agent === "claude-code" ? claudeState() : state(); write(lp, l);
  const manifest = parse(ctx.readText(".poimen/templates/task-manifest.yaml"));
  const configuredProject = parse(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
  manifest.repos.primary = configuredProject.repo.id;
  fs.mkdirSync(path.join(root, ".poimen-project/knowledge"), { recursive: true });
  fs.writeFileSync(path.join(root, ".poimen-project/knowledge/index.md"), `---\nlayout: repo-feature-oriented\nrepo_id: ${configuredProject.repo.id}\nscan_mode: full\ncoverage: isolated routing fixture\nstatus: draft\ntrust: draft\n---\n`);
  manifest.task.id = "ROUTE-1"; manifest.lifecycle.current_phase = "implementation"; manifest.lifecycle.execution_mode = mode;
  manifest.lifecycle.workflow_selection = { kind: "custom", mode, selected: ["requirements", "plan", "implementation", "ai_review", "human_review"], status: { requirements: "completed", analysis: "skipped", clarification: "skipped", plan: "completed", tasks: "skipped", implementation: "in-progress", testing: "skipped", ai_review: "pending", human_review: "pending" }, amendments: [] };
  for (const phase of ["analysis", "clarification", "tasks", "testing"]) manifest.phases[phase] = "skipped";
  if (mode === "auto") Object.assign(manifest.lifecycle.auto_run, { status: "running", authorized_by: "Fixture human", authorized_at: t.deps.now(), source_reference: "test fixture" });
  manifest.repository_knowledge_impact = { required: false, affected_documents: [], reason: "fixture" };
  if (createTask) write(".poimen-project/tasks/ROUTE-1/manifest.yaml", manifest);
  // Configured render path must remove native effort pins before dispatch.
  assert.equal(await runConfigCommand(root, { agent: [agent], taskHistory: "tracked", dryRun: false, yes: true }, t.deps), 0, JSON.stringify({ errors: t.errors, conflicts: t.output.filter(line => /CONFLICT/.test(line)) }));
  return { root, t, write, manifest, configuredProject };
}

export const manifestRel = ".poimen-project/tasks/ROUTE-1/manifest.yaml";
export const runtimeRel = ".poimen-local/tasks/ROUTE-1/runtime.yaml";
export const localRel = ".poimen-local/config.yaml";
export const read = (root: string, rel: string) => parse(fs.readFileSync(path.join(root, rel), "utf8"));
export const contextOptions = (phase = "implementation") => ({task:"ROUTE-1",phase,activeAgent:"codex",topic:[],changedPath:[],read:["src/**"],write:["src/**"],objective:"Execute bounded approved phase",artifact:`.poimen-project/tasks/ROUTE-1/${phase}.md`,json:true});
