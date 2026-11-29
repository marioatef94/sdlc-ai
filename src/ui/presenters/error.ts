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

/**
 * The one shared presentation of a blocked setup/config plan: lists every blocked path in
 * full (the preview table truncates long reasons) and the corrective action, so a
 * first-time user whose repository already holds a same-named file is never left at a
 * dead end. Poimen never overwrites such a file implicitly.
 */
export function renderPlanConflicts(
  deps: Pick<Deps, "err">,
  conflicts: ReadonlyArray<{ path: string; reason: string }>,
  why = "Nothing was applied; an atomic apply requires a conflict-free plan.",
): void {
  renderError(deps, {
    what: "Unresolved conflicts exist",
    why: [
      why,
      "",
      `Blocked ${conflicts.length === 1 ? "file" : "files"} (Poimen will not overwrite a file it did not write):`,
      ...conflicts.map((entry) => `  ${entry.path}\n    ${entry.reason}`),
    ].join("\n"),
    next: [
      "Move or rename each blocked file (for example, rename your own skill directory),",
      "or delete it if it is an older Poimen copy you no longer need, then rerun this command.",
      "Already configured? Use poimen upgrade --workspace <path> --resolve <path>=keep|generated|merge.",
    ],
  });
}

/** The one shared presentation of "run setup first". */
export function renderNotConfigured(deps: Pick<Deps, "err">): void {
  renderError(deps, {
    what: "Poimen is not configured",
    next: ["poimen setup"],
  });
}
