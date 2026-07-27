import type { Deps } from "../../types/index.js";

/**
 * One blocking-error shape for the whole CLI:
 *
 *   ERROR  <what happened>
 *
 *   <why, when known>
 *
 *   State:
 *     No files were changed.
 *
 *   Next:
 *     <exact corrective command or action>
 *
 * The files-changed state is emitted here, never embedded in message text.
 * Pass state: [] only when the write state is genuinely unknown.
 */
export interface ErrorReport {
  what: string;
  why?: string;
  state?: string | string[];
  next?: string[];
}

export function renderError(deps: Pick<Deps, "err">, report: ErrorReport): void {
  deps.err(`ERROR  ${report.what}`);
  if (report.why) {
    deps.err("");
    deps.err(report.why);
  }
  const state = report.state === undefined ? ["No files were changed."] : [report.state].flat();
  if (state.length) {
    deps.err("");
    deps.err("State:");
    for (const line of state) deps.err(`  ${line}`);
  }
  if (report.next?.length) {
    deps.err("");
    deps.err("Next:");
    for (const line of report.next) deps.err(`  ${line}`);
  }
}

/** The one shared presentation of "run setup first". */
export function renderNotConfigured(deps: Pick<Deps, "err">): void {
  renderError(deps, {
    what: "Poimen is not configured",
    next: ["poimen setup"],
  });
}
