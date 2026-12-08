import * as fs from "node:fs";
import * as path from "node:path";
import { sha256 } from "../utils/hashing.js";
import { CliError } from "../types/index.js";
import { selectCandidates, type RankedCandidate } from "./candidate-ranker.js";
import { defaultContextResolverIo, parseIndexReferences } from "./index-reader.js";
import { resolveRepositoryFile, resolveRepositoryRoutes } from "./repository-router.js";
import { matchTriggers } from "./trigger-matcher.js";
import { adoptionIndexRelative, readAdoptionIndex } from "../knowledge/adoption.js";
import { readAdoptionApprovals, type AdoptedApprovalRecord } from "../knowledge/adoption-approval.js";
import { projectDirFor } from "../knowledge/placement.js";
import type { ContextDiagnostic, ContextResolutionInput, ContextResolutionResult, KnowledgeStatus, KnowledgeTrust, SelectedContextEntry } from "./types.js";

const STATUSES = new Set<KnowledgeStatus>(["draft", "approved", "stale", "conflicted"]);
const TRUST = new Set<KnowledgeTrust>(["verified", "approved", "draft", "stale", "conflicted", "external-untrusted"]);

/** The authoritative approval record a route's knowledge is compared against, when the control project holds it. */
function approvalRecordFor(project: any, repoId: string): unknown {
  const member = (project?.workspace?.repos ?? []).find((repo: any) => repo?.id === repoId);
  if (member) return member.knowledge?.approval ?? null;
  return undefined;
}

/** Deterministic, index-first context selection. It never scans sibling repositories. */
export function resolveTaskContext(input: ContextResolutionInput): ContextResolutionResult {
  const io = input.io ?? defaultContextResolverIo();
  const started = io.monotonicMs();
  const recordedAt = input.now ?? io.now();
  const contextMode = input.contextMode ?? "knowledge-aware";
  const diagnostics: ContextDiagnostic[] = [];
  const routeResult = resolveRepositoryRoutes(input);
  diagnostics.push(...routeResult.diagnostics);
  const telemetry = {
    schema_version: 1 as const, task_id: input.taskId, phase: input.phase, context_mode: contextMode,
    candidate_index_entries_inspected: 0, candidate_documents_identified: 0, documents_selected: 0,
    document_bodies_loaded: 0, repository_indexes_opened: 0, estimated_bytes_loaded: 0,
    estimated_tokens_loaded: 0, estimate_method: "utf8-bytes-divided-by-4" as const,
    selection_replay_hits: 0, invalidated_selections: 0, context_expansion_requests: routeResult.proposals.length,
    agent_reported_context_count: input.agentReportedContext?.length ?? 0,
    blocked_repositories: [...routeResult.blocked].sort(), unavailable_repositories: [...routeResult.unavailable].sort(),
    selection_reasons: {} as Record<string, string[]>, resolver_duration_ms: 0, recorded_at: recordedAt,
  };
  const candidates: RankedCandidate[] = [];

  for (const route of routeResult.routes) {
    if (route.placement === "reference-only") {
      diagnostics.push({ state: "unavailable", repo_id: route.repoId, reasons: ["reference-only repositories do not provide approved persistent knowledge; use task-scoped inspection when explicitly required"] });
      continue;
    }
    // Existing documentation indexed in place (Task 07): unverified drafts unless a human approved the
    // exact content (F-06); selected by trigger like any other.
    let adoptedAny = false;
    try {
      const adoption = readAdoptionIndex(input.controlRoot, projectDirFor(input.namespace), route.repoId);
      let approvals = new Map<string, AdoptedApprovalRecord>();
      if (adoption) {
        try { approvals = new Map((readAdoptionApprovals(input.controlRoot, projectDirFor(input.namespace), route.repoId)?.approvals ?? []).map((record) => [record.path, record])); }
        catch (error) { diagnostics.push({ state: "stale", repo_id: route.repoId, reasons: [`${error instanceof Error ? error.message : String(error)} Adopted documents are treated as unverified drafts.`] }); }
      }
      for (const entry of adoption?.entries ?? []) {
        if (entry.duplicate_of) continue;
        telemetry.candidate_index_entries_inspected += 1;
        adoptedAny = true;
        try {
          const absolutePath = resolveRepositoryFile(route.root, entry.path);
          const leaf = fs.lstatSync(path.resolve(route.root, entry.path), { throwIfNoEntry: false });
          if (!leaf) { diagnostics.push({ state: "unavailable", repo_id: route.repoId, relative_path: entry.path, reasons: ["adopted document was deleted or moved since it was indexed; re-run knowledge adopt"] }); continue; }
          if (leaf.isSymbolicLink() || !leaf.isFile()) throw new Error(`Adopted document must be a regular file: ${entry.path}`);
          telemetry.candidate_documents_identified += 1;
          // Approved only while the indexed content is the content the human approved; the body is checked again when it is loaded.
          const record = approvals.get(entry.path);
          const approved = record !== undefined && record.sha256 === entry.sha256;
          if (record && !approved) diagnostics.push({ state: "stale", repo_id: route.repoId, relative_path: entry.path, reasons: ["adopted document changed since a human approved it; treated as an unverified draft until it is approved again"] });
          candidates.push({
            repoId: route.repoId, knowledgeId: entry.title, category: entry.category, relativePath: entry.path, absolutePath,
            indexRevision: `adopted:${entry.sha256}`, status: approved ? "approved" : "draft", trust: approved ? "approved" : "draft", // a shared title is only a warning; it never blocks selection
            reasons: matchTriggers({ topics: input.topics ?? [], changedPaths: input.changedPaths ?? [], topicTriggers: entry.topic_triggers, pathTriggers: [] }),
            metadataBytes: 0, adoptedSha: entry.sha256,
          });
        } catch (error) { diagnostics.push({ state: "blocked", repo_id: route.repoId, relative_path: entry.path, reasons: [error instanceof Error ? error.message : String(error)] }); }
      }
    } catch (error) { diagnostics.push({ state: "blocked", repo_id: route.repoId, relative_path: adoptionIndexRelative(projectDirFor(input.namespace), route.repoId), reasons: [error instanceof Error ? error.message : String(error)] }); }
    let indexFile: string;
    try { indexFile = resolveRepositoryFile(route.root, route.indexRelativePath); }
    catch (error) {
      telemetry.blocked_repositories.push(route.repoId);
      diagnostics.push({ state: "blocked", repo_id: route.repoId, reasons: [error instanceof Error ? error.message : String(error)] });
      continue;
    }
    if (!io.exists(indexFile)) {
      if (adoptedAny) continue; // adopted documentation stands in for a missing canonical index
      telemetry.unavailable_repositories.push(route.repoId);
      diagnostics.push({ state: "unavailable", repo_id: route.repoId, relative_path: route.indexRelativePath, reasons: ["managed repository knowledge index is missing"] });
      continue;
    }
    const indexText = io.readIndex(indexFile);
    telemetry.repository_indexes_opened += 1;
    telemetry.estimated_bytes_loaded += Buffer.byteLength(indexText, "utf8");
    const indexRevision = `sha256:${sha256(indexText)}`;
    const knowledgeRoot = path.dirname(indexFile);
    const references = parseIndexReferences(indexText);
    // Verified lazily: only when a document in this repository claims approved/verified trust, so
    // repositories without such claims pay nothing (N03). A recorded approval that cannot be
    // compared (an oversized or unreadable document makes the revision uncomputable) is
    // unverified, never "unchanged": fail closed to draft trust (N02).
    let approvalChecked = false;
    let approvalDrifted = false;
    const approvalDrift = (): boolean => {
      if (approvalChecked) return approvalDrifted;
      approvalChecked = true;
      let reason = "knowledge changed since human approval; approved labels are treated as draft until it is re-approved";
      try {
        const state = io.approvalState?.(route.root, knowledgeRoot, route.repoId, approvalRecordFor(input.project, route.repoId));
        if (state === "changed-since-approval") approvalDrifted = true;
        else if (state === "not-approved" || state === "unknown") {
          // A document may only claim approval when a verifiable human approval record backs it (F04).
          approvalDrifted = true;
          reason = state === "not-approved"
            ? "documents claim approval but no human approval record exists for this repository; approved labels are treated as draft"
            : "the human approval record for this repository could not be read or has no content revision; approved labels are treated as draft";
        }
      }
      catch (error) {
        approvalDrifted = true;
        reason = `knowledge approval could not be verified (${error instanceof Error ? error.message : String(error)}); approved labels are treated as draft`;
      }
      if (approvalDrifted) diagnostics.push({ state: "stale", repo_id: route.repoId, reasons: [reason] });
      return approvalDrifted;
    };
    telemetry.candidate_index_entries_inspected += references.length;
    for (const reference of references) {
      let absolutePath: string;
      try {
        absolutePath = resolveRepositoryFile(knowledgeRoot, reference);
        // Only regular Markdown files are hashed into the approved content revision, so only those
        // may be selected as knowledge: an indexed link (even inside the knowledge root) or a
        // non-Markdown target could change without changing the approved revision.
        const declared = path.resolve(knowledgeRoot, reference);
        const leaf = fs.lstatSync(declared, { throwIfNoEntry: false });
        if (leaf?.isSymbolicLink()) throw new Error(`Knowledge document is a symlink and cannot be trusted: ${reference}`);
        if (leaf && (!leaf.isFile() || path.extname(reference) !== ".md")) throw new Error(`Knowledge document must be a regular .md file: ${reference}`);
        // On case-insensitive filesystems "a.md" can open "a.MD", which the validator does not hash.
        // Require the exact on-disk name so selected content is always inside the approved revision.
        if (leaf && !fs.readdirSync(path.dirname(declared)).includes(path.basename(declared))) {
          throw new Error(`Knowledge document name does not match the file on disk exactly: ${reference}`);
        }
      }
      catch (error) {
        diagnostics.push({ state: "blocked", repo_id: route.repoId, relative_path: reference, reasons: [error instanceof Error ? error.message : String(error)] });
        continue;
      }
      if (!io.exists(absolutePath)) {
        diagnostics.push({ state: "unavailable", repo_id: route.repoId, relative_path: reference, reasons: ["indexed knowledge document is missing"] });
        continue;
      }
      const frontmatter = io.readFrontmatter(absolutePath);
      telemetry.estimated_bytes_loaded += frontmatter.bytesRead;
      telemetry.candidate_documents_identified += 1;
      const metadata = frontmatter.metadata ?? {};
      const claimedStatus = normalizeStatus(metadata.status);
      const claimedTrust = normalizeTrust(metadata.trust, claimedStatus);
      // Frontmatter is editable after approval: never let a drifted document keep approved trust.
      const claimsApproval = claimedStatus === "approved" || claimedTrust === "approved" || claimedTrust === "verified";
      const drifted = claimsApproval && approvalDrift();
      const status = drifted && claimedStatus === "approved" ? "draft" : claimedStatus;
      const trust = drifted && (claimedTrust === "approved" || claimedTrust === "verified") ? "draft" : claimedTrust;
      const repoRelative = path.relative(route.root, absolutePath).replaceAll("\\", "/");
      const knowledgeId = stringValue(metadata.feature) ?? stringValue(metadata.id) ?? path.basename(reference, ".md");
      const reasons = matchTriggers({
        topics: input.topics ?? [], changedPaths: input.changedPaths ?? [],
        topicTriggers: stringArray(metadata.topic_triggers ?? metadata.context_triggers),
        pathTriggers: stringArray(metadata.path_triggers),
      });
      candidates.push({ repoId: route.repoId, knowledgeId, category: reference.split("/")[0] ?? "system", relativePath: repoRelative, absolutePath, indexRevision, status, trust, reasons, metadataBytes: frontmatter.bytesRead });
    }
  }

  const decision = selectCandidates(candidates, contextMode);
  for (const { candidate, reason } of decision.rejected) {
    const state = candidate.status === "conflicted" || candidate.trust === "conflicted" ? "conflicted" : candidate.status === "stale" || candidate.trust === "stale" ? "stale" : "rejected";
    diagnostics.push({ state, repo_id: candidate.repoId, knowledge_id: candidate.knowledgeId, relative_path: candidate.relativePath, reasons: [reason, ...candidate.reasons] });
  }
  const prior = new Map((input.priorSelection ?? []).map((entry) => [`${entry.repo_id}:${entry.relative_path}`, entry]));
  const selected: SelectedContextEntry[] = [];
  for (const candidate of decision.selected) {
    const body = io.readDocument(candidate.absolutePath);
    telemetry.document_bodies_loaded += 1;
    telemetry.estimated_bytes_loaded += Buffer.byteLength(body, "utf8");
    const revision = `sha256:${sha256(body)}`;
    // An adopted document edited after indexing is stale until the index is refreshed; an approval of it no longer applies.
    const driftedAdoption = candidate.adoptedSha !== undefined && candidate.adoptedSha !== sha256(body);
    if (driftedAdoption) { candidate.status = "stale"; candidate.trust = "stale"; candidate.reasons = [...candidate.reasons, "adopted document changed since it was indexed"]; }
    const entry: SelectedContextEntry = {
      repo_id: candidate.repoId, knowledge_id: candidate.knowledgeId, relative_path: candidate.relativePath,
      content_revision: revision, index_revision: candidate.indexRevision, status: candidate.status, trust: candidate.trust,
      phase: input.phase, context_mode: contextMode, selection_reasons: candidate.reasons,
      freshness: { state: candidate.status === "stale" || candidate.trust === "stale" ? "stale" : "current", checked_at: recordedAt },
      resolved_at: recordedAt,
    };
    const previous = prior.get(`${entry.repo_id}:${entry.relative_path}`);
    if (previous?.content_revision === entry.content_revision && previous.index_revision === entry.index_revision) telemetry.selection_replay_hits += 1;
    else if (previous) telemetry.invalidated_selections += 1;
    telemetry.selection_reasons[`${entry.repo_id}:${entry.knowledge_id}`] = entry.selection_reasons;
    diagnostics.push({ state: candidate.status === "stale" ? "stale" : "selected", repo_id: candidate.repoId, knowledge_id: candidate.knowledgeId, relative_path: candidate.relativePath, reasons: candidate.reasons });
    selected.push(entry);
  }
  telemetry.documents_selected = selected.length;
  telemetry.estimated_tokens_loaded = Math.ceil(telemetry.estimated_bytes_loaded / 4);
  telemetry.blocked_repositories = [...new Set(telemetry.blocked_repositories)].sort();
  telemetry.unavailable_repositories = [...new Set(telemetry.unavailable_repositories)].sort();
  telemetry.resolver_duration_ms = Math.max(0, io.monotonicMs() - started);
  return {
    status: telemetry.blocked_repositories.length || telemetry.unavailable_repositories.length || routeResult.blocked.length || routeResult.unavailable.length ? "blocked" : "resolved",
    selected_context: selected, mandatory_context: [...(input.mandatoryContext ?? [])], diagnostics,
    scope_expansion_proposals: routeResult.proposals, agent_reported_context: [...(input.agentReportedContext ?? [])], telemetry,
  };
}

function normalizeStatus(value: unknown): KnowledgeStatus {
  if (typeof value === "string" && STATUSES.has(value as KnowledgeStatus)) return value as KnowledgeStatus;
  return "draft";
}
function normalizeTrust(value: unknown, status: KnowledgeStatus): KnowledgeTrust {
  if (typeof value === "string" && TRUST.has(value as KnowledgeTrust)) return value as KnowledgeTrust;
  return status;
}
function stringArray(value: unknown): string[] { return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []; }
function stringValue(value: unknown): string | undefined { return typeof value === "string" && value.trim() ? value.trim() : undefined; }

export function assertContextResolved(result: ContextResolutionResult): void {
  if (result.status !== "resolved") {
    const reasons = result.diagnostics.filter((item) => item.state === "blocked" || item.state === "unavailable").flatMap((item) => item.reasons);
    throw new CliError(`Context resolution blocked: ${reasons.join("; ") || "repository context is unavailable"}`);
  }
}
