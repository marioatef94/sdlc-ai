import { assessTarget, type AccessStatus } from "../knowledge/access.js";
import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { describeAdoption, listAdoptionSummaries, type AdoptionSummary } from "../knowledge/adoption.js";
import { resolveRefreshTargets } from "../knowledge/refresh-targets.js";
import { CliError, type Deps } from "../types/index.js";

export interface KnowledgeStatusOptions {
  repositoryId?: string;
  all: boolean;
  json: boolean;
}

export type RefreshRecommendation = "recommended" | "not-recommended" | "unknown" | "unavailable";

export interface KnowledgeStatusEntry {
  repository_id: string;
  recommendation: RefreshRecommendation;
  access?: AccessStatus;
  warnings?: string[];
  reason: string;
  content_revision: string | null;
  baseline_content_revision: string | null;
  /** Independent approvals for documentation indexed by `knowledge adopt`. */
  adopted?: AdoptionSummary;
  approval?: { state: "matches-approved" | "changed-since-approval" | "not-approved" | "unknown" };
}

export interface KnowledgeStatusCommandResult {
  repositories: KnowledgeStatusEntry[];
}

/**
 * `poimen knowledge status` — a deterministic, read-only reporter: does
 * persisted knowledge exist, is a `content_revision` computable, and does it
 * match the last recorded refresh baseline? This is a structural readiness
 * check, not semantic source analysis — it never scans source code and never
 * writes anything.
 */
export function runKnowledgeStatusCommand(
  cwd: string,
  options: KnowledgeStatusOptions,
  deps: Pick<Deps, "out">,
): number {
  // Usage error: fail like `knowledge sources` instead of reporting an "unavailable" entry with exit 0.
  if (options.repositoryId && options.all) throw new CliError("Provide either --repo <repo-id> or --all, not both.");
  let result: KnowledgeStatusCommandResult;
  let resolutionFailed = false;
  try {
    const resolutions = resolveRefreshTargets(cwd, { repositoryId: options.repositoryId, all: options.all });
    const repositories: KnowledgeStatusEntry[] = resolutions.map((resolution) => {
      if (!resolution.target) {
        return {
          repository_id: resolution.repositoryId,
          recommendation: "unavailable",
          reason: resolution.unavailableReason ?? "repository is unavailable",
          content_revision: null,
          baseline_content_revision: null,
        };
      }
      const access = assessTarget(resolution.target);
      const { validation, baselineRevision, sourceChanges } = access;
      const entry = {
        repository_id: resolution.repositoryId, access: access.status, warnings: access.warnings,
        approval: { state: access.approval }, content_revision: validation.content_revision,
        baseline_content_revision: baselineRevision,
      };
      if (!validation.scan_mode || validation.status === "invalid") {
        return { ...entry, recommendation: "unknown", reason: validation.errors[0] ?? "knowledge structure is incomplete" };
      }
      if (access.errors.length) return { ...entry, recommendation: "recommended", reason: access.errors.join(" ") };
      if (!baselineRevision) return { ...entry, recommendation: "recommended", reason: "no prior refresh has been recorded" };
      if (baselineRevision !== validation.content_revision) return { ...entry, recommendation: "recommended", reason: "content revision differs from the last refresh baseline" };
      if (sourceChanges?.length) return { ...entry, recommendation: "recommended", reason: `${sourceChanges.length} source file(s) changed since the knowledge baseline: ${sourceChanges.slice(0, 3).join(", ")}. Reconcile the source changes before refreshing.` };
      return { ...entry, recommendation: "not-recommended", reason: "content revision matches the last refresh baseline" };
    });
    result = {
      repositories: repositories.map((entry) => {
        const adopted = listAdoptionSummaries(path.resolve(cwd), projectDirOf(cwd), entry.repository_id)[0];
        return { ...entry, ...(adopted ? { adopted } : {}) };
      }),
    };
  } catch (error) {
    resolutionFailed = true;
    result = {
      repositories: [{
        repository_id: options.repositoryId ?? "unknown",
        recommendation: "unavailable",
        reason: error instanceof Error ? error.message : String(error),
        content_revision: null,
        baseline_content_revision: null,
      }],
    };
  }

  if (options.json) {
    deps.out(JSON.stringify(result, null, 2));
  } else {
    for (const repo of result.repositories) {
      deps.out(`${repo.repository_id}: ${repo.recommendation} — ${repo.reason}`);
      for (const warning of repo.warnings ?? []) deps.out(`  Warning: ${warning}`);
      if (repo.adopted) deps.out(`  Adopted documentation: ${describeAdoption(repo.adopted)}.`);
      if (repo.approval?.state === "changed-since-approval") {
        deps.out("  Approved knowledge changed since the human approved it (content revision differs).");
        deps.out(`  Review the change and re-approve it with your coding agent's knowledge-approve workflow.`);
      }
    }
  }
  // An unknown or unresolvable repository is a failure, exactly as in `knowledge validate`.
  return resolutionFailed || (options.repositoryId && result.repositories.some((repo) => repo.recommendation === "unavailable")) ? 1 : 0;
}

function projectDirOf(cwd: string): string {
  const discovery = discoverNamespace(path.resolve(cwd));
  return discovery.status === "configured" ? discovery.ns.projectDir : ".poimen-project";
}
