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

## Durable automated-test changes (M)

<!-- Implementation owns these repository artifacts. Reconcile every Plan decision.
     Never weaken an expectation merely because the implementation behaves differently.
     An update requires approved expected behavior or a demonstrably defective test;
     removal requires removed/superseded behavior, stronger equivalent coverage, or an
     approved architecture/contract change. -->

| Test artifact | Scenario | Planned action | Requirement / Plan trace | Actual change |
|---|---|---|---|---|

## Knowledge reconciliation (M)

<!-- Review the actual implementation diff against the Plan's repository_knowledge_impact
     decision. Update only affected project-knowledge documents for a stable project fact
     change (architecture/responsibilities, contracts, data models, integration behavior,
     business rules, operational behavior, repo structure/ownership future tasks depend
     on). Never promote temporary implementation notes, task-specific detail, raw
     evidence, or speculative conclusions. Incremental and scoped to this change — never
     a full repository scan. If the diff changes a stable fact the Plan did not identify,
     record it under deviations, apply the smallest safe correction, and follow the
     existing return-to-Plan rule (PG-016) if it is a material plan deviation. -->

<!-- Workspace, multi-repo task: use `repos[]` — one entry per repo named required in
     the Plan's repository_knowledge_impact.repos. Reconcile only those repos; do not
     rescan unaffected registered repos. A repo whose binding is unavailable records
     validation: unavailable, which still blocks a successful review verdict. -->

```yaml
knowledge_reconciliation:
  required: true | false
  planned_documents: []
  updated_documents: []
  unchanged_documents: []
  deviations: []
  validation: passed | failed | not-required
  repos:                     # workspace mode only, omit for a single-repo task
    - repo_id: ""
      required: true | false
      planned_documents: []
      updated_documents: []
      unchanged_documents: []
      deviations: []
      validation: passed | failed | not-required | unavailable
```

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
