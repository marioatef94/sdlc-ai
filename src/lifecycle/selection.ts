import { CliError } from "../types/index.js";
import type { LifecycleExecutionMode } from "./execution.js";
import { isAiIdentity } from "./task-closure.js";

export const DELIVERY_PHASES = [
  "requirements", "analysis", "clarification", "plan", "tasks",
  "implementation", "testing", "ai_review", "human_review",
] as const;
export type DeliveryPhase = typeof DELIVERY_PHASES[number];
export type SelectionKind = "full" | "custom";
export type SelectionStatus = "pending" | "in-progress" | "completed" | "skipped" | "blocked";
export interface SelectionAmendment {
  previous: DeliveryPhase[];
  selected: DeliveryPhase[];
  reopened: DeliveryPhase[];
  reason: string;
  evidence: string;
  decided_by: string;
  decided_at: string;
  source_reference: string;
}
export interface WorkflowSelection {
  kind: SelectionKind;
  mode: LifecycleExecutionMode;
  selected: DeliveryPhase[];
  status: Record<DeliveryPhase, SelectionStatus>;
  amendments: SelectionAmendment[];
}

const isPhase = (value: string): value is DeliveryPhase =>
  (DELIVERY_PHASES as readonly string[]).includes(value);

/** Validate the user's ordered choice without reordering it silently. */
export function validateSelection(values: readonly string[]): DeliveryPhase[] {
  if (!values.length) throw new CliError("Select at least Requirements.");
  if (new Set(values).size !== values.length) throw new CliError("Select each lifecycle phase only once.");
  if (values.some(value => !isPhase(value))) throw new CliError("Selection contains an unknown lifecycle phase.");
  const selected = values as DeliveryPhase[];
  if (selected[0] !== "requirements") throw new CliError("Requirements must be the first selected phase.");
  if (selected.some((phase, i) => i > 0 && DELIVERY_PHASES.indexOf(phase) < DELIVERY_PHASES.indexOf(selected[i - 1]!))) {
    throw new CliError("Select phases in lifecycle order.");
  }
  const has = (phase: DeliveryPhase) => selected.includes(phase);
  if (has("tasks") && !has("plan")) throw new CliError("Tasks requires Plan; select Plan or omit Tasks.");
  if (has("implementation") && !has("plan")) throw new CliError("Implementation requires Plan and independent readiness validation; select Plan.");
  if (has("testing") && !has("implementation")) throw new CliError("Testing requires Implementation; select Implementation or omit Testing.");
  if (has("ai_review") && !has("implementation")) throw new CliError("Independent AI review requires Implementation.");
  if (has("human_review") && !has("ai_review")) throw new CliError("Human review requires independent AI review.");
  if (has("implementation") && (!has("ai_review") || !has("human_review"))) {
    throw new CliError("A code change requires independent AI review and final human review; select both.");
  }
  return [...selected];
}

export function createWorkflowSelection(kind: SelectionKind, mode: LifecycleExecutionMode, values?: readonly string[]): WorkflowSelection {
  const selected = validateSelection(kind === "full" ? DELIVERY_PHASES : values ?? []);
  const status = Object.fromEntries(DELIVERY_PHASES.map(phase => [phase, selected.includes(phase) ? "pending" : "skipped"])) as Record<DeliveryPhase, SelectionStatus>;
  return { kind, mode, selected, status, amendments: [] };
}

/** Initialize the existing phase-result fields without treating omissions as passes. */
export function phaseResultsForSelection(selection: WorkflowSelection): Record<DeliveryPhase | "readiness_validation", "pending" | "skipped"> {
  const results = Object.fromEntries(DELIVERY_PHASES.map(phase => [phase, selection.selected.includes(phase) ? "pending" : "skipped"])) as Record<DeliveryPhase, "pending" | "skipped">;
  return { ...results, readiness_validation: selection.selected.includes("plan") ? "pending" : "skipped" };
}

export function previewSelection(selection: WorkflowSelection): string[] {
  const omitted = DELIVERY_PHASES.filter(phase => !selection.selected.includes(phase));
  const obligations = ["Requirements approval: manual human decision, or eligible auto not-required record", "Scope and plan decisions: capture at their selected gates; blocking questions always pause"];
  if (selection.selected.includes("implementation")) {
    obligations.push("Plan readiness: independent validation before code changes");
    obligations.push("Implementation: inspect affected behavior and run relevant checks even if Analysis or Testing is omitted");
    obligations.push("Independent AI review: inspect the actual diff and verification evidence");
    obligations.push("Final human review: separate explicit human decision; workflow confirmation is not code approval");
  }
  return [
    `Mode: ${selection.mode}; selection: ${selection.kind}`,
    `Selected, in order: ${selection.selected.join(" → ")}`,
    `Omitted: ${omitted.length ? omitted.join(", ") : "none"}`,
    ...obligations.map(value => `Required: ${value}`),
    "Confirm, edit, or cancel before creating or changing a task.",
  ];
}

const PHASE_COMMAND: Record<DeliveryPhase, string> = {
  requirements: "requirements", analysis: "analysis", clarification: "clarify", plan: "plan",
  tasks: "tasks", implementation: "implement", testing: "test", ai_review: "reviewer", human_review: "approve",
};

/** Adapter supplies its native prefix; neutral state chooses the next selected command. */
export function nextSelectedInvocation(selection: WorkflowSelection, completed: DeliveryPhase, prefix: "/" | "$", namespace: string, taskId: string): string | null {
  const next = selection.selected[selection.selected.indexOf(completed) + 1];
  if (!next) return null;
  const command = `${prefix}${namespace}-${PHASE_COMMAND[next]}`;
  return next === "human_review" ? `${command} --task ${taskId}` : command;
}

export function startPhase(selection: WorkflowSelection, phase: DeliveryPhase): WorkflowSelection {
  if (!selection.selected.includes(phase)) throw new CliError(`${phase} was omitted; amend the selection before entering it.`);
  if (selection.status[phase] !== "pending" && selection.status[phase] !== "blocked") throw new CliError(`${phase} cannot start from ${selection.status[phase]}.`);
  if (selection.selected.some(candidate => DELIVERY_PHASES.indexOf(candidate) < DELIVERY_PHASES.indexOf(phase) && selection.status[candidate] !== "completed")) {
    throw new CliError(`Earlier selected phases must complete before ${phase}.`);
  }
  return { ...selection, status: { ...selection.status, [phase]: "in-progress" } };
}

export function finishPhase(selection: WorkflowSelection, phase: DeliveryPhase, outcome: "completed" | "blocked"):
  { selection: WorkflowSelection; next: DeliveryPhase | null; transition: "stop" | "continue" | "pause" } {
  if (selection.status[phase] !== "in-progress") throw new CliError(`${phase} is not in progress.`);
  const updated = { ...selection, status: { ...selection.status, [phase]: outcome } };
  const next = outcome === "completed" ? selection.selected[selection.selected.indexOf(phase) + 1] ?? null : null;
  const transition = outcome === "blocked" ? "pause" : selection.mode === "auto" && next && next !== "human_review" ? "continue" : "stop";
  return { selection: updated, next, transition };
}

export function amendSelection(selection: WorkflowSelection, values: readonly string[], audit: Omit<SelectionAmendment, "previous" | "selected" | "reopened">): WorkflowSelection {
  const selected = validateSelection(values);
  if (!audit.reason.trim() || !audit.evidence.trim() || !audit.decided_by.trim() || !audit.source_reference.trim() || !Number.isFinite(Date.parse(audit.decided_at))) {
    throw new CliError("Workflow amendment requires a human decision, reason, evidence, timestamp, and source reference.");
  }
  if (isAiIdentity(audit.decided_by)) throw new CliError("A workflow amendment requires a human decision, not an AI identity.");
  for (const phase of DELIVERY_PHASES) {
    if (selection.status[phase] === "completed" && !selected.includes(phase)) throw new CliError(`Cannot remove completed phase ${phase}.`);
    if (["in-progress", "blocked"].includes(selection.status[phase]) && !selected.includes(phase)) throw new CliError(`Cannot remove active phase ${phase}; resolve it first.`);
  }
  const status = { ...selection.status };
  const added = selected.filter(phase => !selection.selected.includes(phase));
  const firstAddedIndex = Math.min(...added.map(phase => DELIVERY_PHASES.indexOf(phase)));
  const reopened: DeliveryPhase[] = [];
  for (const phase of DELIVERY_PHASES) {
    if (status[phase] === "skipped" && selected.includes(phase)) status[phase] = "pending";
    if (status[phase] === "pending" && !selected.includes(phase)) status[phase] = "skipped";
    if (status[phase] === "completed" && DELIVERY_PHASES.indexOf(phase) > firstAddedIndex) {
      status[phase] = "pending";
      reopened.push(phase);
    }
  }
  return { ...selection, kind: "custom", selected, status, amendments: [...selection.amendments, { previous: [...selection.selected], selected, reopened, ...audit }] };
}

export function normalizeWorkflowSelection(
  value: WorkflowSelection | undefined,
  mode: LifecycleExecutionMode,
  legacyPhases: Readonly<Record<string, string>> = {},
  currentPhase = "",
): WorkflowSelection {
  if (value) return value;
  const full = createWorkflowSelection("full", mode);
  for (const phase of DELIVERY_PHASES) {
    const legacy = legacyPhases[phase];
    if (legacy && ["passed", "conditionally-passed", "waived-by-human"].includes(legacy)) full.status[phase] = "completed";
    else if (legacy === "failed") full.status[phase] = "blocked";
    else if (legacy === "skipped") full.status[phase] = "skipped";
    else if (currentPhase === phase || (phase === "ai_review" && currentPhase === "review") || (phase === "human_review" && currentPhase === "human-review")) full.status[phase] = "in-progress";
  }
  return full;
}
