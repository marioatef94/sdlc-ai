/** Shared types for the adapter-neutral Poimen CLI. */

export type PlannedAction =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "PRESERVE"
  | "NO_CHANGE"
  | "CONFLICT"
  | "NOT_IMPLEMENTED";

export interface PlanEntry {
  /** Repo-relative path of the managed file. */
  path: string;
  action: PlannedAction;
  /** Owner: "core" or the adapter id. */
  owner: string;
  /** One-line human explanation of the decision. */
  reason: string;
  /** Full desired file content for CREATE/UPDATE; undefined otherwise. */
  desiredContent?: string;
  /** Wholly generated file tracked in the generated-file ledger. */
  generated?: { renderer: string; sourceContract: string; renderedSha256: string };
  /** Why a wholly generated file is updated or conflicted. */
  classification?: GeneratedClassification;
  /** Fresh render offered for explicit per-file resolution of a CONFLICT; never written implicitly. */
  proposedContent?: string;
  /** Ledger baseline (pure render) recorded for this file when planning; the verified merge base. */
  baselineSha256?: string;
  /** How the content Poimen records for this file was produced (default: the pure render). */
  provenance?: GeneratedProvenance;
  /** Content to record as written when the file itself is not rewritten (human-adopted legacy file). */
  recordedContent?: string;
  /** Explicit human (or --strategy smart safe-group) decision applied to a generated-file conflict. */
  upgradeDecision?: "generated" | "keep" | "merge" | "adopt";
}

export type GeneratedClassification =
  | "generated-update"
  | "local-customization"
  | "local-modification"
  | "unverified-provenance";

/** render: pure Poimen render; merge: approved three-way merge; adopted: human-approved legacy content. */
export type GeneratedProvenance = "render" | "merge" | "adopted";

export interface Plan {
  entries: PlanEntry[];
}

export interface StrategySet {
  create_strategy: string;
  reconcile_strategy: string;
  conflict_strategy: string;
  removal_strategy: string;
}

export interface GeneratedFileDecl extends StrategySet {
  /** May contain namespace tokens (e.g. skill paths use {{commands.skill_prefix}}) — resolve via renderTokens before use. */
  path: string;
  owner: string;
  renderer: string;
  source_contract: string;
  verification: string[];
}

export interface CoreOutputDecl extends StrategySet {
  /** Stable discriminant used for dispatch (paths are namespace-dependent, never literal-matched). */
  id: string;
  /** Namespace-token template, e.g. "{{paths.project}}/project.yaml" — resolve via renderTokens before use. */
  path: string;
  tier: string;
  owner: string;
  source_template: string;
  schema?: string;
  notes?: string;
}

export interface AdapterDescriptor {
  adapter: {
    id: string;
    product: string;
    provider: string;
    [k: string]: unknown;
  };
  runtime?: {
    command: string;
    verification: string;
    /** Regular expression whose first capture group is the runtime version. */
    version_pattern: string;
  };
  model_discovery?: {
    supported: boolean;
    mechanism?: string;
    manual_guidance?: string;
  };
  mcp_discovery?: {
    supported: boolean;
    command?: string;
    args?: string[];
    parser?: "claude-mcp-list-v1" | "codex-mcp-list-v1";
    native_id_source?: string;
    display_name_source?: string;
    status_evidence?: Record<string, string>;
    management_source?: string;
    known_limitations?: string[];
  };
  generated_files: GeneratedFileDecl[];
  [k: string]: unknown;
}

export type McpDiscoveryStatus =
  | "available"
  | "pending-authentication"
  | "unavailable"
  | "unsupported-by-agent"
  | "discovery-failed";

export type McpManagementSource = "user" | "organization" | "unknown";

export interface NativeMcpDiscovery {
  agent_id: string;
  native_id: string;
  display_name: string;
  status: McpDiscoveryStatus;
  managed_by: McpManagementSource;
  discovered_at: string;
  discovery_source: "native-agent";
  evidence: string;
  logical_connection_id?: string;
  verification?: {
    result: "available" | "pending-authentication" | "unavailable" | "not-proven";
    verified_at: string | null;
    evidence: string;
  };
}

export interface AgentMcpDiscoveryReport {
  agent_id: string;
  status: "completed" | "unsupported-by-agent" | "discovery-failed";
  connections: NativeMcpDiscovery[];
  evidence: string;
}

export interface LogicalMcpConnection {
  connection_id: string;
  /** Real provider/catalog identity when known; never inferred from connection_id. */
  provider?: string;
  display_name: string;
  capabilities?: string[];
  agents: string[];
  native_connections: NativeMcpDiscovery[];
  classification: string;
  classification_source: "poimen-catalog" | "none" | "manual";
  activation: "on-demand" | "manual-only";
  permissions: Record<string, "allowed" | "approval-required" | "prohibited">;
}

export interface WorkflowCatalogEntry {
  kind: "adoption" | "outcome" | "delivery" | "maintenance" | "utility" | "router";
  phase?: number;
  contract: string;
  neutral_command: string;
  claude_invocation: string;
  codex_invocation: string;
}

export interface WorkerCatalogEntry {
  group: string;
  contract: string;
  default_capability: string;
  allowed_phases: string[];
  activation: Record<string, { mode: "mandatory" | "conditional" | "optional" | "not-permitted"; when: string }>;
  await_policy: "required" | "not-required";
  parallelism: "independent-read" | "serialized-write" | "not-parallel";
  write_mode: string;
  fallback: "parent-execution" | "blocked" | "human-required";
  adapter_support: Record<string, {
    declared: boolean;
    materialized: boolean;
    runtime_verified: boolean;
    scoped_binding?: string;
  }>;
  role?: string;
}

export type IntegrationProviderMaturity = "GA" | "Beta" | "Preview" | "Public Alpha" | "Experimental" | "unverified";

export interface IntegrationProviderProvenance {
  publisher: string;
  type: "first-party" | "curated-third-party" | "unverified";
  official_source?: string;
  last_verified_at?: string;
}

export interface WorkerLegacyAlias {
  target: string;
  status: "deprecated";
}

export interface FrameworkContext {
  /** Absolute root of the installed poimen package (contains package.json, dist/, framework/). */
  packageRoot: string;
  /** Absolute root of the reusable framework asset tree (packageRoot/framework). */
  frameworkRoot: string;
  poimen: Record<string, unknown>;
  frameworkVersion: string;
  adapterCatalog: Record<string, { descriptor: string; [k: string]: unknown }>;
  integrationCatalog: Record<string, {
    providers: Array<{
      id: string;
      supported_transports?: string[];
      supported_bindings?: Record<string, string[]>;
      provenance?: IntegrationProviderProvenance;
      maturity?: IntegrationProviderMaturity;
      [k: string]: unknown;
    }>;
    [k: string]: any;
  }>;
  integrationProviders: Record<string, {
    id: string;
    display_name: string;
    capabilities: string[];
    purpose: string;
    default_permissions: Record<string, "allowed" | "approval-required" | "prohibited">;
    custom?: boolean;
    provenance?: IntegrationProviderProvenance;
    maturity?: IntegrationProviderMaturity;
    [k: string]: any;
  }>;
  profileCatalog: Record<string, { detection_hints?: string[]; [k: string]: unknown }>;
  roleCatalog: Record<string, {
    id: string;
    type: "core" | "specialist" | "governance-owner";
    contract_path: string;
    applicable_workflows: string[];
    binding: "required" | "additive";
    activation_conditions: Array<{ kind: "topic-trigger" | "path-trigger" | "explicit-selection"; value: string }>;
    incompatibilities: string[];
    maintainer: string;
  }>;
  workflowCatalog: Record<string, WorkflowCatalogEntry>;
  workerCatalog: Record<string, WorkerCatalogEntry>;
  workerLegacyAliases: Record<string, WorkerLegacyAlias>;
  coreOutputs: CoreOutputDecl[];
  /** Categorized guardrail catalog (kernel + category files) with computed hash. */
  guardrailCatalog: import("../guardrails/catalog.js").GuardrailCatalog;
  membershipRegistry: { checks: Array<Record<string, unknown>> };
  schemas: Record<string, object>;
  /** Read a framework-relative file as text (throws if missing). */
  readText(relPath: string): string;
  exists(relPath: string): boolean;
}

/**
 * The target application repo being configured/initialized. Kept
 * separate from FrameworkContext: package asset paths and target output
 * paths are never combined in one root field.
 */
export interface TargetRepoContext {
  root: string;
}

export interface DiscoveredFact {
  fact: string;
  classification: "CONFIRMED" | "INFERRED" | "UNKNOWN";
  /** Repo-relative evidence path; required for CONFIRMED/INFERRED. */
  evidence?: string;
}

export interface DiscoveryResult {
  facts: DiscoveredFact[];
  packageJson?: Record<string, unknown>;
  hasTsconfig: boolean;
  hasCdkJson: boolean;
  hasAwsCdkDependency: boolean;
  sourceDirs: string[];
  testSignals: string[];
  infraSignals: string[];
  docsSignals: string[];
  ciSignals: string[];
  hasGit: boolean;
  entryPoints: string[];
}

/** Injected side-effect boundary so planners/materializers stay pure and testable. */
export interface Deps {
  /** Optional injected native catalog boundary; tests do not exercise real accounts. */
  discoverModels?: (descriptor: AdapterDescriptor, state: { installed?: boolean; available?: boolean }, cwd: string) => Promise<import("../models/discovery.js").ModelDiscoveryReport>;
  /** Ask the human for explicit approval; normal binary confirmations default to Yes. */
  confirm(message: string): Promise<boolean>;
  /** True when an interactive terminal is attached. */
  isInteractive(): boolean;
  /** ISO-8601 timestamp source. */
  now(): string;
  /** Run a command with explicit arguments safely; never interactive. */
  probeVersion(cmd: string, args?: readonly string[]): { ok: boolean; output: string };
  /** Output sinks. */
  out(line: string): void;
  err(line: string): void;
  replaceLine?(line: string): void;
  clearLine?(): void;
}

export class CliError extends Error {
  /**
   * Files-changed fact shown in the error presenter's State block. Defaults
   * to "No files were changed." — every CliError thrown before an apply.
   * Post-apply failure paths overwrite it with the honest partial state.
   */
  public state?: string = "No files were changed.";

  constructor(
    message: string,
    public readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = "CliError";
  }
}

export class ValidationFailure extends CliError {
  constructor(
    public readonly problems: string[],
    context: string,
  ) {
    super(`${context}:\n${problems.map((p) => `  - ${p}`).join("\n")}`, 1);
    this.name = "ValidationFailure";
  }
}
