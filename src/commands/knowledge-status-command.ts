import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath } from "../framework/paths.js";
import { describeAdoption, listAdoptionSummaries, type AdoptionSummary } from "../knowledge/adoption.js";
import { resolveRefreshTargets } from "../knowledge/refresh-targets.js";
import { validateKnowledgeRoot } from "../knowledge/validator.js";
import { knowledgeApprovalState } from "../knowledge/approval-drift.js";
import { sourceChangesSince } from "../knowledge/source-drift.js";
import { CliError, type Deps } from "../types/index.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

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
  /** Existing documentation indexed by `knowledge adopt` (always unverified drafts). */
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
        const adopted = listAdoptionSummaries(path.resolve(cwd), projectDirOf(cwd), entry.repository_id)[0];
        return { ...entry, ...(target ? { approval: approvalDrift(target.controlRoot, target.targetRepositoryPath, target.targetKnowledgeRoot, entry.repository_id) } : {}), ...(adopted ? { adopted } : {}) };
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

function readBaselineSourceHead(controlRoot: string, repositoryId: string): string | null {
  const discovery = discoverNamespace(controlRoot);
  if (discovery.status !== "configured") return null;
  const file = path.join(controlRoot, localPath(discovery.ns, `knowledge-refresh/${repositoryId}.json`));
  try {
    const parsed = JSON.parse(readBoundedText(file, MAX_REPOSITORY_TEXT_BYTES, "knowledge-status-command.ts input"));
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
    const parsed = JSON.parse(readBoundedText(file, MAX_REPOSITORY_TEXT_BYTES, "knowledge-status-command.ts input"));
    return typeof parsed?.content_revision === "string" ? parsed.content_revision : null;
  } catch {
    return null;
  }
}

function approvalDrift(controlRoot: string, repoRoot: string, knowledgeRoot: string, repositoryId: string): NonNullable<KnowledgeStatusEntry["approval"]> {
  // A workspace member's approval is recorded in the control repository's registry, not in the
  // member checkout; use it whenever the control repository registers this repository.
  const record = workspaceApprovalRecord(controlRoot, repositoryId);
  // For a member, an unreadable control registry must not fall back to the member checkout.
  if (record === UNREADABLE) return { state: "unknown" };
  // A member repository (different from the control repository) never falls back to its own
  // checkout: without a control registry entry its approval state is unknown.
  if (record === undefined && path.resolve(controlRoot) !== path.resolve(repoRoot)) return { state: "unknown" };
  return { state: knowledgeApprovalState(repoRoot, knowledgeRoot, repositoryId, record) };
}

const UNREADABLE = Symbol("unreadable-control-registry");

function workspaceApprovalRecord(controlRoot: string, repositoryId: string): unknown {
  const discovery = discoverNamespace(controlRoot);
  if (discovery.status !== "configured") return undefined;
  try {
    const project = readBoundedYaml(path.join(controlRoot, discovery.ns.projectDir, "project.yaml")) as any;
    const member = (project?.workspace?.repos ?? []).find((repo: any) => repo?.id === repositoryId);
    return member ? (member.knowledge?.approval ?? null) : undefined;
  } catch {
    return discovery.manifest?.identity?.mode === "workspace" ? UNREADABLE : undefined;
  }
}
