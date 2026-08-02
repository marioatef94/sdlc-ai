# Clarification & Scope Lock: <task-id>

<!-- Phase 3 artifact. Role: requirements-analyst. Compares requirements with analysis
     findings, resolves everything open, locks scope. Mandatory sections marked (M). -->

## Questions and resolutions (M)

<!-- Every question carries a severity. Scope cannot lock while BLOCKING questions or
     unapproved assumptions remain. Record who answered and when. -->

| # | Severity | Question | Resolution | Resolved by |
|---|---|---|---|---|
| Q1 | BLOCKING \| IMPORTANT \| OPTIONAL \| ASSUMPTION_REQUIRING_APPROVAL | | | |

## Contradictions resolved (M — may be empty)

<!-- Requirements vs actual behavior conflicts and their resolution. -->

## Confirmed expectations (M)

- Edge cases:
- Failure behavior:
- Idempotency expectations:
- Backward compatibility:
- Ownership (who owns affected contracts/areas):
- Testing expectations (what evidence the requester expects):

## Approved assumptions (M — may be empty)

<!-- Each assumption + who approved it. Unapproved assumptions block scope lock. -->

## Locked scope (M)

### In scope
### Out of scope (explicitly)

<!-- Scope is the contract. Anything beyond it later = silent scope expansion (PG-003). -->

## Scope gate (M)

<!-- Manual: structured human approval. Eligible auto: auditable not-required only when
     no pause condition applies. Must agree with the manifest
     approvals.scope record ({{paths.runtime}}/governance/lifecycle.md
     "Human approval records") and automatic-execution.md before planning. -->

- Reviewer/approver:
- Date:
- Decision: pending | approved | rejected | not-required | superseded
- Conditions (may be "none"):
- Source reference (conversation / PR / ticket — mandatory for a decided record):
- Reason (mandatory when the decision is not-required):

## Phase transition (M)

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md -->
