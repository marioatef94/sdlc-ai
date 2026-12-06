import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { resolveRepositoryTarget } from "../context/repository-router.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { effectiveReadiness } from "../integrations/capability-resolution.js";
import { checkEvidenceCommits, selectExternalSources, type EvidenceCommitCheck, type SelectedExternalSource } from "../knowledge/external-sources.js";
import type { Deps } from "../types/index.js";
import { CliError } from "../types/index.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export interface KnowledgeSourcesOptions {
  repositoryId?: string;
  all: boolean;
  json: boolean;
}

interface SourceReport extends SelectedExternalSource {
  readiness: Record<string, string>;
  evidence_commits: EvidenceCommitCheck[];
}

export interface KnowledgeSourcesResult {
  repositories: Array<{
    repository_id: string;
    sources: SourceReport[];
    excluded: Array<{ id: string; reason: string }>;
  }>;
}

/**
 * `poimen knowledge sources` — read-only. Reports which registered external sources of truth
 * apply to each repository, their authority class, the recorded staleness baseline, stored
 * per-capability readiness of the retrieving connection, and, for dated evidence, whether the
 * repository moved since the observation. It never contacts a provider and never writes.
 */
export function runKnowledgeSourcesCommand(cwd: string, options: KnowledgeSourcesOptions, deps: Pick<Deps, "out">): number {
  if (options.repositoryId && options.all) throw new CliError("Provide either --repo <repo-id> or --all, not both.");
  const root = path.resolve(cwd);
  const discovery = discoverNamespace(root);
  if (discovery.status === "conflict") throw new CliError(discovery.reason);
  if (discovery.status !== "configured") throw new CliError("No configured Poimen namespace was found in this repository.");
  const project = readBoundedYaml(path.join(root, projectPath(discovery.ns, "project.yaml"))) as any;
  const localFile = path.join(root, localPath(discovery.ns, "config.yaml"));
  const local = fs.existsSync(localFile) ? readBoundedYaml(localFile) as any : {};
  const registered = (project?.workspace?.repos ?? []).filter((repo: any) => repo?.enabled !== false).map((repo: any) => String(repo.id));
  const known = new Set<string>([...registered, project?.repo?.id].filter(Boolean));
  if (options.repositoryId && !known.has(options.repositoryId)) throw new CliError(`Repository "${options.repositoryId}" is not an enabled registered repository.`);
  const targets = options.repositoryId ? [options.repositoryId] : registered.length ? registered : [project?.repo?.id].filter(Boolean);

  const roots: Record<string, string | undefined> = {};
  for (const repoId of known) {
    try { roots[repoId] = resolveRepositoryTarget({ controlRoot: root, namespace: discovery.ns.id, project, local }, repoId).root; }
    catch { roots[repoId] = undefined; }
  }

  const result: KnowledgeSourcesResult = {
    repositories: targets.map((repoId: string) => {
      const selection = selectExternalSources(project, [repoId]);
      return {
        repository_id: repoId,
        sources: selection.selected.map((source) => ({
          ...source,
          readiness: Object.fromEntries((project?.integrations?.connections?.[source.connection]?.allowed_agents ?? []).map((agent: string) =>
            [agent, effectiveReadiness(local, source.connection, agent, source.capability)])),
          evidence_commits: source.authority === "dated-evidence" ? checkEvidenceCommits(source, roots) : [],
        })),
        excluded: selection.excluded,
      };
    }),
  };

  if (options.json) {
    deps.out(JSON.stringify(result, null, 2));
    return 0;
  }
  for (const repo of result.repositories) {
    deps.out(`${repo.repository_id}: ${repo.sources.length} registered source(s)`);
    for (const source of repo.sources) {
      const recorded = source.recorded ? `recorded ${source.recorded.last_modified ?? "no modified date"}${source.recorded.version ? ` v${source.recorded.version}` : ""}` : "no recorded baseline";
      const readiness = Object.entries(source.readiness).map(([agent, status]) => `${agent}=${status}`).join(", ") || "no allowed agent";
      deps.out(`  ${source.authority.padEnd(18)} ${source.role.padEnd(23)} ${source.id} (${source.scope}) — ${source.freshness}; ${recorded}; readiness ${readiness}`);
      deps.out(`    ${source.locator}`);
      for (const check of source.evidence_commits) {
        deps.out(`    evidence ${check.repo_id}@${check.recorded_commit}: ${check.state}${check.current_commit ? ` (HEAD ${check.current_commit.slice(0, 7)})` : ""}`);
      }
    }
    if (repo.excluded.length) deps.out(`  not applicable: ${repo.excluded.map((entry) => entry.id).join(", ")}`);
  }
  return 0;
}
