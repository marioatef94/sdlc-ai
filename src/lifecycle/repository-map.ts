import type { PhaseChangeReview } from "./phase-change-review.js";
import { safeDisplayText } from "../utils/public-text.js";

export interface TaskRepositoryMapEntry {
  id: string;
  registered: boolean;
  role: "target" | "validation-only" | "context-only" | "control" | "unexpected";
  expected_change: boolean | null;
  actual_changes: Array<{ phase: string; path: string; change: string; authorization: string }>;
  expected_areas: string[];
  relationships: Array<{ repository: string; type: string; impact: string }>;
  reasons: string[];
  deviation: boolean;
}

export interface TaskRepositoryMap {
  repositories: TaskRepositoryMapEntry[];
  unexpected_changed_repositories: string[];
  scope_expansion_proposals: Array<{ repository: string; status: string }>;
}

/** A view over the task's existing repository scope, contracts and phase change reviews. */
export function deriveTaskRepositoryMap(project: any, manifest: any, runtime?: any, testing?: any): TaskRepositoryMap {
  const control = String(project?.repo?.id ?? "");
  const registrations = new Set<string>([control, ...(project?.workspace?.repos ?? []).map((repo: any) => String(repo.id))]);
  const primary = String(manifest?.repos?.primary || control);
  const supporting = new Set<string>(manifest?.repos?.supporting ?? []);
  const affected = new Map<string, any>((manifest?.repos?.affected ?? []).map((repo: any) => [String(repo.name), repo]));
  const planned = new Set<string>((manifest?.source_control?.repositories ?? []).map((repo: any) => String(repo.repo_id)));
  const changes = new Map<string, TaskRepositoryMapEntry["actual_changes"]>();
  const areas = new Map<string, Set<string>>();
  for (const review of (runtime?.phase_change_reviews ?? []) as PhaseChangeReview[]) {
    for (const change of review.changes ?? []) {
      if (change.responsibility !== "repository" && change.responsibility !== "project-knowledge") continue;
      const id = String(change.repo_id);
      const path = safeRelative(change.path);
      if (!path) continue;
      const row = changes.get(id) ?? [];
      row.push({ phase: review.phase, path, change: change.change, authorization: change.authorization });
      changes.set(id, row);
    }
  }
  for (const write of runtime?.active_phase_change?.authorized_writes ?? []) {
    const id = String(write.repo_id);
    const pattern = safeRelative(write.pattern);
    if (pattern && write.responsibility === "repository") {
      const set = areas.get(id) ?? new Set<string>(); set.add(pattern); areas.set(id, set);
    }
  }
  const contractIds = (manifest?.contracts ?? []).flatMap((contract: any) => [contract.owner, contract.consumer, contract.provider]).filter(Boolean).map(String).filter(isRepoId);
  const testingIds = (testing?.impacted_repos ?? []).map((repo: any) => String(repo.id));
  const ids = new Set<string>([primary, ...(project?.mode === "workspace" ? [control] : []), ...supporting, ...affected.keys(), ...planned, ...changes.keys(), ...contractIds, ...testingIds].filter(isRepoId));
  const repositories = [...ids].sort().map((id): TaskRepositoryMapEntry => {
    const record = affected.get(id);
    const explicit = record?.change_expected;
    const expected_change = explicit === true || explicit === "true" || planned.has(id) ? true : explicit === false || explicit === "false" ? false : null;
    const actual_changes = changes.get(id) ?? [];
    const deviation = actual_changes.length > 0 && expected_change !== true;
    const role = deviation && !registrations.has(id) ? "unexpected"
      : expected_change ? "target"
      : record?.validation_expected || testingIds.includes(id) ? "validation-only"
      : record?.access === "read-only-analysis" ? "context-only"
      : id === control ? "control" : "context-only";
    const contractRelationships = (manifest?.contracts ?? []).flatMap((contract: any) => {
      const parties = [contract.owner, contract.consumer, contract.provider].filter(Boolean).map(String);
      return parties.includes(id) ? parties.filter((party: string) => party !== id && isRepoId(party)).map((repository: string) => ({ repository, type: String(contract.type), impact: String(contract.impact) })) : [];
    });
    const registered = (project?.workspace?.repos ?? []).find((repo: any) => repo.id === id);
    const relationships = [...contractRelationships, ...(registered?.relationships ?? []).filter((item: any) => item.status === "approved" && isRepoId(item.repo_id))
      .map((item: any) => ({ repository: String(item.repo_id), type: String(item.type ?? "dependency"), impact: "registered" }))];
    const reasons = [record?.reason ? safeDisplayText(record.reason) : undefined, record?.role ? `affected: ${record.role}` : undefined, id === primary ? "primary repository" : undefined,
      planned.has(id) ? "task branch provisioned" : undefined, testingIds.includes(id) ? "testing impact" : undefined,
      actual_changes.length ? "phase change review" : undefined, id === control && project?.mode === "workspace" ? "workspace control artifacts" : undefined].filter((value): value is string => Boolean(value));
    return { id, registered: registrations.has(id), role, expected_change, actual_changes,
      expected_areas: [...new Set([...(record?.expected_areas ?? []), ...(areas.get(id) ?? [])])].sort(), relationships, reasons, deviation };
  });
  return { repositories,
    unexpected_changed_repositories: repositories.filter((repo) => repo.deviation).map((repo) => repo.id),
    scope_expansion_proposals: (manifest?.repos?.scope_expansion_proposals ?? []).filter((proposal: any) => isRepoId(proposal.candidate_repo)).map((proposal: any) => ({ repository: String(proposal.candidate_repo), status: String(proposal.approval_status) })),
  };
}

function safeRelative(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replaceAll("\\", "/");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized) || normalized.split("/").includes("..")) return null;
  return normalized;
}

function isRepoId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9-]{1,31}$/.test(value);
}
