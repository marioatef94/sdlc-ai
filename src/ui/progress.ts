import type { Deps } from "../types/index.js";
import { colorsEnabled, createTerminalPresentation } from "./terminal.js";

export interface ProgressOptions {
  env?: NodeJS.ProcessEnv;
  isTty?: boolean;
}

export interface ProgressPresenter {
  run<T>(label: string, operation: () => T, completedLabel?: string): T;
}

export function progressAnimationEnabled(
  env: NodeJS.ProcessEnv = process.env,
  isTty = Boolean(process.stdout.isTTY),
): boolean {
  return colorsEnabled(env, isTty);
}

/**
 * Deterministic progress presentation. Operations run immediately; there are
 * no timers or fake delays. Each start line is conclusively finalized.
 */
export function createProgressPresenter(
  deps: Pick<Deps, "out">,
  options: ProgressOptions = {},
): ProgressPresenter {
  const styled = createTerminalPresentation(
    progressAnimationEnabled(options.env, options.isTty),
  );
  return {
    run<T>(label: string, operation: () => T, completedLabel = label): T {
      deps.out(styled.line("active", `… ${label}`));
      try {
        const result = operation();
        deps.out(styled.line("success", `✓ ${completedLabel}`));
        return result;
      } catch (error) {
        const cancelled = error instanceof Error && error.name === "ExitPromptError";
        deps.out(styled.line(cancelled ? "muted" : "error", `${cancelled ? "○" : "!"} ${label} ${cancelled ? "cancelled" : "failed"}`));
        throw error;
      }
    },
  };
}
