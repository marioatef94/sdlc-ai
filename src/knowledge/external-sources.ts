import { spawnSync } from "node:child_process";

/**
 * Registered external sources of truth (D-078): canonical locators for externally hosted
 * requirements, decisions, snapshots, and work trackers, scoped to registered repositories.
 * Poimen records where a source lives and how much authority it carries; the active coding
 * agent retrieves it live through the named logical connection. Nothing here fetches.
 */

export type ExternalSourceAuthority = "intended-behavior" | "dated-evidence" | "work-management" | "reference";
export type ExternalSourceFreshness = "live-retrieval-required" | "reverify-against-repository";

export interface ExternalSourceRecord {
  id: string;
  title: string;
  connection: string;
  capability: string;
  locator: string;
  native_id: string;
  role: string;
  authority: ExternalSourceAuthority;
  repos: string[];
  recorded?: {
    recorded_at: string;
    last_modified?: string | null;
    version?: string | null;
    evidence_as_of?: string | null;
    evidence_commits?: Record<string, string>;
  };
}

export interface SelectedExternalSource {
  id: string;
  title: string;
  role: string;
  authority: ExternalSourceAuthority;
  connection: string;
  capability: string;
  locator: string;
  native_id: string;
  scope: "repository" | "workspace";
  matched_repos: string[];
  freshness: ExternalSourceFreshness;
  recorded: ExternalSourceRecord["recorded"] | null;
}

export interface ExternalSourceSelection {
  selected: SelectedExternalSource[];
  excluded: Array<{ id: string; reason: string }>;
}

/** Deterministic selection of the registered sources that apply to the given repositories. */
export function selectExternalSources(project: any, repoIds: readonly string[]): ExternalSourceSelection {
  const sources = (project?.external_sources ?? []) as ExternalSourceRecord[];
  const enabled = new Set<string>((project?.workspace?.repos ?? []).filter((repo: any) => repo?.enabled !== false).map((repo: any) => repo.id));
  if (project?.repo?.id) enabled.add(project.repo.id);
  const requested = [...new Set(repoIds)].filter((id) => enabled.has(id));
  const selected: SelectedExternalSource[] = [];
  const excluded: Array<{ id: string; reason: string }> = [];
  for (const source of [...sources].sort((left, right) => left.id.localeCompare(right.id))) {
    const workspaceWide = source.repos.includes("*");
    const matched = workspaceWide ? requested : requested.filter((id) => source.repos.includes(id));
    if (!matched.length) {
      excluded.push({ id: source.id, reason: `scoped to ${source.repos.join(", ")}; not registered for ${requested.join(", ") || "the requested repositories"}` });
      continue;
    }
    selected.push({
      id: source.id, title: source.title, role: source.role, authority: source.authority,
      connection: source.connection, capability: source.capability, locator: source.locator, native_id: source.native_id,
      scope: workspaceWide ? "workspace" : "repository", matched_repos: matched,
      freshness: source.authority === "dated-evidence" ? "reverify-against-repository" : "live-retrieval-required",
      recorded: source.recorded ?? null,
    });
  }
  return { selected, excluded };
}

export interface EvidenceCommitCheck {
  repo_id: string;
  recorded_commit: string;
  current_commit: string | null;
  state: "same-commit" | "repository-changed" | "unavailable";
}

/** Compare a dated-evidence source's recorded commits with each repository's current HEAD. */
export function checkEvidenceCommits(source: ExternalSourceRecord | SelectedExternalSource, repoRoots: Record<string, string | undefined>): EvidenceCommitCheck[] {
  const commits = source.recorded?.evidence_commits ?? {};
  return Object.keys(commits).sort().map((repoId) => {
    const recorded = commits[repoId]!;
    const root = repoRoots[repoId];
    const head = root ? spawnSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8", shell: false, timeout: 10_000 }) : undefined;
    const current = head?.status === 0 ? head.stdout.trim() : null;
    const state = current === null ? "unavailable" : current.startsWith(recorded) ? "same-commit" : "repository-changed";
    return { repo_id: repoId, recorded_commit: recorded, current_commit: current, state };
  });
}

/** Cross-document checks the JSON schema cannot express. Returns problem strings. */
export function externalSourceProblems(project: any): string[] {
  const problems: string[] = [];
  const sources = (project?.external_sources ?? []) as ExternalSourceRecord[];
  const registered = new Set<string>((project?.workspace?.repos ?? []).map((repo: any) => repo.id));
  if (project?.repo?.id) registered.add(project.repo.id);
  const seen = new Set<string>();
  for (const source of sources) {
    if (seen.has(source.id)) problems.push(`external-source-unique-id: duplicate external source id "${source.id}"`);
    seen.add(source.id);
    const connection = project?.integrations?.connections?.[source.connection];
    if (!connection) problems.push(`external-source-connection-membership: source "${source.id}" names unknown connection "${source.connection}"`);
    else if (!(connection.capabilities ?? []).includes(source.capability)) {
      problems.push(`external-source-capability-membership: connection "${source.connection}" does not advertise "${source.capability}" for source "${source.id}"`);
    }
    if (source.repos.includes("*") && source.repos.length > 1) problems.push(`external-source-repo-scope: source "${source.id}" combines "*" with explicit repositories`);
    for (const repoId of source.repos) {
      if (repoId !== "*" && !registered.has(repoId)) problems.push(`external-source-repo-membership: source "${source.id}" names unregistered repository "${repoId}"`);
    }
    for (const repoId of Object.keys(source.recorded?.evidence_commits ?? {})) {
      if (!registered.has(repoId)) problems.push(`external-source-repo-membership: source "${source.id}" records evidence for unregistered repository "${repoId}"`);
    }
  }
  return problems;
}
