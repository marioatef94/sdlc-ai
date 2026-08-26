import { resolvePoimenReadiness } from "../readiness/resolver.js";
import type { Deps } from "../types/index.js";
import { renderPoimenStatus } from "../ui/views/status.js";

export function runStatusCommand(cwd: string, deps: Pick<Deps, "out">): number {
  const report = resolvePoimenReadiness(cwd);
  renderPoimenStatus(report, deps.out);
  return report.configured && report.configuration.valid ? 0 : 1;
}
