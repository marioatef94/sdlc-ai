---
scope: framework
workflow: testing
kind: delivery
phase: 6
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workflow contract: testing (phase 6)

Neutral source contract for the future testing skill (Claude Code `/{{commands.skill_prefix}}-test`,
Codex `${{commands.skill_prefix}}-test`). Lifecycle authority: `{{paths.runtime}}/governance/lifecycle.md`;
evidence authority: `{{paths.runtime}}/governance/evidence-policy.md`.

## Purpose

Build the test matrix, classify every scenario, execute what is executable, and record
honest evidence with explicit gaps — every acceptance criterion evidenced or
gap-classified. Evidence breadth scales to the confirmed blast radius
(`governance/blast-radius.md`): high/critical risk requires broader cross-boundary
regression evidence, never merely the narrowest passing check.

## Invocation ownership

Manual mode is human-invoked and stops after this phase. Auto mode may enter only from
persisted task-local authorization under `governance/automatic-execution.md`.

## Preconditions

Lifecycle preflight passed · implementation phase complete on the current branch.
Works only on the current task.

## Inputs

Implemented branch · `requirements.md` (acceptance criteria) · `implementation.md` ·
QA-provided cases when present.

## Required context

Discover browser, design, cloud, or observability capabilities only when the test scope and
task signals justify their neutral operations. Resolve per active agent and freeze the result.

Role `test-engineer` · `evidence-policy.md` · `templates/testing.md` · applicable
profile testing standards · context discovery per `governance/context-discovery.md`
under the active context strategy (`project.yaml → context.mode`): mandatory set always;
testing knowledge candidates via the index chain, loaded only after selection.
Evidence the phase requires is never reduced by the cost-optimized strategy.

## Guardrail selection

Compute the Effective Guardrail Set at invocation per `guardrails/selection.md`
(kernel always; expect `testing-evidence-and-review`, plus
`integrations-and-security` when evidence runs touch cloud or browser integrations).
Record references in the task manifest `guardrails` block; runtime expansion is
machine-local per `guardrails/injection.md`.

## Allowed reads

Repo code and tests · task artifacts · test/command output · approved
integration evidence sources.

## Allowed writes

`{{paths.tasks}}/<task-id>/testing.md` (curated evidence) ·
`{{paths.local}}/tasks/<task-id>/raw/**` (raw output, never committed) · test code within
scope · manifest phase status.

## Prohibited actions

Report INSPECTED/PROPOSED as executed, or failed/skipped as passed (PG-004 — uses the
evidence-status vocabulary EXECUTED-PASS / EXECUTED-FAIL / INSPECTED / PROPOSED /
UNAVAILABLE, exactly) · weaken or delete tests to pass · modify application code except
returning defects to implementation · commit raw logs or secrets · start review ·
deploy · merge.

## Required role

`test-engineer` (`{{paths.runtime}}/roles/test-engineer.md`).

## Required workers

Mandatory: `evidence-runner` for bounded executable checks; await and validate its
result before consuming evidence. Conditional: `integration-agent` for one configured
cloud or browser integration per invocation, with integration ID, capability, purpose,
neutral operations, output artifact, and required wait behavior in each fresh envelope.
Conditional after an executed failure requiring diagnosis: `test-failure-triager`;
await it and keep diagnosis separate from remediation. Conditional for security-sensitive
guardrails or surfaces: `security-reviewer`; await it and never substitute parent
self-review for an unavailable isolated review.

## Required integrations

`browser-testing` on demand · `cloud` manual-only/approval-gated reads. Unavailable →
scenario recorded UNAVAILABLE with reason, never skipped silently.

## Artifact ownership

Owns `testing.md` (curated, committed) and the raw local evidence tree.

## Approval gate

None — testing feeds review. Human-only scenarios are handed to the human as an
explicit checklist, not approvals.

## Exit criteria

Complete matrix with one classification and one status per scenario · every acceptance
criterion evidenced or an honest gap · executed commands recorded with curated output ·
limitations stated · if `repository_knowledge_impact.required`, verify
`knowledge_reconciliation.updated_documents` matches the implemented behavior and that
`required`/`planned_documents` agree between the Plan decision and the Implementation
record — a missing required update or a mismatch is a gap, recorded honestly, not
silently passed.

## Phase-transition output

Structured result plus execution block recommending review in fresh/independent context.
Manual stops. Eligible auto persists and continues; a backward correction that changes
scope, risk, architecture, contracts, or approved assumptions pauses.

## Stop condition

Manual stops after the evidence record. Auto continues only after honest evidence,
pause-policy evaluation, atomic persistence, and independent-context setup.

## Failure behavior

Defect found → recorded EXECUTED-FAIL; recommend return to implementation (then
re-test). Environment limits → UNAVAILABLE with reason. The evidence record is never
"cleaned up" to look better than reality.
