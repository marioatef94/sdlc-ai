# Implementation: <task-id>

<!-- Phase 6 artifact. Role: senior-engineer. Fresh session recommended after plan
     approval. Load: manifest + plan.md + tasks.md when present. Mandatory sections marked (M). -->

## Preconditions verified (M)

- Readiness validation: PASS (plan.md) — yes | no
- Human plan approval recorded — yes | no
<!-- If either is "no": stop. Do not implement. -->

## Effective task selection (M)

- Source: tasks.md | plan.md (Tasks skipped)
- Selection mode: complete-plan | all-pending | explicit
- Requested task IDs: []
- Effective task IDs: []
- Dependency resolution: []
- Execution batches: []
- Complete plan selected: true | false

<!-- Default: every pending task. An explicit selection must resolve dependencies and
     reject unknown IDs before implementation writes. If Tasks was skipped, execute the
     complete approved plan and explain the plan-level workstreams used. -->

## Task execution (M)

| # | Task | Status | Targeted checks run after | Result | Diff reviewed | Notes |
|---|---|---|---|---|---|---|

<!-- Status: done | deferred (why) | blocked (why) | pending.
     Targeted checks after EVERY task (build + relevant tests), results honest.
     "Diff reviewed": task-specific diff self-reviewed before moving on. -->

## Deviations from the approved plan (M — may be "none")

<!-- Any difference between plan and implementation, however small, with reason.
     MATERIAL deviation: STOP implementation, record here, return to planning (PG-016). -->

## Knowledge reconciliation (M when repo_knowledge_impact.required)

<!-- Which {{paths.project}}/knowledge docs were updated in this branch, and what changed. -->

## Out-of-scope observations (M — may be "none"; NOT fixed)

<!-- Candidates for follow-up tasks. Fixing them here = silent scope expansion (PG-003). -->

## Completion summary (M)

- Completed task IDs: []
- Deferred task IDs: []
- Blocked task IDs: []
- Pending task IDs: []
- Scope implemented: complete plan | partial plan
- Validation evidence references: []

## Phase transition (M)

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md. Next phase: testing. -->
