import { CliError } from "../types/index.js";

export type LifecycleExecutionMode = "manual" | "auto";
export type AutoRunStatus = "not-requested" | "running" | "paused" | "completed" | "cancelled";

export interface RequirementsInvocation {
  mode: LifecycleExecutionMode;
  source: { kind: "request"; value: string } | { kind: "file"; value: string };
}

/** Provider-neutral argument validation used by native requirements renderers/contracts. */
export function parseRequirementsInvocation(args: readonly string[]): RequirementsInvocation {
  let mode: LifecycleExecutionMode = "manual";
  let sawMode = false;
  let file: string | undefined;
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
    } else if (value === "--file") {
      if (file !== undefined) throw new CliError("--file may be supplied only once.");
      const selected = args[++index];
      if (selected === undefined || selected.startsWith("--")) throw new CliError("--file requires a path.");
      file = selected;
    } else if (value.startsWith("--")) {
      throw new CliError(`Unknown requirements option: ${value}.`);
    } else {
      request.push(value);
    }
  }

  if ((file === undefined) === (request.length === 0)) {
    throw new CliError("Provide exactly one requirements source: a request or --file <path>.");
  }
  return file === undefined
    ? { mode, source: { kind: "request", value: request.join(" ") } }
    : { mode, source: { kind: "file", value: file } };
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
  };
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
