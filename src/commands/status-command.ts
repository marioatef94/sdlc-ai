import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { describeAdoption, listAdoptionSummaries } from "../knowledge/adoption.js";
import { resolvePoimenReadiness } from "../readiness/resolver.js";
import type { Deps } from "../types/index.js";
import { renderPoimenStatus } from "../ui/views/status.js";

export function runStatusCommand(cwd: string, deps: Pick<Deps, "out">): number {
  const report = resolvePoimenReadiness(cwd);
  renderPoimenStatus(report, deps.out);
  const discovery = discoverNamespace(path.resolve(cwd));
  const adopted = discovery.status === "configured" ? listAdoptionSummaries(path.resolve(cwd), discovery.ns.projectDir) : [];
  if (adopted.length) {
    deps.out("");
    deps.out("ADOPTED DOCUMENTATION");
    for (const summary of adopted) deps.out(`  ${describeAdoption(summary)}`);
  }
  return 0;
}
