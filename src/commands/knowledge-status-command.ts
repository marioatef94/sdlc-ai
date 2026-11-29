import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath } from "../framework/paths.js";
import { resolveRefreshTargets } from "../knowledge/refresh-targets.js";
import { validateKnowledgeRoot } from "../knowledge/validator.js";
import { sourceChangesSince } from "../knowledge/source-drift.js";
import type { Deps } from "../types/index.js";

export interface KnowledgeStatusOptions {
  repositoryId?: string;
  all: boolean;
  json: boolean;
}

export type RefreshRecommendation = "recommended" | "not-recommended" | "unknown" | "unavailable";

export interface KnowledgeStatusEntry {
  repository_id: string;
  recommendation: RefreshRecommendation;
  reason: string;
  content_revision: string | null;
  baseline_content_revision: string | null;
  /** Whether knowledge still matches what a human approved (per-artifact hashes recorded at approval). */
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
  let result: KnowledgeStatusCommandResult;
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
      const validation = validateKnowledgeRoot(resolution.target.targetKnowledgeRoot, resolution.repositoryId, false);
      if (!validation.scan_mode || validation.status === "invalid") {
        return {
          repository_id: resolution.repositoryId,
          recommendation: "unknown",
          reason: validation.errors[0] ?? "knowledge structure is incomplete",
          content_revision: validation.content_revision,
          baseline_content_revision: null,
        };
      }
      const baseline = readBaselineRevision(path.resolve(cwd), resolution.repositoryId);
      if (baseline === null) {
        return {
          repository_id: resolution.repositoryId,
          recommendation: "recommended",
          reason: "no prior refresh has been recorded",
          content_revision: validation.content_revision,
          baseline_content_revision: null,
        };
      }
      const upToDate = baseline === validation.content_revision;
      const head = readBaselineSourceHead(path.resolve(cwd), resolution.repositoryId);
      const drift = upToDate && head ? sourceChangesSince(resolution.target.targetRepositoryPath, head) : null;
      if (drift && drift.length) {
        return {
          repository_id: resolution.repositoryId,
          recommendation: "recommended",
          reason: `${drift.length} source file(s) changed since the knowledge baseline (${head!.slice(0, 7)}): ${drift.slice(0, 3).join(", ")}${drift.length > 3 ? ", …" : ""}`,
          content_revision: validation.content_revision,
          baseline_content_revision: baseline,
        };
      }
      return {
        repository_id: resolution.repositoryId,
        recommendation: upToDate ? "not-recommended" : "recommended",
        reason: upToDate ? "content revision matches the last refresh baseline" : "content revision differs from the last refresh baseline",
        content_revision: validation.content_revision,
        baseline_content_revision: baseline,
      };
    });
    result = {
      repositories: repositories.map((entry, index) => {
        const target = resolutions[index]?.target;
        return target ? { ...entry, approval: approvalDrift(target.targetRepositoryPath, target.targetKnowledgeRoot, entry.repository_id) } : entry;
      }),
    };
  } catch (error) {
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
      if (repo.approval?.state === "changed-since-approval") {
        deps.out("  Approved knowledge changed since the human approved it (content revision differs).");
        deps.out(`  Review the change and re-approve it with your coding agent's knowledge-approve workflow.`);
      }
    }
  }
  return 0;
}

function readBaselineSourceHead(controlRoot: string, repositoryId: string): string | null {
  const discovery = discoverNamespace(controlRoot);
  if (discovery.status !== "configured") return null;
  const file = path.join(controlRoot, localPath(discovery.ns, `knowledge-refresh/${repositoryId}.json`));
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof parsed?.source_head === "string" ? parsed.source_head : null;
  } catch {
    return null;
  }
}

function readBaselineRevision(controlRoot: string, repositoryId: string): string | null {
  const discovery = discoverNamespace(controlRoot);
  if (discovery.status !== "configured") return null;
  const file = path.join(controlRoot, localPath(discovery.ns, `knowledge-refresh/${repositoryId}.json`));
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof parsed?.content_revision === "string" ? parsed.content_revision : null;
  } catch {
    return null;
  }
}

/**
 * Compare persisted knowledge with the per-artifact hashes recorded when a human approved it.
 * Read-only. A changed approved document is not an error (implementation may reconcile
 * knowledge), but it must be visible so it is re-reviewed rather than silently trusted.
 */
function approvalDrift(repoRoot: string, knowledgeRoot: string, repositoryId: string): NonNullable<KnowledgeStatusEntry["approval"]> {
  const discovery = discoverNamespace(repoRoot);
  if (discovery.status !== "configured") return { state: "unknown" };
  let project: any;
  try {
    project = parseYaml(fs.readFileSync(path.join(repoRoot, discovery.ns.projectDir, "project.yaml"), "utf8"));
  } catch (error) {
    return { state: (error as NodeJS.ErrnoException).code === "ENOENT" ? "not-approved" : "unknown" };
  }
  const approval = project?.onboarding?.knowledge_approval;
  if (!approval || (approval.repo_id && approval.repo_id !== repositoryId)) return { state: "not-approved" };
  // content_revision is the semantic identity the approval workflow records; it is stable
  // across the draft -> approved status change, so it is the comparable value.
  const approvedRevision = typeof approval.content_revision === "string" ? approval.content_revision : null;
  if (!approvedRevision) return { state: "unknown" };
  const currentRevision = validateKnowledgeRoot(knowledgeRoot, repositoryId, false).content_revision;
  return currentRevision === approvedRevision
    ? { state: "matches-approved" }
    : { state: "changed-since-approval" };
}
