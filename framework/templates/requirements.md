# Requirements: <task-id>

<!-- Phase 1 artifact. Role: requirements-analyst. Mandatory sections marked (M). -->

## Source (M)

- Request origin (tracker key / pasted request / other):
- Traceability: complete | partial | missing
  <!-- If missing: state the visible WARNING and the risk (no approved business
       reference; weaker audit trail). Continue anyway — never block, never invent a key. -->
- Source references (distilled — never raw dumps):
- Source version / updated timestamp (when available):

## Request summary (M)

<!-- 2–5 sentences, requester-neutral: what is being asked and why. -->

## Requirements (normalized) (M)

| # | Requirement | Acceptance criterion (testable) | Source |
|---|---|---|---|
| R-001 | | | |

## No-regression requirements (M)

<!-- What must NOT change. Reference domains/contracts. -->

## Dependencies (M)

<!-- Known dependencies: other tasks, services, repos, data, decisions. -->

## Implementation ideas (explicitly NOT requirements)

<!-- Any "how" suggestions from the requester. Kept separate; carries no authority. -->

## Initial risk assessment (M)

- Classification: low | medium | high | critical — reason:
- Likely affected domains / services / repos:
- Money/balance path touched? yes | no | unknown

## Open questions (M — may be empty)

<!-- BLOCKING / IMPORTANT / OPTIONAL — carried into clarification. -->

## Requirements gate (M)

<!-- Manual: structured human approval. Eligible auto: auditable not-required with null
     approver fields and authorization reference. Must agree with the manifest
     approvals.requirements record ({{paths.runtime}}/governance/lifecycle.md
     "Human approval records") and automatic-execution.md before analysis. -->

- Reviewer/approver:
- Date:
- Decision: pending | approved | rejected | not-required | superseded
- Conditions (may be "none"):
- Source reference (conversation / PR / ticket — mandatory for a decided record):
- Reason (mandatory when the decision is not-required):

## Phase transition (M)

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md -->
