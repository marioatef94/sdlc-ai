export type ContextMode = "knowledge-aware" | "cost-optimized";
export type KnowledgeStatus = "draft" | "approved" | "stale" | "conflicted";
export type KnowledgeTrust = "verified" | "approved" | "draft" | "stale" | "conflicted" | "external-untrusted";
export type FreshnessState = "current" | "stale" | "conflicted" | "unavailable";
export type RepositoryPlacement = "target-repo" | "reference-only";

export interface TaskRepositoryScope {
  primary: string;
  supporting?: string[];
}

export interface ContextFreshness {
  state: FreshnessState;
  checked_at: string;
}

export interface SelectedContextEntry {
  repo_id: string;
  knowledge_id: string;
  relative_path: string;
  content_revision: string;
  index_revision: string;
  status: KnowledgeStatus;
  trust: KnowledgeTrust;
  phase: string;
  context_mode: ContextMode;
  selection_reasons: string[];
  freshness: ContextFreshness;
  resolved_at: string;
}

export interface AgentReportedContextEntry {
  repo_id: string;
  relative_path: string;
  reason: string;
}

export interface MandatoryContextReference {
  kind: "lifecycle" | "guardrail";
  id: string;
  relative_path: string;
  revision?: string;
}

export type ContextDiagnosticState = "selected" | "rejected" | "blocked" | "stale" | "conflicted" | "unavailable" | "proposed";

export interface ContextDiagnostic {
  state: ContextDiagnosticState;
  repo_id: string;
  knowledge_id?: string;
  relative_path?: string;
  reasons: string[];
}

export interface ContextTelemetry {
  schema_version: 1;
  task_id: string;
  phase: string;
  context_mode: ContextMode;
  candidate_index_entries_inspected: number;
  candidate_documents_identified: number;
  documents_selected: number;
  document_bodies_loaded: number;
  repository_indexes_opened: number;
  estimated_bytes_loaded: number;
  estimated_tokens_loaded: number;
  estimate_method: "utf8-bytes-divided-by-4";
  selection_replay_hits: number;
  invalidated_selections: number;
  context_expansion_requests: number;
  agent_reported_context_count: number;
  blocked_repositories: string[];
  unavailable_repositories: string[];
  selection_reasons: Record<string, string[]>;
  resolver_duration_ms: number;
  recorded_at: string;
}

export interface ContextResolutionInput {
  controlRoot: string;
  namespace: string;
  project: any;
  local: any;
  taskRuntime?: any;
  taskId: string;
  phase: string;
  repositories: TaskRepositoryScope;
  contextMode?: ContextMode;
  changedPaths?: string[];
  topics?: string[];
  mandatoryContext?: MandatoryContextReference[];
  /**
   * Additional indexed knowledge the active coding agent independently loaded
   * beyond this index-first resolution, reported for honest telemetry/audit.
   * The resolver never validates, ranks, or budgets these entries — it only
   * records what the agent says it used. Not a semantic classifier: Poimen
   * still owns index-based selection; this is the delegated-reasoning escape
   * hatch, not a second selection engine.
   */
  agentReportedContext?: AgentReportedContextEntry[];
  priorSelection?: SelectedContextEntry[];
  now?: string;
  maxRelationshipHops?: number;
  io?: ContextResolverIo;
}

export interface ContextResolutionResult {
  status: "resolved" | "blocked";
  selected_context: SelectedContextEntry[];
  mandatory_context: MandatoryContextReference[];
  diagnostics: ContextDiagnostic[];
  scope_expansion_proposals: Array<{ candidate_repo: string; from_repo: string; reason: string }>;
  agent_reported_context: AgentReportedContextEntry[];
  telemetry: ContextTelemetry;
}

export interface ContextResolverIo {
  exists(file: string): boolean;
  realpath(file: string): string;
  readIndex(file: string): string;
  readFrontmatter(file: string): { metadata: Record<string, unknown> | null; bytesRead: number };
  readDocument(file: string): string;
  now(): string;
  monotonicMs(): number;
  /**
   * Optional: whether a repository's knowledge still matches its recorded human approval.
   * When it reports `changed-since-approval`, approved/verified labels in that repository's
   * documents are not trusted for selection (R09). Absent in injected test IO = no check.
   */
  approvalState?(repoRoot: string, knowledgeRoot: string, repoId: string, approvalRecord?: unknown): "matches-approved" | "changed-since-approval" | "not-approved" | "unknown";
}

export interface ResolvedRepositoryRoute {
  repoId: string;
  root: string;
  placement: RepositoryPlacement;
  indexRelativePath: string;
  relationships: Array<{ repo_id: string; status: string }>;
}
