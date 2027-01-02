import { CliError } from "../types/index.js";
import { DELIVERY_PHASES, validateSelection } from "./selection.js";

/**
 * Single source of truth for human-only terminal task closure (approve /
 * abandon). Used by both the standalone `approve` CLI command and the
 * Requirements active-task-block four-way menu — never duplicated.
 *
 * PG-001: approve/abandon are explicit human-invoked terminal actions; this
 * module accepts no `execution_mode`/`auto_run` bypass — auto_run alone can
 * never satisfy either disposition.
 * PG-005: `decided_by` must be a real human identity; a known AI-identity
 * sentinel is rejected (mirrors automatic-execution.md's prohibition on an AI
 * identity for `authorized_by`/`resumed_by`, extended here to `decided_by`).
 * PG-007/012/013: neither approve nor abandon ever deletes a file, deletes a
 * branch/worktree, or performs any git mutation. No git or destructive fs
 * call is reachable from this module at all.
 */

export type DispositionState = "none" | "approved" | "abandoned";

export interface ApprovalRecord {
  status: "pending" | "approved" | "rejected" | "not-required" | "superseded";
  decided_by: string | null;
  decided_at: string | null;
  conditions: string[];
  source_reference: string | null;
  reason: string;
  history: unknown[];
}

export interface DispositionRecord {
  state: DispositionState;
  decided_by: string | null;
  decided_at: string | null;
  source_reference: string | null;
  reason: string;
  history: unknown[];
  /**
   * Where the human recorded the decision (D-093): `terminal` (typed by the human) or
   * `agent-session` (the human chose it in their coding agent's choice menu and the agent
   * recorded it). Absent on older records, which were terminal-only.
   */
  channel?: ClosureChannel;
}

export type ClosureChannel = "terminal" | "agent-session";

export interface ReviewFinding {
  id?: string;
  status?: string; // BLOCKED | ... (see framework/workflows/reviewer.md)
  [key: string]: unknown;
}

/** The minimal manifest shape task-closure logic depends on. Unknown fields pass through untouched. */
export interface TaskClosureManifest {
  task?: { id?: string; [key: string]: unknown };
  lifecycle: {
    current_phase: string;
    execution_mode: "manual" | "auto";
    disposition?: DispositionRecord;
    [key: string]: unknown;
  };
  phases: {
    testing: string;
    ai_review: string;
    [key: string]: unknown;
  };
  approvals: {
    human_review: ApprovalRecord;
    [key: string]: unknown;
  };
  review_findings?: ReviewFinding[];
  [key: string]: unknown;
}

/** Known AI-identity sentinels. A human `decided_by` must never match one of these (case-insensitive, substring). */
export const AI_IDENTITY_SENTINELS: readonly string[] = [
  "claude",
  "anthropic",
  "chatgpt",
  "gpt-",
  "openai",
  "codex",
  "gemini",
  "copilot",
  "assistant",
  "ai-agent",
  "poimen-agent",
];

export function isAiIdentity(value: string | null | undefined): boolean {
  if (!value) return false;
  const lowered = value.toLowerCase();
  return AI_IDENTITY_SENTINELS.some((sentinel) => lowered.includes(sentinel));
}

const PASSING_PHASE_STATUSES = new Set(["passed", "conditionally-passed", "waived-by-human"]);

const hasPassed = (value: unknown) => typeof value === "string" && PASSING_PHASE_STATUSES.has(value);

/**
 * Lifecycle-aware evidence check against the human-confirmed selection (SEC-02).
 * Selected phases need passing results; omitted phases must still read "skipped", never "passed".
 * Manifests without a recorded selection keep the legacy Testing + AI review requirement.
 */
/** Review context read from review.md: the reviewer's verdict, or why none can be trusted (see `parseReviewVerdict`). */
export interface ReviewContext {
  verdict?: string;
  /** review.md exists but its verdict is ambiguous; approval must stop. */
  problem?: string;
  unreadable?: boolean;
}

/** Fails closed: an ambiguous review.md blocks approval and says what to tidy. */
function ambiguousReviewReason(problem: string): string {
  return `review.md has no clear verdict (${problem}). Close every code fence and <!-- comment -->, and make the newest "## Verdict" section hold one line "STATUS: PASS", "STATUS: WARN" or "STATUS: BLOCKED"; then approve again`;
}

export function hasReasonedTasksSkip(manifest: TaskClosureManifest): boolean {
  const reason = manifest.lifecycle.tasks_skip_reason;
  return manifest.phases.tasks === "skipped" && typeof reason === "string" && reason.trim().length > 0;
}

function lifecycleEvidenceReasons(manifest: TaskClosureManifest, review: ReviewContext): string[] {
  const reasons: string[] = [];
  const selection = manifest.lifecycle.workflow_selection as { kind?: unknown; mode?: unknown; selected?: unknown; status?: unknown } | undefined;
  const all = DELIVERY_PHASES as readonly string[];
  let selected: string[] = [...all];
  if (selection === undefined) {
    // Pre-selection manifests keep the original contract: Testing and AI review must have passed.
    for (const phase of ["testing", "ai_review"]) {
      if (!hasPassed((manifest.phases as Record<string, unknown>)[phase])) reasons.push(`phases.${phase} is "${String((manifest.phases as Record<string, unknown>)[phase])}", not passed or conditionally-passed`);
    }
    // AI review is always required here.
    if (review.problem && !review.unreadable) reasons.push(ambiguousReviewReason(review.problem));
    return reasons;
  } else {
    const valid = selection && typeof selection === "object" && Array.isArray(selection.selected)
      && selection.selected.every((phase) => typeof phase === "string" && all.includes(phase))
      && new Set(selection.selected).size === selection.selected.length
      && selection.selected.includes("requirements") && selection.selected.includes("human_review");
    if (!valid) return ["lifecycle.workflow_selection is malformed; cannot determine which phases were required"];
    selected = selection.selected as string[];
    // Reuse the selection rules so a hand-written manifest cannot narrow the lifecycle past what `lifecycle select` allows.
    try { validateSelection(selected); } catch (error) {
      reasons.push(`lifecycle.workflow_selection violates the selection rules: ${error instanceof CliError ? error.message : "invalid selection"}`);
    }
    if (selection.mode !== manifest.lifecycle.execution_mode) {
      reasons.push(`workflow_selection.mode "${String(selection.mode)}" does not match lifecycle.execution_mode "${String(manifest.lifecycle.execution_mode)}"`);
    }
    const recorded = selection.status && typeof selection.status === "object" ? selection.status as Record<string, unknown> : {};
    // Completion is evidence in `phases` (checked below), which the phase workflows persist via `context phase-end`.
    // `workflow_selection.status` is advisory bookkeeping that nothing in the manual flow is required to write, so a
    // stale "pending" or "in-progress" must not block a task whose selected phases all passed. It can only contradict.
    for (const phase of selected) {
      if (phase === "tasks" && recorded.tasks === "skipped" && hasReasonedTasksSkip(manifest)) continue;
      if (phase !== "human_review" && (recorded[phase] === "blocked" || recorded[phase] === "skipped")) reasons.push(`workflow_selection.status.${phase} is "${String(recorded[phase])}" although the phase is selected`);
    }
    if (selection.kind === "full" && selected.length !== all.length) reasons.push("workflow_selection.kind is \"full\" but not every lifecycle phase is selected");
    if (selection.kind !== "full" && selection.kind !== "custom") reasons.push("workflow_selection.kind must be \"full\" or \"custom\"");
  }
  const results = manifest.phases as Record<string, unknown>;
  for (const phase of selected) {
    if (phase === "human_review") continue;
    if (phase === "tasks" && results.tasks === "skipped") {
      if (!hasReasonedTasksSkip(manifest)) reasons.push("phases.tasks is skipped without a lifecycle.tasks_skip_reason");
      continue;
    }
    if (!hasPassed(results[phase])) reasons.push(`phases.${phase} is "${String(results[phase])}", not passed or conditionally-passed`);
  }
  if (selected.includes("plan") && !hasPassed(results.readiness_validation)) {
    reasons.push(`phases.readiness_validation is "${String(results.readiness_validation)}", not passed or conditionally-passed`);
  }
  for (const phase of all) {
    if (!selected.includes(phase) && phase !== "human_review" && results[phase] !== undefined && results[phase] !== "skipped") {
      reasons.push(`phases.${phase} was omitted from the selected lifecycle but reads "${String(results[phase])}"; omitted phases must stay skipped`);
    }
  }
  // Callers that read review.md always pass a `verdict` key (possibly undefined); bare calls carry no review context.
  if (selected.includes("ai_review") && !review.unreadable && review.problem) {
    reasons.push(ambiguousReviewReason(review.problem));
  } else if (selected.includes("ai_review") && "verdict" in review && !review.unreadable && review.verdict === undefined) {
    reasons.push("review.md has no readable verdict although independent AI review was selected");
  }
  return reasons;
}

export interface EligibilityResult {
  eligible: boolean;
  reasons: string[];
}

/** Approve eligibility — every condition must hold; reasons are honest and specific (PG-004). */
/** `review` carries the AI reviewer's own verdict from review.md, which can disagree with the manifest. */
export function checkApproveEligibility(manifest: TaskClosureManifest, review: ReviewContext = {}): EligibilityResult {
  const reasons: string[] = [];

  if (manifest.lifecycle.current_phase !== "human-review") {
    reasons.push(`lifecycle.current_phase is "${manifest.lifecycle.current_phase}", expected "human-review"`);
  }
  if (manifest.approvals.human_review.status !== "pending") {
    reasons.push(`approvals.human_review.status is "${manifest.approvals.human_review.status}", expected "pending"`);
  }
  reasons.push(...lifecycleEvidenceReasons(manifest, review));
  const blocked = (manifest.review_findings ?? []).filter((finding) => String(finding.status).toUpperCase() === "BLOCKED");
  if (blocked.length > 0) {
    reasons.push(`${blocked.length} unresolved BLOCKED review finding(s): ${blocked.map((f) => f.id ?? "unknown").join(", ")}`);
  }
  if (review.verdict === "BLOCKED" || review.verdict === "UNAVAILABLE") {
    reasons.push(`review.md verdict is ${review.verdict}, although phases.ai_review is "${manifest.phases.ai_review}"`);
  }
  if (review.unreadable) reasons.push("review.md could not be read safely (too large, or not a regular file)");
  const existingDisposition = manifest.lifecycle.disposition?.state ?? "none";
  if (existingDisposition !== "none") {
    reasons.push(`task already has a disposition: "${existingDisposition}"`);
  }

  return { eligible: reasons.length === 0, reasons };
}

export interface ClosureDecision {
  decidedBy: string;
  decidedAt: string;
  sourceReference: string;
  reason?: string;
  channel?: ClosureChannel;
}

/**
 * Persist an approval closure. Throws `CliError` if ineligible or if
 * `decidedBy` is an AI identity — never silently degrades.
 */
export function applyApprove(manifest: TaskClosureManifest, decision: ClosureDecision): TaskClosureManifest {
  if (isAiIdentity(decision.decidedBy)) {
    throw new CliError(`decided_by "${decision.decidedBy}" matches a known AI-identity sentinel; approval requires a real human identity.`);
  }
  const eligibility = checkApproveEligibility(manifest);
  if (!eligibility.eligible) {
    throw new CliError(`Task is not eligible for approval: ${eligibility.reasons.join("; ")}`);
  }

  const priorApproval = manifest.approvals.human_review;
  const nextApproval: ApprovalRecord = {
    status: "approved",
    decided_by: decision.decidedBy,
    decided_at: decision.decidedAt,
    conditions: priorApproval.conditions,
    source_reference: decision.sourceReference,
    reason: decision.reason ?? "",
    // Approval history holds prior decisions only; eligibility guarantees the prior
    // record is an undecided `pending` placeholder, so nothing is appended.
    history: [...priorApproval.history],
  };

  const priorDisposition = manifest.lifecycle.disposition ?? emptyDisposition();
  const nextDisposition: DispositionRecord = {
    state: "approved",
    decided_by: decision.decidedBy,
    decided_at: decision.decidedAt,
    source_reference: decision.sourceReference,
    reason: decision.reason ?? "",
    history: [{ ...priorDisposition }, ...priorDisposition.history],
    ...(decision.channel ? { channel: decision.channel } : {}),
  };

  return {
    ...manifest,
    lifecycle: { ...manifest.lifecycle, current_phase: "done", disposition: nextDisposition },
    approvals: { ...manifest.approvals, human_review: nextApproval },
  };
}

export interface AbandonEligibilityResult {
  eligible: boolean;
  reasons: string[];
}

/**
 * Abandon eligibility is deliberately permissive relative to approve: a task
 * may be abandoned from any non-terminal state, never only from
 * "human-review". It is still rejected once a disposition already exists.
 */
export function checkAbandonEligibility(manifest: TaskClosureManifest): AbandonEligibilityResult {
  const reasons: string[] = [];
  const existingDisposition = manifest.lifecycle.disposition?.state ?? "none";
  if (existingDisposition !== "none") {
    reasons.push(`task already has a disposition: "${existingDisposition}"`);
  }
  return { eligible: reasons.length === 0, reasons };
}

/**
 * Persist an abandonment closure. Never deletes artifacts, branches, or
 * worktrees, and never calls into git — this function performs no fs or
 * child-process I/O of any kind; it only returns a new in-memory manifest
 * object for the caller to persist. `approvals.human_review` is left exactly
 * as-is (never forced to "approved" or "rejected" — abandonment is not a
 * verdict on the merits of the work).
 */
export function applyAbandon(manifest: TaskClosureManifest, decision: ClosureDecision): TaskClosureManifest {
  if (isAiIdentity(decision.decidedBy)) {
    throw new CliError(`decided_by "${decision.decidedBy}" matches a known AI-identity sentinel; abandonment requires a real human identity.`);
  }
  const eligibility = checkAbandonEligibility(manifest);
  if (!eligibility.eligible) {
    throw new CliError(`Task cannot be abandoned: ${eligibility.reasons.join("; ")}`);
  }

  const priorDisposition = manifest.lifecycle.disposition ?? emptyDisposition();
  const nextDisposition: DispositionRecord = {
    state: "abandoned",
    decided_by: decision.decidedBy,
    decided_at: decision.decidedAt,
    source_reference: decision.sourceReference,
    reason: decision.reason ?? "",
    history: [{ ...priorDisposition }, ...priorDisposition.history],
    ...(decision.channel ? { channel: decision.channel } : {}),
  };

  return {
    ...manifest,
    lifecycle: { ...manifest.lifecycle, current_phase: "done", disposition: nextDisposition },
  };
}

export function emptyDisposition(): DispositionRecord {
  return { state: "none", decided_by: null, decided_at: null, source_reference: null, reason: "", history: [] };
}

/**
 * Whether a new Requirements invocation may proceed given the existing
 * task's manifest. Reused verbatim by requirements.md's active-task-block
 * mechanism (single source of truth — never duplicated there).
 */
export function isTaskTerminal(manifest: Pick<TaskClosureManifest, "lifecycle">): boolean {
  const disposition = manifest.lifecycle.disposition?.state ?? "none";
  return disposition === "approved" || disposition === "abandoned" || manifest.lifecycle.current_phase === "done";
}

export type FourWayChoice = "stop" | "approve" | "abandon" | "other";

export interface FourWayMenuOption {
  choice: FourWayChoice;
  label: string;
  enabled: boolean;
  reason?: string;
}

/**
 * Build the four-way disposition menu (Stop and wait / Approve <id> /
 * Abandon <id> / Other) shared by the `approve` workflow and Requirements'
 * active-task block. No default selection — this is a deliberate, documented
 * deviation from AGENTS.md's usual "Yes recommended and selected by default"
 * rule because this is a 4-way menu with irreversible consequences.
 */
export function buildFourWayMenu(taskId: string, manifest: TaskClosureManifest): FourWayMenuOption[] {
  const approveEligibility = checkApproveEligibility(manifest);
  return [
    { choice: "stop", label: "Stop and wait", enabled: true },
    {
      choice: "approve",
      label: `Approve ${taskId}`,
      enabled: approveEligibility.eligible,
      ...(approveEligibility.eligible ? {} : { reason: approveEligibility.reasons.join("; ") }),
    },
    { choice: "abandon", label: `Abandon ${taskId}`, enabled: checkAbandonEligibility(manifest).eligible },
    { choice: "other", label: "Other", enabled: true },
  ];
}
