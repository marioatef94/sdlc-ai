import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { getAdapter } from "../adapters/registry.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath } from "../framework/paths.js";
import { CliError } from "../types/index.js";
import { safeDisplayText } from "../utils/public-text.js";
import { openFindingSeverities, parseReviewVerdict, readReviewReport } from "../lifecycle/review-verdict.js";
import { auroraText, type AuroraTone } from "../ui/aurora.js";
import { checkAbandonEligibility, checkApproveEligibility, hasReasonedTasksSkip, isTaskTerminal } from "../lifecycle/task-closure.js";
import { taskTestingReportPath } from "./task-testing-report.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

/**
 * End-of-phase summary (D-093). A deterministic, read-only view built only from the task's own
 * records, so every agent shows the engineer the same facts in the same shape:
 * what happened, what needs attention, what was decided, what changed where, and what to do next.
 */

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export interface PhaseSummary {
  schema_version: 1;
  task: { id: string; title: string; mode: string; risk: string };
  phase: { id: string; label: string; status: string; completed_at: string | null };
  /** Set once `poimen approve` or abandon closed the task; the headline then names the outcome. */
  disposition?: "approved" | "abandoned";
  progress: Array<{ phase: string; label: string; status: string; current: boolean }>;
  next: { phase: string | null; label: string };
  attention: Array<{ severity: Severity; text: string }>;
  decisions: Array<{ gate: string; status: string; by: string | null; items: string[] }>;
  risks: Array<{ severity: Severity; text: string }>;
  repositories: Array<{
    id: string;
    branch: string | null;
    changes: Array<{ change: string; path: string; expected: boolean; kind: string }>;
    hidden_local: number;
  }>;
  next_actions: Array<{ label: string; detail?: string; commands: Array<{ agent: string; command: string }> }>;
}

const PHASES: Array<{ key: string; label: string; command: string | null; aliases: string[] }> = [
  { key: "requirements", label: "Requirements", command: "requirements", aliases: ["requirements"] },
  { key: "analysis", label: "Analysis", command: "analysis", aliases: ["analysis"] },
  { key: "clarification", label: "Clarification", command: "clarify", aliases: ["clarification", "clarify"] },
  { key: "plan", label: "Plan", command: "plan", aliases: ["plan", "readiness_validation", "readiness-validation"] },
  { key: "tasks", label: "Tasks", command: "tasks", aliases: ["tasks"] },
  { key: "implementation", label: "Implementation", command: "implement", aliases: ["implementation", "implement"] },
  { key: "testing", label: "Testing", command: "test", aliases: ["testing", "test"] },
  { key: "ai_review", label: "AI review", command: "reviewer", aliases: ["ai_review", "ai-review", "review", "reviewer"] },
  { key: "human_review", label: "Human review", command: null, aliases: ["human_review", "human-review"] },
];

/** Human approval gate recorded at the end of a phase (manual mode), if any. */
const GATE: Record<string, { gate: string; label: string }> = {
  requirements: { gate: "requirements", label: "the requirements" },
  clarification: { gate: "scope", label: "the scope" },
  plan: { gate: "plan", label: "the plan" },
};

/** Finding states that no longer need the engineer; anything else (e.g. "open", "WARN") is still open. */
const SETTLED = new Set(["pass", "passed", "fixed", "resolved", "closed", "accepted", "accepted-by-human", "dismissed"]);

const DONE = new Set(["passed", "completed", "conditionally-passed", "waived-by-human", "approved"]);

/** What a changed file is to the engineer reviewing it: code and tests first, records last. */
function fileKind(file: string, responsibility: string): string {
  const normalized = file.replace(/\\/g, "/");
  if (responsibility === "local-runtime" && !/\/(requirements|analysis|clarification|plan|tasks|implementation|testing|review)\.md$|\/manifest\.yaml$/.test(normalized)) return "local evidence";
  if (/(^|\/)\.[a-z0-9-]+-(local|project)\/tasks\//.test(normalized) || responsibility === "lifecycle-artifact") return "task record";
  if (/(^|\/)\.[a-z0-9-]+-project\/knowledge\/|(^|\/)knowledge\//.test(normalized) || responsibility === "project-knowledge") return "knowledge";
  if (/(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z0-9]+$|Tests?\.(java|kt|cs)$/i.test(normalized)) return "test";
  return "code";
}

function phaseFor(value: unknown): (typeof PHASES)[number] | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.toLowerCase();
  return PHASES.find((phase) => phase.aliases.includes(normalized));
}

function selectedPhases(selection: unknown): typeof PHASES {
  return Array.isArray(selection) ? PHASES.filter(phase => selection.some(value => phaseFor(value) === phase)) : PHASES;
}

export function phaseSummaryAgents(project: { ai_agents?: Record<string, { enabled?: boolean }> } | null): string[] {
  return Object.entries(project?.ai_agents ?? {}).filter(([, config]) => config?.enabled !== false).map(([id]) => id);
}

function commandsForPhase(command: string, enabledAgents: string[], skillPrefix: string): Array<{ agent: string; command: string }> {
  return enabledAgents.flatMap(agent => {
    const surface = getAdapter(agent)?.commandSurface;
    return surface ? [{ agent: surface.label, command: `${surface.prefix}${skillPrefix}-${command}` }] : [];
  });
}

function blockingAttention(attention: PhaseSummary["attention"]) {
  return attention.find(item => item.severity === "critical") ?? attention.find(item => item.severity === "high");
}

/** A saved running flag cannot override the required checks at a phase boundary. */
function autoPauseReason(manifest: any, phase: string, reported?: string): string | undefined {
  const phases = manifest?.phases ?? {};
  const risk = manifest?.risk?.classification;
  const current = phaseFor(manifest?.lifecycle?.current_phase)?.key;
  if (reported && phases[phase] && reported !== phases[phase]) {
    return `Phase end reported ${reported} but phases.${phase} is ${phases[phase]}; reconcile these results before continuing`;
  }
  if (risk === "high" || risk === "critical") return `Risk is ${risk}; review the risk before continuing`;
  if (phases.readiness_validation === "failed" || (["tasks", "implementation"].includes(current ?? "") && !DONE.has(phases.readiness_validation))) {
    return `Independent readiness validation is ${phases.readiness_validation ?? "unavailable"}; resolve it before continuing`;
  }
  const selection = manifest?.lifecycle?.workflow_selection;
  if (current === "implementation" && selection?.selected?.includes("tasks") && (phases.tasks === "skipped" || selection.status?.tasks === "skipped")
    && !hasReasonedTasksSkip(manifest)) {
    return "Record phases.tasks as skipped and explain the explicit plan in lifecycle.tasks_skip_reason before continuing";
  }
  return undefined;
}

/** Decide the handoff from persisted lifecycle state after the phase's final write. */
export function buildPhaseEndDirective(input: {
  manifest: any;
  phase: string;
  summary: PhaseSummary | null;
  enabledAgents: string[];
  skillPrefix: string;
  /** Why the summary could not be built, when known. */
  unavailableReason?: string;
}): string {
  const { manifest, summary } = input;
  const reason = input.unavailableReason ? safeDisplayText(input.unavailableReason).replace(/[\r\n\u2028\u2029]+/g, " ").trim().replace(/\.$/, "") : "";
  const showSummary = summary ? "Show the summary above verbatim"
    : `Tell the engineer the phase summary could not be built${reason ? ` (${reason})` : ""}; \`poimen task summary --last\` shows it once the task records exist`;
  const then = summary ? ", then ask" : ". Then ask";
  const lifecycle = manifest?.lifecycle;
  const auto = lifecycle?.auto_run;
  const automatic = lifecycle?.execution_mode === "auto";
  const phase = phaseFor(input.phase);
  const current = phaseFor(lifecycle?.current_phase);
  const selection = lifecycle?.workflow_selection;
  const selected = selectedPhases(selection?.selected);
  const phaseStatus = phase && manifest?.phases?.[phase.key];
  const selectionStatus = phase && selection?.status?.[phase.key];
  const completed = DONE.has(phaseStatus ?? selectionStatus) && selectionStatus !== "blocked";
  // A persisted Tasks skip settles that phase; Auto Mode continues past it.
  const settled = completed || (phase?.key === "tasks" && phaseStatus === "skipped" && selectionStatus !== "blocked");
  const position = phase ? selected.indexOf(phase) : -1;
  const next = position < 0 ? undefined : selected.slice(position + 1).find(candidate =>
    manifest?.phases?.[candidate.key] !== "skipped" && selection?.status?.[candidate.key] !== "skipped");
  const attention = summary && blockingAttention(summary.attention);
  const pauseReason = typeof auto?.pause_reason === "string" ? auto.pause_reason.trim() : "";
  const paused = (reason: string) => {
    const text = safeDisplayText(reason).replace(/[\r\n\u2028\u2029]+/g, " ").trim().replace(/\.$/, "");
    return `NEXT (auto, paused): stop and ask the engineer: ${text}.`;
  };
  if (auto?.status === "cancelled") {
    return `NEXT (auto, paused): stop here. ${showSummary}. Auto mode was cancelled.`;
  }
  if (lifecycle?.current_phase === "done" || ["approved", "abandoned"].includes(lifecycle?.disposition?.state)) {
    return `NEXT (${automatic ? "auto, paused" : "manual"}): stop here. ${showSummary}. The task is already closed.`;
  }
  if (automatic && (auto?.status === "paused" || attention)) {
    return paused(pauseReason || attention?.text || "Auto mode is paused; an answer from you is needed");
  }
  const blocker = automatic && auto?.status === "running" && phase && autoPauseReason(manifest, phase.key);
  if (blocker) return paused(blocker);
  if (completed && next?.key === "human_review" && current === next) {
    return `NEXT (human review): all phases done. ${showSummary}${then} the engineer to approve or abandon (record with poimen approve --agent-session after they choose).`;
  }
  if (!automatic) {
    return `NEXT (manual): stop here. ${showSummary}${then} the engineer which "What next" option to take.`;
  }
  if (!settled) return paused(pauseReason || `${phase?.label ?? "The phase"} has no completed result in the manifest`);
  if (auto?.status !== "running") return paused(pauseReason || "The manifest does not record an active auto run");
  if (!summary) return paused("The phase summary is unavailable; check the task records before continuing");
  if (!next?.command || current !== next) return paused("The manifest does not record an eligible next phase");
  const commands = commandsForPhase(next.command, input.enabledAgents, input.skillPrefix).map(item => `${item.agent} ${item.command}`);
  return `NEXT (auto): continue now with ${next.label}${commands.length ? ` (${commands.join(", ")})` : ""}. Do not stop and do not ask: no pause condition is recorded.`;
}

/** Pure builder: every input is a parsed task artifact; missing optional artifacts degrade honestly. */
export function buildPhaseSummary(input: {
  manifest: any;
  runtime?: any;
  testing?: any;
  reviewReport?: string;
  reviewUnreadable?: boolean;
  reviewPath?: string;
  enabledAgents: string[];
  skillPrefix: string;
  phase?: string;
  includeLocal?: boolean;
  phaseEnd?: boolean;
}): PhaseSummary {
  const { manifest, runtime, testing } = input;
  const reviews: any[] = Array.isArray(runtime?.phase_change_reviews) ? runtime.phase_change_reviews : [];
  const requested = input.phase ? phaseFor(input.phase) : undefined;
  if (input.phase && !requested) throw new CliError(`Unknown phase "${input.phase}". Use one of: ${PHASES.map((phase) => phase.key).join(", ")}.`);
  const review = [...reviews].reverse().find((item) => !requested || phaseFor(item?.phase)?.key === requested.key);
  const phase = requested ?? phaseFor(review?.phase) ?? phaseFor(manifest?.lifecycle?.current_phase) ?? PHASES[0]!;
  const phases = manifest?.phases ?? {};
  const currentPhase = phaseFor(manifest?.lifecycle?.current_phase);
  const auto = manifest?.lifecycle?.auto_run;
  const progress = selectedPhases(manifest?.lifecycle?.workflow_selection?.selected).map((item) => ({
    phase: item.key, label: item.label, status: String(phases[item.key] ?? (item.key === "human_review" ? manifest?.approvals?.human_review?.status ?? "pending" : "pending")),
    current: item.key === phase.key,
  }));
  const position = progress.findIndex((item) => item.phase === phase.key);
  const currentPosition = progress.findIndex(item => item.phase === currentPhase?.key);
  const returning = auto?.status === "running" && phases[phase.key] === "failed"
    && currentPhase && currentPosition >= 0 && currentPosition < position;
  const nextEntry = returning ? { phase: currentPhase.key, label: currentPhase.label }
    : progress.slice(position + 1).find(item => item.status !== "skipped" && !DONE.has(item.status));
  const cancelled = auto?.status === "cancelled";
  const lifecycleComplete = manifest?.lifecycle?.current_phase === "done";
  const abandoned = manifest?.lifecycle?.disposition?.state === "abandoned";
  const next = lifecycleComplete ? { phase: null, label: abandoned ? "Abandoned" : "Done" }
    : cancelled ? { phase: null, label: "Cancelled" }
    : nextEntry ? { phase: nextEntry.phase, label: nextEntry.label } : { phase: null, label: "Done" };

  // A closed task: `poimen approve` leaves phases.human_review pending by design, so show the outcome instead.
  const closedState = manifest?.lifecycle?.disposition?.state;
  const closed: "approved" | "abandoned" | undefined = closedState === "approved" || closedState === "abandoned" ? closedState : undefined;
  if (closed) for (const item of progress) if (item.phase === "human_review") item.status = closed;
  const beforeApproving = closed === "approved" ? "Accepted when the task was approved; see" : closed ? "See" : "Read";
  const afterReading = closed ? "" : " before approving";

  // ── Needs your attention ───────────────────────────────────────────────────────
  const attention: PhaseSummary["attention"] = [];
  const gate = GATE[phase.key];
  // A running Auto Mode chain has no routine approval gates: a real one pauses the run first.
  const autoRunning = manifest?.lifecycle?.execution_mode === "auto" && auto?.status === "running";
  const mandatoryPause = autoRunning && autoPauseReason(manifest, phase.key, review?.status);
  if (mandatoryPause) attention.push({ severity: "high", text: safeDisplayText(mandatoryPause) });
  const awaitingApproval = Boolean(!closed && !autoRunning && gate && review && manifest?.approvals?.[gate.gate]?.status === "pending");
  if (awaitingApproval) attention.push({ severity: "medium", text: `Your approval of ${gate!.label} is needed before the next phase` });
  else if (autoRunning && gate && review && manifest?.approvals?.[gate.gate]?.status === "pending") {
    attention.push({ severity: "low", text: `${gate.label} approval is still recorded as pending. Auto Mode should record an eligible gate as not-required, or pause for your approval` });
  }
  if (awaitingApproval) for (const item of progress) if (item.current) item.status = "awaiting-approval";
  const changes: any[] = Array.isArray(review?.changes) ? review.changes : [];
  const unexpected = changes.filter((change) => change?.authorization === "unexpected");
  if (unexpected.length) {
    const short = (file: string) => String(file).replace(/^\.[a-z0-9-]+-(local|project)\/tasks\/[^/]+\//, "task/");
    const repoCount = new Set(unexpected.map((change) => change.repo_id)).size;
    attention.push({ severity: "high", text: `${unexpected.length} change(s) outside this phase's approved scope${repoCount > 1 ? ` in ${repoCount} repositories` : ""}: ${unexpected.slice(0, 3).map((change) => short(change.path)).join(", ")}${unexpected.length > 3 ? ", …" : ""}. Check they are intended before continuing` });
  }
  const findings: any[] = Array.isArray(manifest?.review_findings) ? manifest.review_findings : [];
  const blocked = findings.filter((finding) => String(finding?.status).toUpperCase() === "BLOCKED");
  if (blocked.length) attention.push({ severity: "critical", text: `${blocked.length} blocking review finding(s): ${blocked.map((finding) => safeDisplayText(finding.id ?? finding.title ?? "unnamed")).join(", ")}` });
  const failing = (testing?.test_cases ?? []).filter((test: any) => test?.status === "EXECUTED-FAIL");
  if (failing.length) attention.push({ severity: "high", text: `${failing.length} failing test(s): ${failing.slice(0, 3).map((test: any) => safeDisplayText(test.id ?? test.name ?? "unnamed")).join(", ")}` });
  const notRun = (testing?.test_cases ?? []).filter((test: any) => test?.status === "UNAVAILABLE" || test?.status === "PROPOSED");
  if (notRun.length) attention.push({ severity: "medium", text: `${notRun.length} planned test(s) were not executed (UNAVAILABLE or PROPOSED)` });
  if (auto?.status === "paused") attention.push({ severity: "high", text: `Auto mode paused${auto.paused_at_phase ? ` at ${auto.paused_at_phase}` : ""}: ${safeDisplayText(auto.pause_reason ?? "an answer from you is needed")}` });
  if (phases[phase.key] === "failed" || phases[phase.key] === "blocked") attention.push({ severity: "critical", text: `${phase.label} ${phases[phase.key]}; see the phase artifact for the reason` });
  if (runtime?.active_phase_change) attention.push({ severity: "medium", text: "A phase change review is still open (the phase did not record its end)" });
  const atHumanReview = !cancelled && currentPhase?.key === "human_review";
  const reviewPath = input.reviewPath ?? "review.md";
  const parsedReview = phase.key === "ai_review" || atHumanReview ? parseReviewVerdict(input.reviewReport) : {};
  const verdict = parsedReview.verdict;
  const reviewProblem = input.reviewUnreadable ? undefined : parsedReview.problem;
  const open = findings.filter((finding) => String(finding?.status).toUpperCase() !== "BLOCKED" && !SETTLED.has(String(finding?.status).toLowerCase()));
  if (input.reviewUnreadable && (phase.key === "ai_review" || atHumanReview)) {
    attention.push({ severity: "high", text: `${reviewPath} could not be read safely (too large, or not a regular file); open it${closed ? " to check the review" : " before approving"}` });
  }
  if (reviewProblem) {
    attention.push({ severity: "high", text: `${reviewPath} has no clear AI review verdict (${safeDisplayText(reviewProblem)}). Close every code fence and comment and give the newest "## Verdict" section one STATUS line${closed ? "" : "; approval stays blocked until then"}` });
  }
  if (verdict === "BLOCKED") attention.push({ severity: "critical", text: `AI review verdict is BLOCKED; read ${reviewPath} for the reason` });
  if (open.length || verdict === "WARN" || verdict === "UNAVAILABLE") {
    const names = open.slice(0, 5).map((finding) => safeDisplayText(finding?.id ?? finding?.title ?? "unnamed")).join(", ");
    const severities = openFindingSeverities(input.reviewReport);
    const count = open.length ? `${open.length} open review finding(s): ${names}${open.length > 5 ? ` and ${open.length - 5} more` : ""}` : "";
    const verdictText = verdict === "WARN" || verdict === "UNAVAILABLE" ? `AI review verdict is ${verdict}${count ? ` with ${count}` : ""}` : count;
    // The table in review.md is counted separately from the manifest list, so it is labelled as such.
    const lead = `${verdictText}${severities ? `${verdictText ? "; " : ""}review.md lists ${severities} unresolved` : ""}`;
    attention.push({ severity: verdict === "UNAVAILABLE" ? "high" : "medium", text: `${lead}. ${beforeApproving} ${reviewPath}${afterReading}` });
    for (const item of progress) if (item.phase === "ai_review" && DONE.has(item.status)) item.status = "passed-with-warnings";
  } else if ((phase.key === "ai_review" || atHumanReview) && phases.ai_review === "conditionally-passed" && verdict !== "BLOCKED") {
    attention.push({ severity: "medium", text: `AI review passed with conditions. ${beforeApproving} ${reviewPath}${afterReading}` });
    for (const item of progress) if (item.phase === "ai_review" && DONE.has(item.status)) item.status = "passed-with-warnings";
  }
  if (atHumanReview && !closed) {
    attention.push({ severity: "info", text: "Waiting for your final review: approve or abandon this task (your agent can record it for you after you choose)" });
  }

  // ── Decisions ──────────────────────────────────────────────────────────────────
  const decisions: PhaseSummary["decisions"] = [];
  for (const gate of ["requirements", "scope", "plan", "human_review"]) {
    const record = manifest?.approvals?.[gate];
    if (!record || record.status === "pending") continue;
    const items = (Array.isArray(record.conditions) ? record.conditions : []).map((item: unknown) => safeDisplayText(item));
    decisions.push({ gate: gate.replace("_", " "), status: String(record.status), by: record.decided_by ? safeDisplayText(record.decided_by) : null, items });
  }

  // ── Risks ──────────────────────────────────────────────────────────────────────
  const classification = safeDisplayText(manifest?.risk?.classification || "unassessed");
  const riskSeverity: Severity = classification === "critical" ? "critical" : classification === "high" ? "high" : classification === "medium" ? "medium" : classification === "low" ? "low" : "medium";
  const risks: PhaseSummary["risks"] = [];
  for (const reason of manifest?.risk?.reasons ?? []) risks.push({ severity: riskSeverity, text: safeDisplayText(reason) });
  for (const unknown of manifest?.risk?.blast_radius?.material_unknowns ?? []) risks.push({ severity: "medium", text: `Unknown: ${safeDisplayText(unknown)}` });
  if (!risks.length) risks.push({ severity: riskSeverity, text: `Risk ${classification}` });

  // ── Changed files, grouped by repository ──────────────────────────────────────
  const branches = new Map<string, string>();
  for (const repo of manifest?.source_control?.repositories ?? []) if (repo?.repo_id) branches.set(safeDisplayText(repo.repo_id), safeDisplayText(repo.branch ?? manifest?.source_control?.branch ?? ""));
  const order = ["code", "test", "knowledge", "task record", "local evidence"];
  const byRepo = new Map<string, PhaseSummary["repositories"][number]>();
  for (const change of changes) {
    const id = safeDisplayText(change?.repo_id ?? "unknown");
    const entry: PhaseSummary["repositories"][number] = byRepo.get(id) ?? { id, branch: branches.get(id) ?? (manifest?.source_control?.branch ? safeDisplayText(manifest.source_control.branch) : null), changes: [], hidden_local: 0 };
    const kind = fileKind(String(change?.path ?? ""), String(change?.responsibility ?? ""));
    if (kind === "local evidence" && !input.includeLocal && change?.authorization !== "unexpected") entry.hidden_local += 1;
    else entry.changes.push({ change: String(change?.change ?? "MODIFIED"), path: safeDisplayText(change?.path ?? ""), expected: change?.authorization !== "unexpected", kind });
    byRepo.set(id, entry);
  }
  const repositories = [...byRepo.values()].map((repo) => ({
    ...repo,
    changes: repo.changes.sort((left, right) => Number(left.expected) - Number(right.expected) || order.indexOf(left.kind) - order.indexOf(right.kind) || left.path.localeCompare(right.path)),
  }));

  // ── What next ─────────────────────────────────────────────────────────────────
  const commandsFor = (command: string) => commandsForPhase(command, input.enabledAgents, input.skillPrefix);
  const nextActions: PhaseSummary["next_actions"] = [];
  const nextPhase = next.phase ? PHASES.find((item) => item.key === next.phase) : undefined;
  const testingEvidenceApplies = phase.key === "testing" || phase.key === "ai_review" || atHumanReview;
  const reviewEvidenceApplies = phase.key === "ai_review" || atHumanReview;
  const hasBlocker = phases[phase.key] === "failed" || phases[phase.key] === "blocked"
    || (testingEvidenceApplies && failing.length > 0) || (reviewEvidenceApplies && (blocked.length > 0 || verdict === "BLOCKED" || reviewProblem !== undefined));
  const endBlocker = mandatoryPause || (input.phaseEnd && manifest?.lifecycle?.execution_mode === "auto" && blockingAttention(attention));
  const continuing = manifest?.lifecycle?.execution_mode === "auto" && auto?.status === "running"
    && nextPhase?.command && currentPhase?.key === nextPhase.key
    && (DONE.has(phases[phase.key]) || (phase.key === "tasks" && phases.tasks === "skipped")) && !awaitingApproval && !hasBlocker && !unexpected.length && !endBlocker;
  if (hasBlocker && !returning && !cancelled && !lifecycleComplete) {
    nextActions.push({ label: `Fix the blocking problem, then re-run ${phase.label}`, commands: phase.command ? commandsFor(phase.command) : [] });
  }
  if (auto?.status === "paused" && !lifecycleComplete) nextActions.push({ label: "Answer the open question so auto mode can continue", commands: [] });
  if (awaitingApproval && !cancelled && !lifecycleComplete) {
    nextActions.push({ label: `Approve ${gate!.label} and continue to ${nextPhase?.label ?? "the next phase"}`, detail: "Tell your agent; it records your approval and starts the next phase", commands: nextPhase?.command ? commandsFor(nextPhase.command) : [] });
    nextActions.push({ label: `Ask for changes to ${gate!.label}`, detail: "Tell your agent what to change; it revises and shows this summary again", commands: [] });
  }
  if (lifecycleComplete) {
    nextActions.push({ label: abandoned ? "Lifecycle abandoned" : "Lifecycle complete", commands: [] });
  } else if (cancelled) {
    nextActions.push({ label: "Lifecycle cancelled", commands: [] });
  } else if (returning && !endBlocker) {
    nextActions.push({ label: `Returning automatically to ${currentPhase.label}`, commands: [] });
  } else if (atHumanReview && checkAbandonEligibility(manifest).eligible) {
    const canApprove = !hasBlocker && manifest?.approvals?.human_review && checkApproveEligibility(manifest, { verdict, problem: reviewProblem, unreadable: input.reviewUnreadable }).eligible;
    const command = `poimen approve --task ${manifest.task.id} --${canApprove ? "approve" : "abandon"} --decided-by "<your name>" --source-reference "<PR or ticket>"`;
    nextActions.push({
      label: canApprove ? "Review the change, then tell your agent: approve or abandon this task" : "Abandon this task",
      detail: "Your agent asks you to confirm and records your decision; or run it yourself in a terminal",
      commands: [{ agent: "Terminal", command }],
    });
  } else if (continuing) {
    nextActions.push({ label: `Continuing automatically to ${nextPhase.label}`, commands: [] });
  } else if (nextPhase?.command && !awaitingApproval && !hasBlocker && !endBlocker && auto?.status !== "paused") {
    nextActions.push({ label: `Continue to ${nextPhase.label}`, commands: commandsFor(nextPhase.command) });
  }
  if (repositories.some((repo) => repo.changes.some((change) => change.kind === "repository"))) {
    nextActions.push({ label: "Look at the code changes first", commands: [{ agent: "Terminal", command: "git diff" }] });
  }
  if (!continuing && (!returning || endBlocker) && !cancelled && !lifecycleComplete) nextActions.push({ label: "Pause here", detail: "Nothing else happens until you choose", commands: [] });

  return {
    schema_version: 1,
    task: { id: String(manifest?.task?.id ?? "unknown"), title: safeDisplayText(manifest?.task?.title ?? ""), mode: safeDisplayText(manifest?.lifecycle?.execution_mode ?? "manual"), risk: classification },
    phase: { id: phase.key, label: phase.label, status: awaitingApproval ? "awaiting-approval" : String(phases[phase.key] ?? review?.status ?? "unknown"), completed_at: review?.completed_at ?? null },
    ...(closed ? { disposition: closed } : {}),
    progress, next, attention, decisions, risks, repositories, next_actions: nextActions,
  };
}

const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const readYaml = (file: string) => readBoundedYaml(file);

function latestActiveTask(tasksRoot: string): string {
  const candidates = fs.existsSync(tasksRoot) ? fs.readdirSync(tasksRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && TASK_ID.test(entry.name))
    .flatMap(entry => {
      const file = path.join(tasksRoot, entry.name, "manifest.yaml");
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat?.isFile() ? [{ id: entry.name, file, updated: stat.mtimeMs }] : [];
    }) : [];
  candidates.sort((left, right) => right.updated - left.updated || left.id.localeCompare(right.id, "en"));
  for (const { id, file } of candidates) {
    const manifest = readYaml(file);
    if (manifest?.task?.id === id && manifest.lifecycle && !isTaskTerminal(manifest)) return id;
  }
  throw new CliError("No active task found. List tasks with: poimen workspace readiness");
}

export function loadPhaseSummary(cwd: string, taskId: string | undefined, options: { phase?: string; includeLocal?: boolean; phaseEnd?: boolean } = {}): PhaseSummary {
  if (taskId !== undefined && !TASK_ID.test(taskId)) throw new CliError("Invalid task ID.");
  const root = path.resolve(cwd);
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Task summary requires a configured Poimen repository.");
  const { ns } = discovery;
  const recoverLast = taskId === undefined;
  taskId ??= latestActiveTask(path.join(root, ns.tasksDir));
  const manifestFile = path.join(root, ns.tasksDir, taskId, "manifest.yaml");
  if (!fs.existsSync(manifestFile)) throw new CliError(`Task ${taskId} has no manifest. List tasks with: poimen workspace readiness`);
  const manifest: any = readYaml(manifestFile);
  if (manifest?.task?.id !== taskId) throw new CliError(`Task manifest identity mismatch: ${taskId}.`);
  const runtimeFile = path.join(root, localPath(ns, `tasks/${taskId}/runtime.yaml`));
  const runtime: any = fs.existsSync(runtimeFile) ? readYaml(runtimeFile) : undefined;
  if (runtime && runtime.task_id !== taskId) throw new CliError(`Task runtime identity mismatch: ${taskId}.`);
  if (recoverLast) {
    const phase = Array.isArray(runtime?.phase_change_reviews)
      ? runtime.phase_change_reviews.findLast((review: any) => phaseFor(review?.phase))?.phase
      : undefined;
    if (!phase) throw new CliError(`Task ${taskId} has no recorded phase summary yet.`);
    options = { ...options, phase, phaseEnd: true };
  }
  const testingFile = taskTestingReportPath(root, ns, taskId);
  let testing: any;
  try { testing = fs.existsSync(testingFile) ? JSON.parse(readBoundedText(testingFile, MAX_REPOSITORY_TEXT_BYTES, "phase-summary.ts input")) : undefined; } catch { testing = undefined; }
  if (testing && testing.task?.id !== taskId) throw new CliError(`Testing report identity mismatch: ${taskId}.`);
  let enabledAgents: string[] = [];
  try {
    const project: any = readYaml(path.join(root, ns.projectDir, "project.yaml"));
    enabledAgents = phaseSummaryAgents(project);
  } catch { enabledAgents = []; }
  const review = readReviewReport(root, ns.tasksDir, taskId);
  return buildPhaseSummary({ manifest, runtime, testing, reviewReport: review.text, reviewUnreadable: review.unreadable, reviewPath: review.path, enabledAgents, skillPrefix: ns.skillPrefix, ...options });
}

// ── Rendering ───────────────────────────────────────────────────────────────────

const MARK: Record<Severity, string> = { critical: "🔴", high: "🔴", medium: "🟠", low: "🟢", info: "🔵" };
const WORD: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Info" };
const CHANGE_MD: Record<string, string> = { ADDED: "🟢 added", MODIFIED: "🟡 modified", DELETED: "🔴 deleted", RENAMED: "🟡 renamed" };

function statusIcon(status: string): string {
  if (DONE.has(status)) return "✅";
  if (status === "passed-with-warnings") return "⚠️";
  if (status === "awaiting-approval") return "⏸️";
  if (status === "failed" || status === "blocked" || status === "rejected") return "❌";
  if (status === "abandoned") return "🚫";
  if (status === "skipped" || status === "not-required") return "⏭️";
  if (status === "in-progress" || status === "running" || status === "paused") return "⏳";
  return "○";
}

function cell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/`/g, "'").replace(/[\r\n\u2028\u2029]+/g, " ");
}

/** Markdown for agent chats (Claude Code, Codex and Gemini render Markdown, not ANSI colour). */
export function renderPhaseSummaryMarkdown(summary: PhaseSummary): string {
  const out: string[] = [];
  const done = DONE.has(summary.phase.status);
  const warned = summary.progress.some((item) => item.current && item.status === "passed-with-warnings");
  const headline = done ? warned ? "complete with warnings" : "complete" : summary.phase.status === "awaiting-approval" ? "done — waiting for your approval" : summary.phase.status;
  if (summary.disposition) out.push(`### ${summary.disposition === "approved" ? "✅" : "🚫"} Task ${summary.disposition} — \`${summary.task.id}\``);
  else out.push(`### ${warned ? "⚠️" : done ? "✅" : statusIcon(summary.phase.status)} ${summary.phase.label} ${headline} — \`${summary.task.id}\``);
  out.push(`**${cell(summary.task.title || summary.task.id)}** · ${summary.task.mode} mode · risk ${MARK[(summary.risks[0]?.severity ?? "medium")]} ${summary.task.risk} · next: **${summary.next.label}**`);
  out.push("");
  out.push(summary.progress.map((item) => `${item.current ? "**" : ""}${statusIcon(item.status)} ${item.label}${item.current ? "**" : ""}`).join(" → "));
  out.push("");
  out.push("#### Needs your attention");
  if (!summary.attention.length) out.push("🟢 Nothing needs your attention.");
  for (const item of summary.attention) out.push(`- ${MARK[item.severity]} **${WORD[item.severity]}** — ${cell(item.text)}`);
  out.push("");
  if (summary.decisions.length) {
    out.push("#### Decisions so far");
    for (const decision of summary.decisions) {
      out.push(`- **${decision.gate}**: ${decision.status}${decision.by ? ` by ${cell(decision.by)}` : ""}`);
      for (const item of decision.items.slice(0, 5)) out.push(`  - ${cell(item)}`);
      if (decision.items.length > 5) out.push(`  - …and ${decision.items.length - 5} more`);
    }
    out.push("");
  }
  out.push("#### Risks");
  for (const risk of summary.risks.slice(0, 5)) out.push(`- ${MARK[risk.severity]} ${cell(risk.text)}`);
  out.push("");
  const total = summary.repositories.reduce((sum, repo) => sum + repo.changes.length, 0);
  out.push(`#### Changed in this phase — ${total} file(s) in ${summary.repositories.length} repositor${summary.repositories.length === 1 ? "y" : "ies"}`);
  if (!summary.repositories.length) out.push("No files changed in this phase.");
  for (const repo of summary.repositories) {
    out.push(`**${cell(repo.id)}**${repo.branch ? ` · branch \`${cell(repo.branch)}\`` : ""}`);
    if (repo.changes.length) {
      out.push("", "| Change | File | Kind |", "|---|---|---|");
      for (const change of repo.changes) {
        out.push(`| ${change.expected ? CHANGE_MD[change.change] ?? change.change : `🔴 **${change.change.toLowerCase()} — outside approved scope**`} | \`${cell(change.path)}\` | ${cell(change.kind)} |`);
      }
    }
    if (repo.hidden_local) out.push(`_+${repo.hidden_local} machine-local evidence file(s), never committed — add \`--all\` to list them_`);
    out.push("");
  }
  out.push("#### What next");
  summary.next_actions.forEach((action, index) => {
    const commands = action.commands.map((item) => `${item.agent} \`${item.command}\``).join(" · ");
    out.push(`${index + 1}. **${cell(action.label)}**${commands ? ` — ${commands}` : ""}${action.detail ? `  \n   ${cell(action.detail)}` : ""}`);
  });
  return out.join("\n");
}

/** Coloured terminal output for engineers running the command themselves. */
export function renderPhaseSummaryText(summary: PhaseSummary, color: boolean): string {
  const paint = (tone: AuroraTone, text: string) => auroraText(tone, text, color);
  const tone: Record<Severity, AuroraTone> = { critical: "error", high: "error", medium: "warning", low: "success", info: "active" };
  const out: string[] = [];
  const done = DONE.has(summary.phase.status);
  const warned = summary.progress.some((item) => item.current && item.status === "passed-with-warnings");
  if (summary.disposition) out.push(paint(summary.disposition === "approved" ? "success" : "muted", `━━ Task ${summary.disposition} · ${summary.task.id} ━━`));
  else out.push(paint(warned ? "warning" : "brand", `━━ ${summary.phase.label} ${done ? warned ? "complete with warnings" : "complete" : summary.phase.status === "awaiting-approval" ? "done — waiting for your approval" : summary.phase.status} · ${summary.task.id} ━━`));
  out.push(`${summary.task.title || summary.task.id}  ·  ${summary.task.mode} mode  ·  risk ${paint(tone[summary.risks[0]?.severity ?? "medium"], summary.task.risk)}  ·  next: ${paint("brand", summary.next.label)}`);
  out.push(summary.progress.map((item) => {
    const text = `${item.status === "passed-with-warnings" ? "▲" : DONE.has(item.status) ? "●" : item.status === "failed" || item.status === "blocked" || item.status === "abandoned" ? "✖" : "○"} ${item.label}`;
    return item.status === "passed-with-warnings" ? paint("warning", text) : item.current ? paint("brand", text) : DONE.has(item.status) ? paint("success", text) : paint("muted", text);
  }).join("  "));
  out.push("", paint("brand", "Needs your attention"));
  if (!summary.attention.length) out.push(`  ${paint("success", "Nothing needs your attention.")}`);
  for (const item of summary.attention) out.push(`  ${paint(tone[item.severity], `${WORD[item.severity].toUpperCase().padEnd(8)}`)} ${item.text}`);
  if (summary.decisions.length) {
    out.push("", paint("brand", "Decisions so far"));
    for (const decision of summary.decisions) {
      out.push(`  ${decision.gate}: ${decision.status}${decision.by ? ` by ${decision.by}` : ""}`);
      for (const item of decision.items.slice(0, 5)) out.push(paint("muted", `    · ${item}`));
    }
  }
  out.push("", paint("brand", "Risks"));
  for (const risk of summary.risks.slice(0, 5)) out.push(`  ${paint(tone[risk.severity], WORD[risk.severity].toUpperCase().padEnd(8))} ${risk.text}`);
  out.push("", paint("brand", "Changed in this phase"));
  if (!summary.repositories.length) out.push("  No files changed in this phase.");
  const changeTone: Record<string, AuroraTone> = { ADDED: "success", MODIFIED: "warning", DELETED: "error", RENAMED: "warning" };
  for (const repo of summary.repositories) {
    out.push(`  ${repo.id}${repo.branch ? paint("muted", `  (${repo.branch})`) : ""}`);
    for (const change of repo.changes) {
      const label = change.expected ? paint(changeTone[change.change] ?? "muted", change.change.padEnd(9)) : paint("error", `${change.change} ⚠ OUT OF SCOPE`);
      out.push(`    ${label} ${change.path}`);
    }
    if (repo.hidden_local) out.push(paint("muted", `    +${repo.hidden_local} machine-local evidence file(s) (--all to list)`));
  }
  out.push("", paint("brand", "What next"));
  summary.next_actions.forEach((action, index) => {
    out.push(`  ${index + 1}. ${action.label}`);
    for (const item of action.commands) out.push(paint("muted", `     ${item.agent}: ${item.command}`));
    if (action.detail) out.push(paint("muted", `     ${action.detail}`));
  });
  return out.join("\n");
}
