# Lifecycle Templates Snapshot

The canonical manifest records `lifecycle.execution_mode` and auditable
`lifecycle.auto_run` authorization, pause, resume, completion, or cancellation state.
Legacy manifests normalize deterministically to manual/not-requested before validation.
> Source snapshot generated from the uploaded framework archive. Each section preserves its original relative path.

---

## Source: `.konovo/templates/analysis.md`

```markdown
# Analysis: <task-id>

<!-- Phase 2 artifact. Role: repo-analyst. Findings only — no scope lock,
     no business answers, no solution design. Mandatory sections marked (M). -->

## Knowledge loaded (M)

<!-- Docs loaded from .konovo-project/knowledge/index.md + why.
     Also record structured identity and revisions in manifest context.selected_context. -->

## Knowledge validation result (M)

<!-- From repo-context validation work or own verification. Claims checked:
     ACCURATE | STALE | CONTRADICTED | UNVERIFIABLE, with evidence.
     Report staleness — do not silently fix or ignore. -->

## Existing behavior (M)

<!-- What the affected code does today, with evidence paths.
     Classify: CONFIRMED / INFERRED / UNKNOWN. -->

## Affected surface (M)

| Area | Items | Evidence (paths) |
|---|---|---|
| Modules (src) | | |
| Infrastructure (lib) | | |
| Contracts (tables/events/queues/APIs) | | |
| Tests | | |
| Integrations | | |
| Other repos | | |

<!-- Update manifest contracts[] / repos.affected[] accordingly. -->

## Reuse opportunities (M — may be "none found")

<!-- Existing constructs/services/utilities/tests the change should build on. -->

## External repos (if any)

<!-- Findings from external-repo analysis workers / the source-control
     integration, summarized. -->

## Unresolved questions (M)

<!-- Everything clarification must settle. Do NOT answer business questions here. -->

## Phase transition (M)

<!-- phase_result block per .konovo/governance/lifecycle.md -->
```

---

## Source: `.konovo/templates/clarification.md`

```markdown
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

<!-- Scope is the contract. Anything beyond it later = silent scope expansion (KG-003). -->

## Human scope confirmation (M)

<!-- Who confirmed, when. Required before planning. -->

## Phase transition (M)

<!-- phase_result block per .konovo/governance/lifecycle.md -->
```

---

## Source: `.konovo/templates/implementation.md`

```markdown
# Implementation: <task-id>

<!-- Phase 6 artifact. Role: senior-engineer. Load manifest + plan.md + tasks.md when present. -->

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

## Task execution (M)

| # | Task | Status | Targeted checks run after | Result | Diff reviewed | Notes |
|---|---|---|---|---|---|---|

<!-- Status: done | deferred (why) | blocked (why) | pending.
     Targeted checks after EVERY task (build + relevant tests), results honest.
     "Diff reviewed": task-specific diff self-reviewed before moving on. -->

## Deviations from the approved plan (M — may be "none")

<!-- Any difference between plan and implementation, however small, with reason.
     MATERIAL deviation: STOP implementation, record here, return to planning (KG-016). -->

## Knowledge reconciliation (M)

<!-- Review the actual implementation diff against the Plan's repository_knowledge_impact
     decision; update only affected project-knowledge documents for a stable project fact
     change. Incremental and scoped to this change — never a full repository scan. -->

```yaml
knowledge_reconciliation:
  required: true | false
  planned_documents: []
  updated_documents: []
  unchanged_documents: []
  deviations: []
  validation: passed | failed | not-required
```

## Out-of-scope observations (M — may be "none"; NOT fixed)

<!-- Candidates for follow-up tasks. Fixing them here = silent scope expansion (KG-003). -->

## Completion summary (M)

- Completed / deferred / blocked / pending task IDs: []
- Scope implemented: complete plan | partial plan
- Validation evidence references: []

## Phase transition (M)

<!-- phase_result block per .konovo/governance/lifecycle.md. Next phase: testing. -->
```

---

## Source: `.konovo/templates/tasks.md`

```markdown
# Tasks: <task-id>

<!-- Optional, recommended phase. Keep exactly one fenced YAML document. -->

The YAML document contains `schema_version: 1` and a `tasks` array. Every task records a
stable `T-###` ID, title, goal, requirement and `PLAN-WORKSTREAM` traces, dependencies,
explicit in/out scope, deliverables, task acceptance criteria with validation, expected
areas, validation expectations, risk, capability profile, and status. Detailed task
definitions live here only; decomposition adds no approval gate and cannot expand scope.
```

---

## Source: `.konovo/templates/plan.md`

```markdown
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
repository_knowledge_impact:
  required: true | false
  affected_documents: []
  reason: ""
```

## Implementation sequence / workstreams (M)

<!-- High-level sequence with stable PLAN-WORKSTREAM IDs. Detailed executable units
     belong only in optional tasks.md. The plan remains sufficient when Tasks is skipped. -->

| ID | Workstream / sequence | Traces to | Affected components | Validation strategy |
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

Checklist verified: requirement coverage · workstream justification · architectural
consistency · cross-repo impact recorded · no unapproved assumptions · rollback
for high-risk · validation strategy · direct-implementation sufficiency · knowledge impact recorded ·
no scope expansion.

## Human plan approval (M)

<!-- Who / when / any conditions. Required before implementation. -->

## Phase transition (M)

<!-- phase_result block per .konovo/governance/lifecycle.md -->
```

---

## Source: `.konovo/templates/requirements.md`

```markdown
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
| R1 | | | |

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

## Phase transition (M)

<!-- phase_result block per .konovo/governance/lifecycle.md -->
```

---

## Source: `.konovo/templates/review.md`

```markdown
# Review: <task-id>

<!-- Phase 7 artifact. Role: independent-reviewer — fresh/independent context; not the
     planner, not the implementer. Read-only on code; may rerun safe checks.
     Mandatory sections marked (M). -->

## Review inputs (M)

- Artifacts read: requirements, analysis, clarification, plan, tasks (when present), implementation, testing
- Diff reviewed (ref):
- Reviewer identity/context: fresh-session | independent-subagent

## Scope of review (M)

Requirements compliance · architecture · regression risk · security · financial/balance
logic · error handling · idempotency · retries · observability · tests/evidence honesty ·
cross-repo contracts · knowledge reconciliation · silent scope expansion.

## Findings (M — may be empty)

| # | Severity | Finding | Location | Resolution (fixed / accepted-by-human / open) |
|---|---|---|---|---|

## Verdict (M)

```
STATUS: PASS | WARN | BLOCKED
SUMMARY: …
DETAILS: …
```

<!-- If human review later requests behavior-affecting changes:
     implementation → relevant testing reruns → AI review reruns → human review repeats. -->

## Human review (M)

- Reviewer:
- Date:
- Decision: approved | changes-requested | rejected
- Conditions/notes:

<!-- Human approval is final authority (KG-005). AI approval never substitutes. -->

## Phase transition (M)

<!-- phase_result block per .konovo/governance/lifecycle.md.
     Next: human review & merge (outside AI control); knowledge-impact verification. -->
```

---

## Source: `.konovo/templates/task-manifest.yaml`

```yaml
# Konovo task manifest

# Copy to: .konovo-project/tasks/<task-id>/manifest.yaml

#

# Task ID rules:

# - When an external work item exists, use its identifier.

# - When no external work item exists, use local-<short-slug>.

# - Never fabricate an external work-item identifier.

#

# Mandatory fields: all fields below unless explicitly marked optional.

task:
id: ""
title: ""

source:
type: issue-tracker | local-request | other
provider: null
external_id: null
version_marker: null
traceability_status: complete | partial | missing
traceability_warning_raised: false

repos:
primary: ""
affected: []

# - name: ""

# role: current-owner | consumer | provider | schema-owner | integration | other

# access: read-only-analysis | read-write

# change_expected: true | false | unknown

contracts: []

# - type: http | database | event | queue | file | other

# owner: ""

# consumer: ""

# provider: ""

# impact: none | compatible | breaking | unknown

risk:
classification: low | medium | high | critical
reasons: []

lifecycle:
current_phase: requirements

# requirements | analysis | clarification | plan |

# implementation | testing | review | human-review | done

phases:
requirements: pending
analysis: pending
clarification: pending
plan: pending
readiness_validation: pending
implementation: pending
testing: pending
ai_review: pending
human_review: pending

# Phase status:

# pending | passed | failed | conditionally-passed | waived-by-human

model:
current_capability: ""
recommended_next_capability: ""
provider: ""
recommended_model: ""

context:
strategy: continue | compact | fresh-session
selected_context: []

capabilities:
required: []
used: []

repository_knowledge_impact:
required: false
affected_documents: []
reason: ""

approvals:
requirements: pending
scope: pending
plan: pending
ai_review: pending
human_review: pending

# Approval status:

# pending | approved | rejected | not-required
```

---

## Source: `.konovo/templates/testing.md`

```markdown
# Testing & Evidence: <task-id>

<!-- Phase 6 artifact. Role: test-engineer. Evidence rules:
     .konovo/governance/evidence-policy.md. Raw output →
     .konovo-local/tasks/<task-id>/raw/. Mandatory sections marked (M). -->

## Test matrix (M)

| # | Scenario | Traces to (Rn) | Classification | Status | Evidence |
|---|---|---|---|---|---|

<!-- Classification: AUTOMATABLE_NOW | AUTOMATABLE_WITH_SETUP | PARTIALLY_AUTOMATABLE |
     HUMAN_ONLY | NOT_APPLICABLE
     Status: EXECUTED-PASS | EXECUTED-FAIL | INSPECTED | PROPOSED | UNAVAILABLE
     Never report INSPECTED/PROPOSED work as executed (KG-004). -->

## Executed commands (M — may be empty only if nothing was executable)

| Command | Result | Key output (curated) | Raw log |
|---|---|---|---|

## QA-provided test cases (if any)

<!-- Normalized: scenario / preconditions / steps / expected → classified in the matrix. -->

## Cloud / browser / design evidence (if capabilities enabled and approved)

<!-- Curated evidence from configured integration evidence workers. -->

## Coverage of acceptance criteria (M)

<!-- Every requirement: evidenced, or an honest gap with classification. -->

## Human-only validation required (M — may be "none")

<!-- Explicit checklist for the human reviewer, with instructions. -->

## Limitations (M — may be "none")

<!-- What could not be validated and why (no credentials, env-only behavior, etc.). -->

## Phase transition (M)

<!-- phase_result block per .konovo/governance/lifecycle.md. Next phase: review. -->
```
