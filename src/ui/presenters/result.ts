import type { Deps } from "../../types/index.js";
import type { TerminalPresentation } from "../terminal.js";

/** Success footer line: symbol degrades with the shared symbol policy. */
export function renderSuccess(
  terminal: TerminalPresentation,
  deps: Pick<Deps, "out">,
  label: string,
): void {
  deps.out(terminal.line("success", `${terminal.symbol("success")} ${label}`));
}

/** No-op state: one sentence, never a ledger dump. */
export function renderNoOp(deps: Pick<Deps, "out">, sentence: string): void {
  deps.out(sentence);
}
