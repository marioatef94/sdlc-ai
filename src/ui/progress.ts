import type { Deps } from "../types/index.js";
import { colorsEnabled, createTerminalPresentation } from "./terminal.js";
import { StatusLine } from "./status-line.js";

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
  deps: Pick<Deps, "out"> & { replaceLine?: (line: string) => void, clearLine?: () => void },
  options: ProgressOptions = {},
): ProgressPresenter {
  const isTty = options.isTty ?? Boolean(process.stdout.isTTY);
  const styled = createTerminalPresentation(
    progressAnimationEnabled(options.env, isTty),
  );
  return {
    run<T>(label: string, operation: () => T, completedLabel = label): T {
      const status = new StatusLine(deps, { isTty });
      status.update(styled.line("active", `${styled.symbol("active")} ${label}`));
      try {
        const result = operation();
        status.commit(styled.line("success", `${styled.symbol("success")} ${completedLabel}`));
        return result;
      } catch (error) {
        const cancelled = error instanceof Error && error.name === "ExitPromptError";
        const kind = cancelled ? "pending" : "error";
        status.commit(styled.line(
          cancelled ? "muted" : "error",
          `${styled.symbol(kind)} ${label} ${cancelled ? "cancelled" : "failed"}`,
        ));
        throw error;
      }
    },
  };
}
