import type { ContextMode, KnowledgeStatus, KnowledgeTrust } from "./types.js";

export interface RankedCandidate {
  repoId: string;
  knowledgeId: string;
  category: string;
  relativePath: string;
  absolutePath: string;
  indexRevision: string;
  status: KnowledgeStatus;
  trust: KnowledgeTrust;
  reasons: string[];
  metadataBytes: number;
  /** Set for adopted (indexed-in-place) documents: the content revision recorded when indexed. */
  adoptedSha?: string;
}

const STATUS_SCORE: Record<KnowledgeStatus, number> = { approved: 40, draft: 20, stale: 5, conflicted: -1000 };
const TRUST_SCORE: Record<KnowledgeTrust, number> = { verified: 30, approved: 25, draft: 10, stale: 2, conflicted: -1000, "external-untrusted": -10 };

export function rankCandidates(candidates: RankedCandidate[]): RankedCandidate[] {
  return [...candidates].sort((left, right) => score(right) - score(left) || left.repoId.localeCompare(right.repoId) || left.relativePath.localeCompare(right.relativePath) || left.knowledgeId.localeCompare(right.knowledgeId));
}

export function selectCandidates(candidates: RankedCandidate[], mode: ContextMode): { selected: RankedCandidate[]; rejected: Array<{ candidate: RankedCandidate; reason: string }> } {
  const selected: RankedCandidate[] = [];
  const rejected: Array<{ candidate: RankedCandidate; reason: string }> = [];
  const costCoverage = new Set<string>();
  for (const candidate of rankCandidates(candidates)) {
    if (!candidate.reasons.length) { rejected.push({ candidate, reason: "no topic or changed-path trigger matched" }); continue; }
    if (candidate.status === "conflicted" || candidate.trust === "conflicted") { rejected.push({ candidate, reason: "conflicted knowledge cannot be selected" }); continue; }
    if (mode === "cost-optimized") {
      if (candidate.status !== "approved" || !["approved", "verified"].includes(candidate.trust)) { rejected.push({ candidate, reason: "cost-optimized strategy excludes lower-trust optional context" }); continue; }
      const coverage = `${candidate.repoId}:${candidate.category}`;
      if (costCoverage.has(coverage)) { rejected.push({ candidate, reason: "cost-optimized strategy already selected higher-ranked coverage for this repository/category" }); continue; }
      costCoverage.add(coverage);
    }
    selected.push(candidate);
  }
  return { selected, rejected };
}

function score(candidate: RankedCandidate): number {
  const path = candidate.reasons.filter((reason) => reason.startsWith("path:")).length;
  const topic = candidate.reasons.filter((reason) => reason.startsWith("topic:")).length;
  return path * 100 + topic * 50 + STATUS_SCORE[candidate.status] + TRUST_SCORE[candidate.trust];
}
