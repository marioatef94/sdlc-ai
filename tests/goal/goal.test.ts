import { describe, expect, it } from "../test-api.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import {
  assessGoalSuitability,
  assessGoalWorktreeOverlap,
  assertGoalStatusTransition,
  buildRequirementsSeed,
  evaluateGoalBudget,
  isGoalResumeEligible,
  nextGoalId,
  parseGoalArtifact,
  parseGoalInvocation,
  validateGoalCompletion,
  validateGoalSemantics,
  type GoalContract,
  type GoalPolicy,
  type GoalResult,
} from "../../src/goal/execution.js";

const policy: GoalPolicy = {
  max_fix_cycles: 3,
  max_parallel_workers: 3,
  max_duration_minutes: 45,
  require_independent_review: true,
};

const goal: GoalContract = {
  schema_version: 1,
  id: "GOAL-2026-001",
  title: "Repair parser regression",
  original_request: "Fix the parser regression for empty options.",
  completion_criteria: [{ id: "GC-001", criterion: "The parser rejects an empty --risk value", validation: "Run focused parser tests" }],
  status: "in_progress",
  suitability: "eligible",
  risk: "low",
  dry_run: false,
};

function completedResult(): GoalResult {
  return {
    goal_id: goal.id,
    final_status: "completed",
    completion_criteria_results: [{ id: "GC-001", result: "passed", evidence: "focused test passed" }],
    validation_grade: "verified",
    limitation_acceptance: null,
    independent_review: {
      required: true,
      status: "passed",
      reviewer_context: "review-worker-1",
      implementation_context: "implementation-worker-1",
      blocking_findings: [],
    },
    unsatisfied_guardrails: [],
    unfinished_scope: [],
    scope_expanded: false,
    external_actions_performed: [],
  };
}

describe("Goal invocation and suitability", () => {
  it("parses inline, file, dry-run, risk, and resume forms without mixing sources", () => {
    expect(parseGoalInvocation(["fix", "the", "parser", "--dry-run", "--risk", "medium"])).toMatchObject({ mode: "new", request: "fix the parser", dryRun: true, requestedRisk: "medium" });
    expect(parseGoalInvocation(["--from-file", "goal.txt"])).toMatchObject({ mode: "new", fromFile: "goal.txt" });
    expect(parseGoalInvocation(["--resume", "GOAL-2026-001"])).toEqual({ mode: "resume", resumeId: "GOAL-2026-001", dryRun: false });
    expect(() => parseGoalInvocation(["request", "--from-file", "goal.txt"])).toThrow(/exactly one Goal source/);
    expect(() => parseGoalInvocation(["--resume", "GOAL-2026-001", "--dry-run"])).toThrow(/persisted contract/);
  });

  it("distinguishes eligible, clarification, lifecycle, and prohibited outcomes", () => {
    expect(assessGoalSuitability({ request: "Fix the local parser regression", measurableCriteriaAvailable: true }).suitability).toBe("eligible");
    expect(assessGoalSuitability({ request: "make it good", measurableCriteriaAvailable: false }).suitability).toBe("clarification_required");
    expect(assessGoalSuitability({ request: "Redesign authentication", authRedesign: true }).suitability).toBe("lifecycle_recommended");
    expect(assessGoalSuitability({ request: "Deploy this release to production", deployment: true }).suitability).toBe("prohibited");
  });

  it("never lets a supplied risk lower observed risk", () => {
    const assessment = assessGoalSuitability({ request: "Change the API contract", breakingContract: true, derivedRisk: "high" }, "low");
    expect(assessment.risk).toBe("high");
    expect(assessment.reasons[0]).toMatch(/increased risk/);
  });
});

describe("Goal artifacts and orchestration invariants", () => {
  it("validates complete Goal and result documents against their shipped schemas", () => {
    const validator = new SchemaValidator(loadFramework());
    const goalDocument = {
      ...goal,
      scope: { includes: ["src/parser"], excludes: ["deployment"] }, constraints: ["Preserve public behavior"], profile: "bug-fix",
      selected_knowledge: [], selected_guardrails: { catalog_version: 1, catalog_hash: "sha256:test", rules: ["PG-001"], unsatisfied: [] },
      capability_profile: "native-workers", validation_expectations: ["Focused parser test passes"], independent_review: { required: true, reviewer_context: null },
      human_clarifications: [], budget: { max_fix_cycles: 3, max_parallel_workers: 3, max_duration_minutes: 45, fix_cycles_used: 0 },
      external_actions_excluded: ["deploy"], history: [],
    };
    const resultDocument = {
      schema_version: 1, ...completedResult(), changes_made: ["Repaired parser"], files_changed: ["src/parser/options.ts"],
      validation_executed: [{ command: "npm test", result: "passed", evidence: "exit 0" }], remaining_limitations: [],
      deferred_or_excluded_observations: [], stop_reason: "Criteria satisfied", human_review: "recommended", budget_stop_reason: null,
      independent_review: { ...completedResult().independent_review, findings: [], corrections: [] },
    };
    expect(() => validator.assertValid("goal.schema.json", goalDocument, "Goal fixture")).not.toThrow();
    expect(() => validator.assertValid("goal-result.schema.json", resultDocument, "Goal result fixture")).not.toThrow();
  });

  it("allocates unique repository Goal IDs", () => {
    expect(nextGoalId(["GOAL-2026-001", "GOAL-2026-003"], 2026)).toBe("GOAL-2026-002");
  });

  it("parses one YAML block and rejects placeholders or vague criteria", () => {
    const parsed = parseGoalArtifact(`\n\`\`\`yaml\n${JSON.stringify(goal)}\n\`\`\`\n`);
    expect(parsed.id).toBe(goal.id);
    expect(() => validateGoalSemantics(goal)).not.toThrow();
    expect(() => validateGoalSemantics({ ...goal, completion_criteria: [{ id: "GC-001", criterion: "works correctly", validation: "look" }] })).toThrow(/measurability/);
    expect(() => parseGoalArtifact("no YAML")).toThrow(/exactly one/);
  });

  it("enforces the resumable state machine and terminal states", () => {
    expect(() => assertGoalStatusTransition("preparing", "in_progress")).not.toThrow();
    expect(() => assertGoalStatusTransition("completed", "in_progress")).toThrow(/not permitted/);
    expect(isGoalResumeEligible("blocked")).toBe(true);
    expect(isGoalResumeEligible("dry_run_completed")).toBe(false);
  });

  it("stops at budgets and repeated blockers", () => {
    expect(evaluateGoalBudget(policy, { fixCycles: 3, elapsedMinutes: 2, repeatedBlockerCount: 0 })).toMatch(/fix-cycle/);
    expect(evaluateGoalBudget(policy, { fixCycles: 0, elapsedMinutes: 45, repeatedBlockerCount: 0 })).toMatch(/duration/);
    expect(evaluateGoalBudget(policy, { fixCycles: 0, elapsedMinutes: 1, repeatedBlockerCount: 3 })).toMatch(/blocker/);
  });

  it("detects path overlap while preserving unrelated worktree changes", () => {
    expect(assessGoalWorktreeOverlap(["src/parser"], ["README.md"]).safe).toBe(true);
    expect(assessGoalWorktreeOverlap(["src/parser"], ["src/parser/options.ts"])).toEqual({ safe: false, overlaps: ["src/parser/options.ts"] });
  });

  it("requires verified criteria, bounded scope, guardrails, and genuinely independent review", () => {
    expect(() => validateGoalCompletion(goal, completedResult(), policy)).not.toThrow();
    const selfReviewed = completedResult();
    selfReviewed.independent_review.reviewer_context = selfReviewed.independent_review.implementation_context;
    expect(() => validateGoalCompletion(goal, selfReviewed, policy)).toThrow(/distinct/);
    const expanded = completedResult();
    expanded.scope_expanded = true;
    expect(() => validateGoalCompletion(goal, expanded, policy)).toThrow(/scope/);
  });

  it("builds a draft requirements seed without starting lifecycle state", () => {
    expect(buildRequirementsSeed(goal)).toMatchObject({ source_goal_id: goal.id, status: "draft", requirements_approval: "pending", lifecycle_started: false });
  });
});
