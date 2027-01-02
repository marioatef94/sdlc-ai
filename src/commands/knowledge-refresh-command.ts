import { resolveRefreshTargets } from "../knowledge/refresh-targets.js";
import { refreshRepositoryKnowledge, type RefreshRepositoryResult } from "../knowledge/refresh.js";
import type { Deps } from "../types/index.js";

export interface KnowledgeRefreshOptions {
  repositoryId?: string;
  all: boolean;
  json: boolean;
  dryRun?: boolean;
}

interface RepositoryRefreshReport {
  repository_id: string;
  status: string;
  reason: string | null;
  content_revision: string | null;
  previous_content_revision: string | null;
  demoted: Array<{ relative_path: string; from_status: string; to_status: string }>;
  wrote_files: string[];
  errors: string[];
  warnings: string[];
}

export interface KnowledgeRefreshCommandResult {
  overall_status: "OK" | "PARTIAL" | "FAILED";
  repositories: RepositoryRefreshReport[];
}

/**
 * `poimen knowledge refresh [--repo <registered-repository-id> | --all]`.
 * Never approves anything (PG-005 — `knowledge-approve` remains the
 * separate required step), never starts a lifecycle task (PG-001), and
 * never touches a repository outside the resolved target set (PG-003). A
 * repository whose binding cannot be resolved is reported `unavailable`
 * with an honest reason and is never silently dropped or reported as
 * refreshed (PG-004). Reuses `resolveRefreshTargets`/`refreshRepositoryKnowledge`
 * — no second target-resolution or diff mechanism.
 */
export function runKnowledgeRefreshCommand(cwd: string, options: KnowledgeRefreshOptions, deps: Pick<Deps, "out">): number {
  let repositories: RepositoryRefreshReport[];
  try {
    const resolutions = resolveRefreshTargets(cwd, { repositoryId: options.repositoryId, all: options.all });
    repositories = resolutions.map((resolution) => {
      if (!resolution.target) {
        return unavailableReport(resolution.repositoryId, resolution.unavailableReason ?? "repository is unavailable");
      }
      try {
        return toReport(refreshRepositoryKnowledge(cwd, resolution.target, { dryRun: options.dryRun }));
      } catch (error) {
        // A refused repository (e.g. a containment violation) fails alone, with nothing written.
        return { ...unavailableReport(resolution.repositoryId, error instanceof Error ? error.message : String(error)), status: "failed" as const };
      }
    });
  } catch (error) {
    repositories = [unavailableReport(options.repositoryId ?? "unknown", error instanceof Error ? error.message : String(error))];
  }

  const result: KnowledgeRefreshCommandResult = {
    overall_status: aggregateStatus(repositories.map((entry) => entry.status)),
    repositories,
  };
  render(result, options.json, deps.out, Boolean(options.dryRun));
  return result.overall_status === "OK" ? 0 : 1;
}

function toReport(result: RefreshRepositoryResult): RepositoryRefreshReport {
  return {
    repository_id: result.repository_id,
    status: result.status,
    reason: result.reason,
    content_revision: result.content_revision,
    previous_content_revision: result.previous_content_revision,
    demoted: result.demoted,
    wrote_files: result.wrote_files,
    errors: result.errors,
    warnings: result.warnings,
  };
}

function unavailableReport(repositoryId: string, reason: string): RepositoryRefreshReport {
  return {
    repository_id: repositoryId,
    status: "unavailable",
    reason,
    content_revision: null,
    previous_content_revision: null,
    demoted: [],
    wrote_files: [],
    errors: [],
    warnings: [],
  };
}

function aggregateStatus(statuses: string[]): "OK" | "PARTIAL" | "FAILED" {
  if (!statuses.length) return "FAILED";
  const ok = statuses.filter((status) => status === "refreshed" || status === "already-current" || status === "review-needed");
  const bad = statuses.filter((status) => status === "unavailable" || status === "failed");
  if (bad.length === 0) return "OK";
  if (ok.length === 0) return "FAILED";
  return "PARTIAL";
}

function render(result: KnowledgeRefreshCommandResult, json: boolean, out: (line: string) => void, dryRun: boolean): void {
  if (json) {
    out(JSON.stringify(result, null, 2));
    return;
  }
  out(`Knowledge refresh: ${result.overall_status}${dryRun ? " (dry run: nothing was written)" : ""}`);
  for (const entry of result.repositories) {
    out(`- ${entry.repository_id}: ${entry.status.toUpperCase()}${entry.reason ? ` (${entry.reason})` : ""}`);
    for (const warning of entry.warnings) out(`  Warning: ${warning}`);
    for (const demotion of entry.demoted) out(`  ${dryRun ? "Would demote" : "Demoted"} ${demotion.relative_path}: ${demotion.from_status} -> ${demotion.to_status}`);
    if (entry.content_revision) out(`  Content revision: ${entry.content_revision}`);
  }
}
