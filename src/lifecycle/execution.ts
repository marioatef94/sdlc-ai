import { CliError } from "../types/index.js";

export type LifecycleExecutionMode = "manual" | "auto";
export type AutoRunStatus = "not-requested" | "running" | "paused" | "completed" | "cancelled";

export interface RequirementsInvocation {
  mode: LifecycleExecutionMode;
  phase: "full" | "custom";
  source: { kind: "request"; value: string } | { kind: "file"; value: string };
  repos: string[];
}

/** Provider-neutral argument validation used by native requirements renderers/contracts. */
export function parseRequirementsInvocation(args: readonly string[]): RequirementsInvocation {
  let mode: LifecycleExecutionMode = "manual";
  let sawMode = false;
  let phase: "full" | "custom" = "full";
  let sawPhase = false;
  let file: string | undefined;
  const repos: string[] = [];
  const request: string[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]!;
    if (value === "--mode") {
      if (sawMode) throw new CliError("--mode may be supplied only once.");
      sawMode = true;
      const selected = args[++index];
      if (selected === undefined || selected.startsWith("--")) throw new CliError("--mode requires manual or auto.");
      if (selected !== "manual" && selected !== "auto") throw new CliError(`Unknown lifecycle mode: ${selected}. Use manual or auto.`);
      mode = selected;
    } else if (value === "--phase") {
      if (sawPhase) throw new CliError("--phase may be supplied only once.");
      sawPhase = true;
      const selected = args[++index];
      if (selected === undefined || selected.startsWith("--")) throw new CliError("--phase requires full or custom.");
      if (selected !== "full" && selected !== "custom") throw new CliError(`Unknown lifecycle phase selection: ${selected}. Use full or custom.`);
      phase = selected;
    } else if (value === "--file") {
      if (file !== undefined) throw new CliError("--file may be supplied only once.");
      const selected = args[++index];
      if (selected === undefined || selected.startsWith("--")) throw new CliError("--file requires a path.");
      file = selected;
    } else if (value === "--repo") {
      const selected = args[++index];
      if (selected === undefined || selected.startsWith("--")) throw new CliError("--repo requires a repo ID.");
      if (repos.includes(selected)) throw new CliError(`--repo may name "${selected}" only once.`);
      repos.push(selected);
    } else if (value.startsWith("--")) {
      throw new CliError(`Unknown requirements option: ${value}.`);
    } else {
      request.push(value);
    }
  }

  if ((file === undefined) === (request.length === 0)) {
    throw new CliError(
      "Provide exactly one requirements source. Usage: <native-requirements> [--mode <manual|auto>] [--phase <full|custom>] (\"<request>\" | --file <path>). Mode: manual (default) | auto (explicit opt-in). Phase: full (default) | custom (interactive).",
    );
  }
  return file === undefined
    ? { mode, phase, source: { kind: "request", value: request.join(" ") }, repos }
    : { mode, phase, source: { kind: "file", value: file }, repos };
}

export interface LifecycleState {
  current_phase: string;
  execution_mode: LifecycleExecutionMode;
  auto_run: {
    status: AutoRunStatus;
    authorized_by: string | null;
    authorized_at: string | null;
    source_reference: string | null;
    paused_at_phase: string | null;
    pause_reason: string | null;
    resumed_by: string | null;
    resumed_at: string | null;
    resume_channel?: "terminal" | "agent-session" | null;
    resume_source_reference?: string | null;
  };
}

export type LifecyclePhaseStatus =
  | "pending"
  | "passed"
  | "failed"
  | "conditionally-passed"
  | "waived-by-human"
  | "skipped";

const AUTO_PROGRESS_PHASES = [
  ["requirements", "Requirements"],
  ["analysis", "Analysis"],
  ["clarification", "Clarification"],
  ["plan", "Plan"],
  ["readiness_validation", "Readiness validation"],
  ["tasks", "Tasks"],
  ["implementation", "Implementation"],
  ["testing", "Testing"],
  ["ai_review", "Independent AI review"],
  ["human_review", "Human review"],
] as const;

const CURRENT_PHASE_KEY: Record<string, string> = {
  review: "ai_review",
  "human-review": "human_review",
};

/** Render agent-facing Auto Mode progress from persisted manifest state only. */
export function renderAutoModeChecklist(
  lifecycle: LifecycleState,
  phases: Readonly<Record<string, LifecyclePhaseStatus>>,
): string[] {
  if (lifecycle.execution_mode !== "auto") return [];
  const current = CURRENT_PHASE_KEY[lifecycle.current_phase] ?? lifecycle.current_phase;
  const lines = [`Auto Mode progress — ${lifecycle.auto_run.status}`];

  for (const [key, label] of AUTO_PROGRESS_PHASES) {
    const status = phases[key] ?? "pending";
    if (["passed", "conditionally-passed", "waived-by-human"].includes(status)) {
      lines.push(`- [x] ${label}`);
    } else if (status === "skipped") {
      lines.push(`- [ ] ${label} — skipped`);
    } else if (status === "failed") {
      lines.push(`- [ ] ${label} — failed`);
    } else if (key === current && lifecycle.auto_run.status === "paused") {
      const reason = lifecycle.auto_run.pause_reason ? `: ${lifecycle.auto_run.pause_reason}` : "";
      lines.push(`- [ ] ${label} — paused${reason}`);
    } else if (key === current && lifecycle.auto_run.status === "running") {
      lines.push(`- [ ] ${label} — in progress`);
    } else if (key === "human_review" && lifecycle.auto_run.status === "completed") {
      lines.push(`- [ ] ${label} — awaiting human review`);
    } else {
      lines.push(`- [ ] ${label}`);
    }
  }
  return lines;
}

/** Deterministic compatibility normalization for manifests created before execution modes. */
export function normalizeLifecycleState(lifecycle: Record<string, unknown>): LifecycleState {
  const currentPhase = typeof lifecycle.current_phase === "string" ? lifecycle.current_phase : "";
  if (lifecycle.execution_mode === undefined && lifecycle.auto_run === undefined) {
    return {
      current_phase: currentPhase,
      execution_mode: "manual",
      auto_run: {
        status: "not-requested", authorized_by: null, authorized_at: null,
        source_reference: null, paused_at_phase: null, pause_reason: null,
        resumed_by: null, resumed_at: null,
      },
    };
  }
  return lifecycle as unknown as LifecycleState;
}
