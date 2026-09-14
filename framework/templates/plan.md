# Plan: <task-id>

<!-- Phase 4 artifact. Role: solution-architect. Mandatory sections marked (M). -->

## Current relevant architecture (M)

<!-- Brief, evidence-based description of the parts being changed (paths). -->

## Options considered (M)

| Option | Summary | Pros | Cons |
|---|---|---|---|

## Selected approach + justification (M)

## Impact analysis (M — every row filled or "n/a" with reason)

- Code:
- Infrastructure:
- Data (tables, transactions, idempotency):
- Integrations (capabilities/providers touched):
- Contracts (manifest `contracts[]` updated? impact class?):
- Security (IAM, auth, secrets, PII):
- Observability (how would a failure be seen?):
- Migration/backfill:
- **Rollback path** (mandatory for high-risk; name the kill-switch or revert strategy):

## Risk and blast radius (M)

<!-- Confirms or revises Analysis's recommended assessment (analysis.md). Written to
     manifest risk.classification / risk.blast_radius. Per
     {{paths.runtime}}/governance/blast-radius.md — an impact/exposure assessment, never a
     regression-probability estimate, and never a second risk taxonomy. -->

- Classification: low | medium | high | critical
- Reasons:
- Blast-radius dimensions:
- Material unknowns (must be resolved, not "none" by default — empty only if Analysis and
  Clarification found none):
- Required reviewers for this classification (`governance/reviewer-routing.md`):

## Repo knowledge impact (M)

<!-- Standalone / single-repo: fill the flat fields. Workspace, multi-repo task: use
     `repos[]` instead — one decision per affected registered repo; the flat fields
     become placeholders (required: false, affected_documents: [], reason: "see repos[]").
     Only name repos this task actually changes — never every registered repo. -->

```yaml
repository_knowledge_impact:
  required: true | false
  affected_documents: []
  reason: ""
  repos:                     # workspace mode only, omit for a single-repo task
    - repo_id: ""
      required: true | false
      affected_documents: []
      reason: ""
      status: pending
```

## Implementation sequence / workstreams (M)

<!-- High-level sequence only. Use stable PLAN-WORKSTREAM IDs and preserve complete
     requirement coverage. Detailed executable units belong only in tasks.md when the
     optional Tasks phase is used. The plan must still support direct implementation for
     a small straightforward change. -->

| ID | Workstream / sequence | Traces to | Affected components | Validation strategy |
|---|---|---|---|---|

## Durable automated-test decisions (M)

<!-- Per governance/automated-test-lifecycle.md. One row for every materially changed
     behavior. `none` requires a reason. `add | update | remove` requires an approved
     requirement, bug-regression requirement, contract change, blast-radius requirement,
     or evidence-backed defective-test correction. Current implementation behavior alone
     is never authorization to change an expectation. -->

| Behavior / scenario | Action (add/update/remove/none) | Test artifact | Requirement / Plan trace | Reason |
|---|---|---|---|---|

## Cross-repo coordination (if applicable)

<!-- From cross-repo impact analysis: change order, separate PRs, cross-service
     testing, coordinated rollback, ownership risks. -->

## Readiness validation (M — performed by an independent validator, NOT the plan author)

```
STATUS: …
SUMMARY: …
DETAILS: …
```

Checklist verified: requirement coverage · durable-test decision coverage and authorization · workstream justification · architectural
consistency · cross-repo impact recorded · no unapproved assumptions · rollback
for high-risk · validation strategy · direct-implementation sufficiency · knowledge impact recorded ·
no scope expansion.

## Plan gate (M)

<!-- Readiness validation always passes first. Manual: structured human approval.
     Eligible low-risk auto: auditable not-required only when no pause condition applies.
     Must agree with the manifest
     approvals.plan record ({{paths.runtime}}/governance/lifecycle.md
     "Human approval records") and automatic-execution.md before implementation. -->

- Reviewer/approver:
- Date:
- Decision: pending | approved | rejected | not-required | superseded
- Conditions (may be "none"):
- Source reference (conversation / PR / ticket — mandatory for a decided record):
- Reason (mandatory when the decision is not-required):

## Phase transition (M)

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md -->
