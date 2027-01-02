import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, parseDocument, stringify as stringifyYaml } from "yaml";
import { loadFramework } from "../config/framework-loader.js";
import { resolveRepositoryRoutes } from "../context/repository-router.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath } from "../framework/paths.js";
import {
  completePhaseChangeReview,
  createPhaseChangeBaseline,
  type AuthorizedWrite,
  type CaptureRepository,
  type PhaseChangeBaseline,
} from "../lifecycle/phase-change-review.js";
import { isAiIdentity } from "../lifecycle/task-closure.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";
import { renderPhaseChangeReview } from "../rendering/phase-change-review.js";
import { buildPhaseEndDirective, loadPhaseSummary, phaseSummaryAgents, renderPhaseSummaryMarkdown, type PhaseSummary } from "../reporting/phase-summary.js";
import type { Deps } from "../types/index.js";
import { CliError } from "../types/index.js";
import { applyStaged } from "../utils/filesystem.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

const PHASES = new Set(["requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "review"]);
const STATUSES = new Set(["pending", "passed", "failed", "conditionally-passed", "waived-by-human", "skipped"]);
const PHASE_ARTIFACT: Record<string, string> = {
  requirements: "requirements.md", analysis: "analysis.md", clarification: "clarification.md",
  plan: "plan.md", tasks: "tasks.md", implementation: "implementation.md", testing: "testing.md", review: "review.md",
};

export interface PhaseChangeStartOptions {
  task: string;
  phase: string;
  repo: string[];
  authorizedWrite: string[];
  resume: boolean;
  json: boolean;
}

export interface PhaseChangeEndOptions {
  task: string;
  phase: string;
  status: string;
  repo: string[];
  json: boolean;
}

interface PhaseContext {
  root: string;
  ns: NamespaceContext;
  runtimeFile: string;
  runtimeRel: string;
  runtime: any;
  manifest?: any;
  enabledAgents: string[];
  repositories: CaptureRepository[];
  controlRepoId: string;
}

function validateIdentity(task: string, phase: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(task)) throw new CliError("Invalid task ID for phase-change review.");
  if (phase === "human_review") throw new CliError("Human review has no phase-end step. The engineer's decision is recorded with the approve workflow ($poimen-approve in Codex, /poimen-approve elsewhere), or with `poimen approve` / `poimen abandon` in a normal terminal.");
  if (!PHASES.has(phase)) throw new CliError(`Unsupported lifecycle phase for phase-change review: ${phase}.`);
}

function parseRepoArgs(values: readonly string[]): Array<{ repo_id: string; root: string }> {
  return values.map((value) => {
    const separator = value.indexOf("=");
    if (separator < 1 || separator === value.length - 1) throw new CliError(`Invalid --repo-path value (expected repo-id=path): ${value}`);
    const repo_id = value.slice(0, separator);
    if (!/^[a-z][a-z0-9-]{1,31}$/.test(repo_id)) throw new CliError(`Invalid repository ID in --repo-path: ${repo_id}`);
    const root = fs.realpathSync.native(path.resolve(value.slice(separator + 1)));
    return { repo_id, root };
  });
}

function loadPhaseContext(cwd: string, task: string, phase: string, repoArgs: readonly string[]): PhaseContext {
  validateIdentity(task, phase);
  const root = path.resolve(cwd);
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Phase-change review requires a configured Poimen repository.");
  const { ns } = discovery;
  const project = readBoundedYaml(path.join(root, projectPath(ns, "project.yaml"))) as any;
  const localFile = path.join(root, localPath(ns, "config.yaml"));
  const local = fs.existsSync(localFile) ? readBoundedYaml(localFile) as any : {};
  const manifestFile = path.join(root, ns.tasksDir, task, "manifest.yaml");
  const manifest = fs.existsSync(manifestFile) ? readBoundedYaml(manifestFile) as any : undefined;
  if (manifest !== undefined && manifest?.task?.id !== task) throw new CliError(`Task manifest identity mismatch: ${task}.`);
  const runtimeRel = localPath(ns, `tasks/${task}/runtime.yaml`);
  const runtimeFile = path.join(root, runtimeRel);
  const runtime = fs.existsSync(runtimeFile)
    ? readBoundedYaml(runtimeFile) as any
    : { schema_version: 1, task_id: task, worktrees: [], phase_executions: [], phase_change_reviews: [] };
  if (runtime?.task_id !== task) throw new CliError(`Task runtime identity mismatch: ${task}.`);
  const supplied = parseRepoArgs(repoArgs);
  let resolved = supplied;
  if (!resolved.length) {
    if (!manifest) throw new CliError("Requirements phase capture needs at least one --repo-path repo-id=path before its manifest exists.");
    const affected = (manifest.repos?.affected ?? []).filter((entry: any) => entry?.change_expected !== false).map((entry: any) => entry.name);
    const primary = manifest.repos?.primary;
    const supporting = affected.filter((repoId: string) => repoId !== primary);
    const routes = resolveRepositoryRoutes({ controlRoot: root, namespace: ns.id, project, local, taskRuntime: runtime, repositories: { primary, supporting } });
    if (routes.blocked.length || routes.unavailable.length) throw new CliError(`Could not resolve every task repository for phase-change review: ${[...routes.blocked, ...routes.unavailable].join(", ")}`);
    resolved = routes.routes.map((route) => ({ repo_id: route.repoId, root: route.root }));
  }
  const controlRepoId = project.repo?.id;
  if (!resolved.some((repo) => repo.repo_id === controlRepoId)) resolved.push({ repo_id: controlRepoId, root });
  const repositories = resolved.map((repo) => ({
    repo_id: repo.repo_id,
    root: repo.root,
    include_ignored: repo.root === fs.realpathSync.native(root) ? [ns.localDir] : [],
    normalized_runtime_paths: repo.root === fs.realpathSync.native(root) ? [runtimeRel] : [],
    virtual_files: repo.root === fs.realpathSync.native(root) && !fs.existsSync(runtimeFile)
      ? { [runtimeRel]: stringifyYaml(runtime, { lineWidth: 0 }) }
      : undefined,
  }));
  return { root, ns, runtimeFile, runtimeRel, runtime, manifest, enabledAgents: phaseSummaryAgents(project), repositories, controlRepoId };
}

function taskArtifactRules(context: PhaseContext, task: string, phase: string): AuthorizedWrite[] {
  const base = `${context.ns.tasksDir}/${task}`;
  const local = localPath(context.ns, `tasks/${task}`);
  const rules: AuthorizedWrite[] = [
    { repo_id: context.controlRepoId, pattern: `${base}/manifest.yaml`, responsibility: "lifecycle-artifact", why: "Lifecycle state and phase result", review_focus: "Phase status, scope, and evidence references" },
    { repo_id: context.controlRepoId, pattern: `${base}/${PHASE_ARTIFACT[phase]}`, responsibility: "lifecycle-artifact", why: "Phase execution record", review_focus: "Phase findings and evidence" },
    { repo_id: context.controlRepoId, pattern: context.runtimeRel, responsibility: "local-runtime", why: "Machine-local phase execution record", review_focus: "Runtime metadata only; no secrets" },
    { repo_id: context.controlRepoId, pattern: `${local}/effective-guardrails.yaml`, responsibility: "local-runtime", why: "Expanded effective guardrails for this execution", review_focus: "Machine-local rules only; no secrets" },
    { repo_id: context.controlRepoId, pattern: `${local}/envelopes/*.yaml`, responsibility: "local-runtime", why: "Bounded worker envelopes for this task", review_focus: "Worker scope and permissions" },
    { repo_id: context.controlRepoId, pattern: `${local}/context-telemetry.jsonl`, responsibility: "local-runtime", why: "Written by poimen context resolve", review_focus: "Machine-local context telemetry" },
    { repo_id: context.controlRepoId, pattern: `${local}/skill-routing.jsonl`, responsibility: "local-runtime", why: "Written by poimen context resolve when a skill matches", review_focus: "Machine-local routing evidence" },
  ];
  if (phase === "testing" || phase === "implementation" || phase === "review") {
    rules.push({ repo_id: context.controlRepoId, pattern: `${local}/**`, responsibility: "local-runtime", why: "Machine-local evidence produced by the phase", review_focus: "Evidence identity and relevance; contents remain local" });
  }
  if (phase === "implementation") {
    const impacts = context.manifest?.repository_knowledge_impact?.repos ?? [];
    if (impacts.length) for (const impact of impacts) for (const document of impact.affected_documents ?? []) {
      rules.push({ repo_id: impact.repo_id, pattern: document, responsibility: "project-knowledge", why: "Approved stable project-knowledge impact", review_focus: "Knowledge accuracy" });
    }
    else for (const document of context.manifest?.repository_knowledge_impact?.affected_documents ?? []) {
      rules.push({ repo_id: context.manifest?.repos?.primary, pattern: document, responsibility: "project-knowledge", why: "Approved stable project-knowledge impact", review_focus: "Knowledge accuracy" });
    }
  }
  return rules;
}

function parseAuthorizedWrites(values: readonly string[]): AuthorizedWrite[] {
  return values.map((value) => {
    const separator = value.indexOf("=");
    if (separator < 1 || separator === value.length - 1) throw new CliError(`Invalid --authorized-write value (expected repo-id=relative-glob): ${value}`);
    return {
      repo_id: value.slice(0, separator), pattern: value.slice(separator + 1).replaceAll("\\", "/"), responsibility: "repository",
      why: "Approved phase scope", review_focus: "Behavior, compatibility, and task acceptance criteria",
    };
  });
}

function validateAndWriteRuntime(context: PhaseContext): void {
  const framework = loadFramework();
  new SchemaValidator(framework).assertValid("task-runtime.schema.json", context.runtime, context.runtimeRel);
  applyStaged(context.root, [{ relPath: context.runtimeRel, content: stringifyYaml(context.runtime, { lineWidth: 0 }) }]);
}

const PLACEHOLDER_WORDS = new Set(["the", "a", "requesting", "initiating", "current", "unknown", "human", "user", "engineer", "requester", "owner", "synthetic", "test", "response"]);

/** The manifest is agent-authored: Auto Mode records must name a person, not a role or an AI. */
function assertHumanNames(manifest: any, manifestRel: string): void {
  if (manifest?.lifecycle?.execution_mode !== "auto") return;
  for (const field of ["authorized_by", "resumed_by"]) {
    const value = manifest.lifecycle.auto_run?.[field];
    if (typeof value !== "string") continue;
    const words = value.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
    if (!isAiIdentity(value) && !words.every((word) => PLACEHOLDER_WORDS.has(word))) continue;
    throw new CliError(`lifecycle.auto_run.${field} must name the person, not "${value}". Set it in ${manifestRel} to the output of \`git config user.name\` (ask the engineer if that is empty), then rerun this command. If that name is itself a placeholder, ask the engineer for their name and set it with \`git config user.name "<name>"\`.`);
  }
}

/**
 * True when this phase-end runs inside Claude Code with the Poimen summary hook installed and on:
 * the engineer then already sees the summary, so the agent should not paste it again.
 */
export function summaryHookShows(root: string, env: Record<string, string | undefined> = process.env): boolean {
  if (env.CLAUDECODE !== "1" || env.POIMEN_SUMMARY_HOOK === "off") return false;
  try {
    return readBoundedText(path.join(root, ".claude", "settings.json"), 1024 * 1024, ".claude/settings.json", { noFollow: true })
      .includes("poimen context summary-hook");
  } catch { return false; }
}

/** Records the pause the directive orders, so a session that ends here still shows it is waiting. */
function persistPause(context: PhaseContext, task: string, phase: string, next: string): void {
  const prefix = "NEXT (auto, paused): stop and ask the engineer: ";
  if (!next.startsWith(prefix) || context.manifest?.lifecycle?.auto_run?.status !== "running") return;
  const relPath = `${context.ns.tasksDir}/${task}/manifest.yaml`;
  const document = parseDocument(readBoundedText(path.join(context.root, relPath), MAX_REPOSITORY_TEXT_BYTES, "phase-change-command.ts input"));
  const auto = ["lifecycle", "auto_run"];
  document.setIn([...auto, "status"], "paused");
  document.setIn([...auto, "paused_at_phase"], phase);
  document.setIn([...auto, "pause_reason"], next.slice(prefix.length).replace(/\.$/, ""));
  applyStaged(context.root, [{ relPath, content: document.toString({ lineWidth: 0 }) }]);
}

export function runPhaseChangeStartCommand(cwd: string, opts: PhaseChangeStartOptions, deps: Pick<Deps, "out" | "now">): number {
  const context = loadPhaseContext(cwd, opts.task, opts.phase, opts.repo ?? []);
  if (context.runtime.active_phase_change) {
    const active = context.runtime.active_phase_change as PhaseChangeBaseline;
    if (opts.resume && active.phase === opts.phase) {
      deps.out(opts.json ? JSON.stringify({ status: "resumed", execution_id: active.execution_id, phase: active.phase }) : `Phase change baseline resumed: ${active.execution_id}`);
      return 0;
    }
    throw new CliError(`An unfinished phase-change baseline already exists for ${active.phase}; resume or complete that execution before starting another.`);
  }
  const authorized = [...taskArtifactRules(context, opts.task, opts.phase), ...parseAuthorizedWrites(opts.authorizedWrite ?? [])];
  context.runtime.active_phase_change = createPhaseChangeBaseline(opts.phase, context.repositories, authorized, deps.now());
  context.runtime.phase_change_reviews ??= [];
  validateAndWriteRuntime(context);
  const active = context.runtime.active_phase_change as PhaseChangeBaseline;
  deps.out(opts.json ? JSON.stringify({ status: "captured", execution_id: active.execution_id, phase: active.phase }) : `Phase change baseline captured: ${active.execution_id}`);
  return 0;
}

export function runPhaseChangeEndCommand(cwd: string, opts: PhaseChangeEndOptions, deps: Pick<Deps, "out" | "now">): number {
  if (!STATUSES.has(opts.status)) throw new CliError(`Unsupported phase status for phase-change review: ${opts.status}. Allowed: ${[...STATUSES].join(", ")}.`);
  const context = loadPhaseContext(cwd, opts.task, opts.phase, opts.repo ?? []);
  const baseline = context.runtime.active_phase_change as PhaseChangeBaseline | undefined;
  if (!baseline || baseline.phase !== opts.phase) throw new CliError(`No active phase-change baseline exists for ${opts.phase}.`);
  assertHumanNames(context.manifest, `${context.ns.tasksDir}/${opts.task}/manifest.yaml`);
  // A phase cannot be reported as passed while its task manifest violates the schema: the agent
  // authors the manifest, so completion is gated on deterministic validation here.
  if (context.manifest && (opts.status === "passed" || opts.status === "conditionally-passed")) {
    try {
      new SchemaValidator(loadFramework()).assertValid("task-manifest.schema.json", context.manifest, `${context.ns.tasksDir}/${opts.task}/manifest.yaml`);
    } catch (error) {
      throw new CliError(`Task manifest is schema-invalid, so phase "${opts.phase}" cannot be recorded as ${opts.status}. Repair ${context.ns.tasksDir}/${opts.task}/manifest.yaml and rerun this command. ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const review = completePhaseChangeReview(baseline, context.repositories, opts.status, deps.now());
  context.runtime.phase_change_reviews = [...(context.runtime.phase_change_reviews ?? []), review];
  delete context.runtime.active_phase_change;
  validateAndWriteRuntime(context);
  let summary: PhaseSummary | null = null;
  let unavailableReason: string | undefined;
  let markdown = "Phase summary unavailable: check the task records.";
  try {
    const loaded = loadPhaseSummary(cwd, opts.task, { phase: opts.phase, phaseEnd: true });
    if (!opts.json) markdown = renderPhaseSummaryMarkdown(loaded);
    summary = loaded;
  } catch (error) {
    unavailableReason = error instanceof Error ? error.message : String(error);
    // The file review is already persisted and remains available when summary records cannot be read.
  }
  const next = buildPhaseEndDirective({
    manifest: context.manifest, phase: opts.phase, summary, enabledAgents: context.enabledAgents, skillPrefix: context.ns.skillPrefix, unavailableReason,
  });
  persistPause(context, opts.task, opts.phase, next);
  const stop = !next.startsWith("NEXT (auto):");
  // At a stop the full summary is always pasted: if the hook did not run, nothing else would show it.
  const show = !stop && summaryHookShows(context.root)
    ? "SHOW: The Poimen hook has already shown the engineer this phase summary. Do not paste it again. In your next visible message, name the phase that ended and repeat each item under Needs your attention, in one line each. Then load the next phase's workflow file and keep executing in the same task as directed by NEXT."
    : "SHOW: Tool output is collapsed in the chat. Paste the phase summary above unchanged as your next visible assistant message to the engineer, before any other tool call or text. Include the phase heading, Needs your attention, and What next. If you need to recover it, run `poimen task summary --last`."
    + (stop ? " Your final reply to the engineer must begin with the phase heading and the full summary, then the question if a decision is needed."
      : " After posting the summary, load the next phase's workflow file and keep executing in the same task as directed by NEXT.");
  deps.out(opts.json ? JSON.stringify({ ...review, summary, show, next }) : [renderPhaseChangeReview(review), markdown, `${show}\n${next}`].join("\n\n"));
  return 0;
}
