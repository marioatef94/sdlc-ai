import * as fs from "node:fs";
import { execFileSync } from "node:child_process";
import { devNull } from "node:os";
import { dirname } from "node:path";
import { stringify } from "yaml";
import type { PoimenCommand } from "../cli-routing.js";
import { loadFramework } from "../config/framework-loader.js";
import {
  assessGoalSuitability, assertGoalStatusTransition, evaluateGoalBudget, nextGoalId,
  parseGoalArtifact, parseGoalInvocation, validateGoalSemantics, type GoalContract,
} from "../goal/execution.js";
import { installation } from "../guarded/local.js";
import { authority, guardPath } from "../guarded/policy.js";
import { workflowContext } from "../guarded/workflow.js";
import { CliError, type Deps } from "../types/index.js";
import { assertNoSymlinkTargets, readBoundedText, resolveManagedPath } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { assertHumanDecisionContext } from "./approve-command.js";

interface Flags {
  request?: string; fromFile?: string; scope?: string[]; criterion?: string[];
  validation?: string[]; risk?: string; goal?: string; dryRun?: boolean;
}

export function registerGoal(program: PoimenCommand, deps: Deps) {
  const goal = program.command("goal").description("Prepare a bounded Goal for a Guarded session");
  const append = (value: string, prior: string[]) => [...prior, value];
  goal.command("start").description("Review and create a Goal contract")
    .option("--request <text>", "focused request, instead of --from-file")
    .option("--from-file <path>", "repository text file, instead of --request")
    .option("--scope <path>", "literal file or directory (required, repeatable)", append)
    .option("--criterion <text>", "observable completion criterion (required, repeatable)", append)
    .option("--validation <text>", "one validation per criterion, in order (required, repeatable)", append)
    .option("--risk <level>", "risk floor: low, medium, high or critical")
    .option("--dry-run", "preview without writing files")
    .action((flags: Flags) => runGoalCommand(process.cwd(), "start", flags, deps));
  goal.command("resume").description("Revalidate a running Goal without resetting its budget")
    .requiredOption("--goal <id>", "existing Goal ID")
    .option("--dry-run", "check eligibility without resuming")
    .action((flags: Flags) => runGoalCommand(process.cwd(), "resume", flags, deps));
}

function markdown(title: string, value: unknown) {
  const text = "# " + title + "\n\n```yaml\n" + stringify(value, { lineWidth: 0 }) + "```\n";
  if (Buffer.byteLength(text) > 65536) throw new CliError("Goal artifact exceeds 64 KiB.");
  return text;
}

function prepare(cwd: string, action: "start" | "resume", flags: Flags, at: string) {
  const location = installation(cwd);
  if (!location.configured) throw new CliError("Goal requires a configured project and local setup.");
  const { root, ns } = location;
  const base = ns.projectDir + "/goals";
  assertNoSymlinkTargets(root, [ns.projectDir, base, ns.projectDir + "/project.yaml"]);
  const path = (rel: string) => resolveManagedPath(root, rel);
  const read = (rel: string) => readBoundedText(path(rel), 65536, rel, { noFollow: true });
  const framework = loadFramework();
  const schemas = new SchemaValidator(framework);
  const project = readBoundedYaml(path(ns.projectDir + "/project.yaml"));
  schemas.assertValid("project.schema.json", project, "Goal project");
  if (project.namespace.id !== ns.id || project.goal?.enabled === false) throw new CliError("Goal is disabled or project identity differs.");
  const agent = location.install.agents.find(id => project.ai_agents?.[id]?.enabled === true);
  if (!agent) throw new CliError("Enable a common project and local agent before starting a Goal.");
  // Match the same runtime, repository and agent checks used by Guarded launch.
  workflowContext(location, "iterate", { agent }, []);
  const policy = project.goal ?? { max_fix_cycles: 3, max_parallel_workers: 3, max_duration_minutes: 45, require_independent_review: true };
  const existing = fs.existsSync(path(base)) ? fs.readdirSync(path(base)) : [];
  const id = action === "start" ? nextGoalId(existing, new Date(at).getUTCFullYear())
    : parseGoalInvocation(["--resume", flags.goal ?? ""]).resumeId!;
  const dir = base + "/" + id;
  const goalPath = dir + "/goal.md";
  const resultPath = dir + "/result.md";
  assertNoSymlinkTargets(root, [dir, goalPath, resultPath]);
  if (policy.committed_artifacts === false) {
    for (const file of [goalPath, resultPath]) {
      try { execFileSync("git", ["-c", "core.fsmonitor=false", "check-ignore", "-q", "--", file], {
        cwd: root, timeout: 5000, stdio: "ignore", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: "1" },
      }); } catch { throw new CliError("Project policy requires ignored Goal artifacts. Check ignore rules for " + base + "/."); }
    }
  }
  const saved = action === "resume" ? parseGoalArtifact(read(goalPath)) : undefined;
  if (action === "resume") schemas.assertValid("goal.schema.json", saved, "Goal");
  const scope = saved ? (saved.scope as { includes: string[] }).includes : (flags.scope ?? []).map(file => file.replace(/\/$/, ""));
  if (!scope.length || scope.some(file => !file.trim() || /[*?\[\]{}!]/.test(file))) throw new CliError("Provide a literal --scope path.");
  for (const file of scope) guardPath(location, file);
  const { context, policyRevision, validate } = authority(location, scope);
  const result = parseGoalArtifact(saved ? read(resultPath) : framework.readText("templates/goal-result.md")) as unknown as Record<string, unknown>;
  let goal: GoalContract;
  if (saved) {
    schemas.assertValid("goal-result.schema.json", result, "Goal result");
    if (result.goal_id !== id || result.final_status !== "in_progress" || result.stop_reason || result.budget_stop_reason ||
        (result.unsatisfied_guardrails as string[]).length || result.scope_expanded || (result.external_actions_performed as string[]).length) {
      throw new CliError("Reconcile the Goal result before resuming.");
    }
    workflowContext(location, "goal", { goal: id, agent, edit: true }, scope);
    goal = saved;
  } else {
    const invocation = parseGoalInvocation([
      ...(flags.request === undefined ? [] : [flags.request]),
      ...(flags.fromFile === undefined ? [] : ["--from-file", flags.fromFile]),
      ...(flags.risk === undefined ? [] : ["--risk", flags.risk]),
    ]);
    if (invocation.mode !== "new" || (!invocation.request && !invocation.fromFile)) throw new CliError("Provide a Goal request.");
    if (invocation.fromFile) guardPath(location, invocation.fromFile);
    const request = (invocation.fromFile ? read(invocation.fromFile) : invocation.request!).trim();
    const criteria = flags.criterion ?? [];
    const validations = flags.validation ?? [];
    if (!criteria.length || criteria.length !== validations.length) throw new CliError("Pair every --criterion with one --validation.");
    const budgetProblem = evaluateGoalBudget(policy, { fixCycles: 0, elapsedMinutes: 0, repeatedBlockerCount: 0 });
    if (budgetProblem) throw new CliError(budgetProblem);
    const catalog = framework.guardrailCatalog;
    const status = flags.dryRun ? "dry_run_completed" : "in_progress";
    assertGoalStatusTransition("preparing", status);
    goal = {
      ...parseGoalArtifact(framework.readText("templates/goal.md")),
      id, title: request.split(/\r?\n/)[0]!.slice(0, 120), original_request: request,
      completion_criteria: criteria.map((criterion, i) => ({
        id: "GC-" + String(i + 1).padStart(3, "0"), criterion: criterion.trim(), validation: validations[i]!.trim(),
      })),
      scope: { includes: scope, excludes: [] }, constraints: ["Only propose scoped changes through the Guarded session."],
      status, risk: invocation.requestedRisk ?? "low", dry_run: !!flags.dryRun,
      selected_knowledge: context.knowledge.map(doc => ({ path: doc.path, reason: "Guarded context for the selected paths" })),
      selected_guardrails: { catalog_version: catalog.catalogVersion, catalog_hash: catalog.catalogHash,
        rules: context.rules.map(rule => rule.split(" ")[0]), unsatisfied: [] },
      validation_expectations: [...new Set(validations.map(v => v.trim()))],
      independent_review: { required: policy.require_independent_review, reviewer_context: null },
      budget: { max_fix_cycles: policy.max_fix_cycles, max_duration_minutes: policy.max_duration_minutes,
        max_parallel_workers: policy.max_parallel_workers, fix_cycles_used: 0 },
      history: [{ status: "preparing", at, reason: "Scope and policy checked." },
        { status, at, reason: flags.dryRun ? "Preview only." : "Human confirmed the Goal in the host terminal." }],
    };
    result.goal_id = id;
    result.final_status = status;
    (result.independent_review as { required: boolean }).required = policy.require_independent_review;
    result.unfinished_scope = scope;
  }
  const request = goal.original_request;
  const evidence = [request, ...scope, ...goal.completion_criteria.flatMap(c => [c.criterion, c.validation])].join(" ");
  validate(scope[0]!, evidence);
  if (evidence.includes("```") || evidence.includes("\ufffd")) throw new CliError("Use plain UTF-8 Goal input.");
  const assessment = assessGoalSuitability({
    request, deployment: /\b(deploy|push|publish|release|merge)\b/i.test(goal.completion_criteria.map(c => c.validation).join(" ")),
    credentialsChange: /\b(change|rotate|replace|reset)\b.*\b(credentials?|secrets?|passwords?|api keys?)\b/i.test(evidence),
    authRedesign: /\b(redesign|rewrite)\b.*\b(auth|authentication|authorization)\b/i.test(evidence),
    materialArchitectureChange: /\b(architectural overhaul|redesign architecture|breaking change|database migration|production infrastructure)\b/i.test(evidence),
  }, goal.risk);
  if (assessment.suitability !== "eligible") throw new CliError(assessment.reasons.join(" "));
  if (!saved) Object.assign(goal, { suitability: assessment.suitability, profile: assessment.profile, risk: assessment.risk });
  const contract = markdown("Goal " + id, goal);
  const report = markdown("Goal result " + id, result);
  schemas.assertValid("goal.schema.json", parseGoalArtifact(contract), "Goal");
  schemas.assertValid("goal-result.schema.json", parseGoalArtifact(report), "Goal result");
  validateGoalSemantics(goal, saved ? [] : existing);
  return { root, dir, id, contract, report, policyRevision, agent, warnings: context.warnings };
}

export async function runGoalCommand(cwd: string, action: "start" | "resume", flags: Flags, deps: Deps, env = process.env) {
  const at = deps.now();
  const plan = prepare(cwd, action, flags, at);
  deps.out(plan.contract);
  for (const warning of plan.warnings) deps.out(warning);
  if (flags.dryRun) { deps.out("Dry run. No files were changed."); return; }
  await assertHumanDecisionContext({ command: "poimen goal " + action, decision: action + " the Goal",
    question: `Confirm ${action} for ${plan.id} with the displayed scope and criteria? [y/N]`, terminalOnly: true }, deps, env);
  if (JSON.stringify(prepare(cwd, action, flags, at)) !== JSON.stringify(plan)) throw new CliError("Goal inputs changed during confirmation. Review again.");
  if (action === "start") {
    const dir = resolveManagedPath(plan.root, plan.dir);
    fs.mkdirSync(dirname(dir), { recursive: true });
    // Reserve a fresh directory. Write the launchable contract last and never overwrite an existing artifact.
    fs.mkdirSync(dir);
    fs.writeFileSync(dir + "/result.md", plan.report, { flag: "wx", mode: 0o600 });
    fs.writeFileSync(dir + "/goal.md", plan.contract, { flag: "wx", mode: 0o600 });
  }
  deps.out(`${plan.id} is in progress. Use a scoped Iterate session with ${plan.agent} and pass --workflow goal --goal ${plan.id} to poimen launch.`);
}
