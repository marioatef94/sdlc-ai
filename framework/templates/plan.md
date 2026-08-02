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

## Repo knowledge impact (M)

```yaml
repo_knowledge_impact:
  required: true | false
  affected_documents: []
  reason: ""
```

## Task breakdown (M)

<!-- Small, ordered, independently reviewable. Every task traces to a requirement (Rn)
     or a recorded technical justification, and states its validation. -->

| # | Task | Traces to | Validation (how we prove it) | Capability profile |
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

Checklist verified: requirement coverage · task justification · architectural
consistency · cross-repo impact recorded · no unapproved assumptions · rollback
for high-risk · test/evidence expectations per task · knowledge impact recorded ·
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
