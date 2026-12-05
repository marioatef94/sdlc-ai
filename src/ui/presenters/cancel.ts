import type { Deps } from "../../types/index.js";

/**
 * One cancellation voice for the whole CLI. Cancellation always means
 * zero writes, and the message says so in the same breath.
 */
export function renderCancelled(deps: Pick<Deps, "out">, subject?: string): void {
  deps.out(subject ? `${subject} cancelled. No files were changed.` : "Cancelled. No files were changed.");
}
