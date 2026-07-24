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

export function createProgressPresenter(
  deps: Pick<Deps, "out">,
  options: ProgressOptions = {},
): ProgressPresenter {
  const styled = createTerminalPresentation(
    progressAnimationEnabled(options.env, options.isTty),
  );
  return {
    run<T>(label: string, operation: () => T, completedLabel = label): T {
      deps.out(styled.line("active", `${styled.symbol("active")} ${label}`));
      try {
        const result = operation();
        deps.out(styled.line("success", `${styled.symbol("success")} ${completedLabel}`));
        return result;
      } catch (error) {
        const cancelled = error instanceof Error && error.name === "ExitPromptError";
        const kind = cancelled ? "pending" : "error";
        deps.out(styled.line(
          cancelled ? "muted" : "error",
          `${styled.symbol(kind)} ${label} ${cancelled ? "cancelled" : "failed"}`,
        ));
        throw error;
      }
    },
  };
}
