import { parse as parseYaml } from "yaml";
import { CliError, ValidationFailure } from "../types/index.js";

export type GoalRisk = "low" | "medium" | "high" | "critical";
export type GoalSuitability = "eligible" | "clarification_required" | "lifecycle_recommended" | "prohibited";
export type GoalStatus = "preparing" | "in_progress" | "waiting_for_human" | "blocked" | "completed" | "cancelled" | "escalated_to_lifecycle" | "dry_run_completed";
export type ValidationGrade = "verified" | "partial" | "unverified" | "blocked";
export type GoalProfile = "bug-fix" | "refactoring" | "documentation" | "test-repair" | "ui-correction" | "dependency-maintenance" | "focused-change";

export interface GoalInvocation {
  mode: "new" | "resume";
  request?: string;
  fromFile?: string;
  resumeId?: string;
  dryRun: boolean;
  requestedRisk?: GoalRisk;
}

export interface GoalPreflightEvidence {
  request: string;
  unresolvedScope?: boolean;
  measurableCriteriaAvailable?: boolean;
  requiresBusinessDecision?: boolean;
  materialArchitectureChange?: boolean;
  breakingContract?: boolean;
  riskyDatabaseMigration?: boolean;
  authRedesign?: boolean;
  productionInfrastructure?: boolean;
  broadCrossRepo?: boolean;
  externalWrite?: boolean;
  destructiveOperation?: boolean;
  credentialsChange?: boolean;
  deployment?: boolean;
  derivedRisk?: GoalRisk;
}

export interface GoalAssessment {
  suitability: GoalSuitability;
  risk: GoalRisk;
  profile: GoalProfile;
  reasons: string[];
}

export interface GoalPolicy {
  max_fix_cycles: number;
  max_parallel_workers: number;
  max_duration_minutes: number;
  require_independent_review: boolean;
}

export interface GoalContract {
  schema_version: 1;
  id: string;
  title: string;
  original_request: string;
  completion_criteria: Array<{ id: string; criterion: string; validation: string }>;
  status: GoalStatus;
  suitability: GoalSuitability;
  risk: GoalRisk;
  dry_run: boolean;
  [key: string]: unknown;
}

export interface GoalResult {
  goal_id: string;
  final_status: GoalStatus;
  completion_criteria_results: Array<{ id: string; result: "passed" | "failed" | "accepted_limitation"; evidence: string }>;
  validation_grade: ValidationGrade;
  limitation_acceptance?: { accepted_by: string; accepted_at: string; reason: string } | null;
  independent_review: {
    required: boolean;
    status: "passed" | "blocked" | "unavailable";
    reviewer_context: string | null;
    implementation_context: string;
    blocking_findings: string[];
  };
  unsatisfied_guardrails: string[];
  unfinished_scope: string[];
  scope_expanded: boolean;
  external_actions_performed: string[];
  [key: string]: unknown;
}

const RISKS: GoalRisk[] = ["low", "medium", "high", "critical"];
const GOAL_ID = /^GOAL-(\d{4})-(\d{3})$/;

export function parseGoalInvocation(args: readonly string[]): GoalInvocation {
  let fromFile: string | undefined;
  let resumeId: string | undefined;
  let requestedRisk: GoalRisk | undefined;
  let dryRun = false;
  const request: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const value = args[i]!;
    if (value === "--from-file") {
      if (fromFile) throw usage("--from-file may be supplied only once.");
      fromFile = requiredValue(args, ++i, "--from-file");
    } else if (value === "--resume") {
      if (resumeId) throw usage("--resume may be supplied only once.");
      resumeId = requiredValue(args, ++i, "--resume");
      if (!GOAL_ID.test(resumeId)) throw usage(`Invalid Goal ID: ${resumeId}.`);
    } else if (value === "--risk") {
      if (requestedRisk) throw usage("--risk may be supplied only once.");
      const risk = requiredValue(args, ++i, "--risk") as GoalRisk;
      if (!RISKS.includes(risk)) throw usage(`Unknown risk level: ${risk}.`);
      requestedRisk = risk;
    } else if (value === "--dry-run") {
      if (dryRun) throw usage("--dry-run may be supplied only once.");
      dryRun = true;
    } else if (value.startsWith("--")) {
      throw usage(`Unknown Goal option: ${value}.`);
    } else request.push(value);
  }
  if (resumeId && (request.length || fromFile || dryRun || requestedRisk)) {
    throw usage("--resume accepts only a Goal ID; request, file, dry-run, and risk options come from the persisted contract.");
  }
  if (!resumeId && Number(request.length > 0) + Number(Boolean(fromFile)) !== 1) {
    throw usage("Provide exactly one Goal source: an inline request or --from-file <path>.");
  }
  return resumeId
    ? { mode: "resume", resumeId, dryRun: false }
    : { mode: "new", ...(request.length ? { request: request.join(" ") } : { fromFile }), dryRun, requestedRisk };
}

function requiredValue(args: readonly string[], index: number, option: string): string {
  const value = args[index];
  if (!value || value.startsWith("--")) throw usage(`${option} requires a value.`);
  return value;
}

function usage(message: string): CliError {
  return new CliError(`${message}\nUsage: <native-goal> [<request> | --from-file <path> | --resume GOAL-YYYY-NNN] [--dry-run] [--risk low|medium|high|critical]`);
}

export function assessGoalSuitability(evidence: GoalPreflightEvidence, requestedRisk: GoalRisk = "low"): GoalAssessment {
  const text = evidence.request.trim().toLowerCase();
  const reasons: string[] = [];
  const prohibited = evidence.externalWrite || evidence.destructiveOperation || evidence.credentialsChange || evidence.deployment ||
    /\b(deploy|merge|push|publish|release)\b.*\b(production|prod|remote)?\b|\b(delete|drop|truncate)\b.*\b(database|table|repository)\b/.test(text);
  const lifecycle = evidence.requiresBusinessDecision || evidence.materialArchitectureChange || evidence.breakingContract ||
    evidence.riskyDatabaseMigration || evidence.authRedesign || evidence.productionInfrastructure || evidence.broadCrossRepo;
  const risk = maxRisk(requestedRisk, evidence.derivedRisk ?? (prohibited ? "critical" : lifecycle ? "high" : "low"));
  if (risk !== requestedRisk) reasons.push(`Observed evidence increased risk from ${requestedRisk} to ${risk}.`);
  if (prohibited) reasons.push("The request includes an external, destructive, deployment, or credential-changing action that Goal cannot perform.");
  else if (lifecycle || risk === "high" || risk === "critical") reasons.push("The change is broad, architectural, contract-affecting, or otherwise needs lifecycle approval gates.");
  else if (!text || text.length < 12 || evidence.unresolvedScope || evidence.measurableCriteriaAvailable === false) reasons.push("The request lacks bounded scope or measurable completion criteria.");
  else reasons.push("The request is focused, locally verifiable, and bounded by Goal policy.");
  return {
    suitability: prohibited ? "prohibited" : lifecycle || risk === "high" || risk === "critical" ? "lifecycle_recommended" : reasons[0]!.startsWith("The request lacks") ? "clarification_required" : "eligible",
    risk,
    profile: classifyGoalProfile(text),
    reasons,
  };
}

function maxRisk(a: GoalRisk, b: GoalRisk): GoalRisk { return RISKS[Math.max(RISKS.indexOf(a), RISKS.indexOf(b))]!; }

export function classifyGoalProfile(text: string): GoalProfile {
  if (/\b(bug|fix|defect|regression)\b/.test(text)) return "bug-fix";
  if (/\b(refactor|cleanup|simplif)/.test(text)) return "refactoring";
  if (/\b(doc|readme|guide|documentation)\b/.test(text)) return "documentation";
  if (/\b(test|spec|flaky|coverage)\b/.test(text)) return "test-repair";
  if (/\b(ui|css|layout|visual|button|screen)\b/.test(text)) return "ui-correction";
  if (/\b(dependenc|package|upgrade|version)\b/.test(text)) return "dependency-maintenance";
  return "focused-change";
}

export function nextGoalId(existingIds: readonly string[], year = new Date().getUTCFullYear()): string {
  const prefix = `GOAL-${year}-`;
  const used = new Set(existingIds);
  for (let n = 1; n <= 999; n += 1) {
    const id = `${prefix}${String(n).padStart(3, "0")}`;
    if (!used.has(id)) return id;
  }
  throw new CliError(`No Goal IDs remain for ${year}.`);
}

export function parseGoalArtifact(markdown: string): GoalContract {
  const blocks = [...markdown.matchAll(/```ya?ml\s*\r?\n([\s\S]*?)\r?\n```/gi)];
  if (blocks.length !== 1) throw new ValidationFailure([`goal.md must contain exactly one fenced YAML document; found ${blocks.length}`], "Goal artifact syntax validation failed");
  try { return parseYaml(blocks[0]![1]!) as GoalContract; }
  catch (error) { throw new ValidationFailure([String(error)], "Goal artifact YAML parsing failed"); }
}

export function validateGoalSemantics(goal: GoalContract, existingIds: readonly string[] = []): void {
  const problems: string[] = [];
  if (!GOAL_ID.test(goal.id)) problems.push(`goal-id-shape: invalid Goal ID "${goal.id}"`);
  if (existingIds.includes(goal.id)) problems.push(`goal-id-uniqueness: Goal ID "${goal.id}" already exists`);
  if (!goal.original_request?.trim()) problems.push("goal-original-request: original request is required");
  if (/\b(TBD|TODO)\b|<[^>]+>/.test(JSON.stringify(goal))) problems.push("goal-placeholders: unresolved placeholders are prohibited");
  const ids = new Set<string>();
  for (const criterion of goal.completion_criteria ?? []) {
    if (ids.has(criterion.id)) problems.push(`goal-criterion-uniqueness: duplicate criterion "${criterion.id}"`);
    ids.add(criterion.id);
    if (!isMeasurableCriterion(criterion.criterion) || !criterion.validation?.trim()) problems.push(`goal-criterion-measurability: ${criterion.id} is not explicit and verifiable`);
  }
  if (!ids.size) problems.push("goal-criteria: at least one completion criterion is required");
  if (problems.length) throw new ValidationFailure(problems, "Goal semantic validation failed");
}

export function isMeasurableCriterion(value: string): boolean {
  const text = value.trim().toLowerCase();
  if (text.length < 12 || /^(done|works correctly|looks good|complete|fixed)[.!]?$/.test(text)) return false;
  return /\b(pass(?:es)?|fail(?:s)?|return(?:s)?|render(?:s)?|create(?:s)?|update(?:s)?|reject(?:s)?|accept(?:s)?|preserve(?:s)?|remain(?:s)?|equal(?:s)?|contain(?:s)?|display(?:s)?|no longer|without|when|given)\b/.test(text);
}

const TRANSITIONS: Record<GoalStatus, readonly GoalStatus[]> = {
  preparing: ["in_progress", "waiting_for_human", "blocked", "cancelled", "escalated_to_lifecycle", "dry_run_completed"],
  in_progress: ["waiting_for_human", "blocked", "completed", "cancelled", "escalated_to_lifecycle"],
  waiting_for_human: ["preparing", "in_progress", "cancelled", "escalated_to_lifecycle"],
  blocked: ["preparing", "in_progress", "cancelled", "escalated_to_lifecycle"],
  completed: [], cancelled: [], escalated_to_lifecycle: [], dry_run_completed: [],
};

export function assertGoalStatusTransition(from: GoalStatus, to: GoalStatus): void {
  if (!TRANSITIONS[from].includes(to)) throw new ValidationFailure([`goal-status-transition: ${from} -> ${to} is not permitted`], "Goal status transition failed");
}

export function isGoalResumeEligible(status: GoalStatus): boolean { return ["preparing", "in_progress", "waiting_for_human", "blocked"].includes(status); }

export function evaluateGoalBudget(policy: GoalPolicy, state: { fixCycles: number; elapsedMinutes: number; repeatedBlockerCount: number }): string | null {
  if (state.fixCycles >= policy.max_fix_cycles) return "fix-cycle budget exhausted";
  if (state.elapsedMinutes >= policy.max_duration_minutes) return "duration budget exhausted";
  if (state.repeatedBlockerCount >= 3) return "same blocker repeated three times";
  return null;
}

export function assessGoalWorktreeOverlap(intendedPaths: readonly string[], modifiedPaths: readonly string[]): { safe: boolean; overlaps: string[] } {
  const normalize = (path: string): string => path.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/$/, "").toLowerCase();
  const intended = intendedPaths.map(normalize);
  const overlaps = modifiedPaths.map(normalize).filter((changed) => intended.some((target) => changed === target || changed.startsWith(`${target}/`) || target.startsWith(`${changed}/`)));
  return { safe: overlaps.length === 0, overlaps };
}

export function validateGoalCompletion(goal: GoalContract, result: GoalResult, policy: GoalPolicy): void {
  const problems: string[] = [];
  if (result.goal_id !== goal.id) problems.push("goal-result-identity: result does not belong to this Goal");
  if (result.final_status !== "completed") return;
  const byId = new Map(result.completion_criteria_results.map((item) => [item.id, item]));
  for (const criterion of goal.completion_criteria) {
    const actual = byId.get(criterion.id);
    if (!actual || actual.result === "failed") problems.push(`goal-completion-criterion: ${criterion.id} is not satisfied`);
    if (actual?.result === "accepted_limitation" && !result.limitation_acceptance) problems.push(`goal-limitation-acceptance: ${criterion.id} lacks explicit human acceptance`);
  }
  if (!(["verified", "partial"] as ValidationGrade[]).includes(result.validation_grade)) problems.push("goal-validation-grade: completed Goal must be verified or explicitly accepted as partial");
  if (result.validation_grade === "partial" && !result.limitation_acceptance) problems.push("goal-partial-acceptance: partial completion requires explicit human acceptance");
  if (policy.require_independent_review) {
    if (result.independent_review.status !== "passed") problems.push("goal-independent-review: required review did not pass");
    if (!result.independent_review.reviewer_context || result.independent_review.reviewer_context === result.independent_review.implementation_context) problems.push("goal-independent-review: reviewer context must be distinct from implementation context");
  }
  if (result.independent_review.blocking_findings.length) problems.push("goal-independent-review: blocking findings remain");
  if (result.unsatisfied_guardrails.length) problems.push("goal-guardrails: unsatisfied guardrails remain");
  if (result.unfinished_scope.length || result.scope_expanded) problems.push("goal-scope: unfinished or expanded scope prevents completion");
  if (result.external_actions_performed.length) problems.push("goal-external-actions: Goal performed an excluded external action");
  if (problems.length) throw new ValidationFailure(problems, "Goal completion validation failed");
}

export function buildRequirementsSeed(goal: GoalContract): Record<string, unknown> {
  return {
    source_goal_id: goal.id,
    status: "draft",
    requirements_approval: "pending",
    lifecycle_started: false,
    original_request: goal.original_request,
    completion_criteria: goal.completion_criteria,
    evidence: [`{{paths.project}}/goals/${goal.id}/goal.md`, `{{paths.project}}/goals/${goal.id}/result.md`],
  };
}
