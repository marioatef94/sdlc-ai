---
scope: framework
workflow: plan
kind: delivery
phase: 4
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workflow contract: plan (phase 4)

Neutral source contract for the future planning skill (Claude Code `/{{commands.skill_prefix}}-plan`,
Codex `${{commands.skill_prefix}}-plan`). Lifecycle authority: `{{paths.runtime}}/governance/lifecycle.md`.

## Purpose

Produce options, a selected technical approach, architecture and contract decisions,
affected components, risks and recovery, knowledge impact, high-level traced workstreams,
and a validation strategy; obtain independent readiness validation and plan approval.
The plan remains sufficient for a small change to proceed directly to Implementation.
For every materially changed behavior, decide the durable-test action exactly
`add | update | remove | none` with requirement/contract/blast-radius traceability and a
reason, per `governance/automated-test-lifecycle.md`.

Confirm or revise Analysis's blast-radius assessment against anything Clarification
resolved (`governance/blast-radius.md`); the confirmed `risk.classification` and
`risk.blast_radius` are recorded here, with containment/rollback, regression-test
coverage, and required reviewers (`governance/reviewer-routing.md`) for high/critical
work.

## End of phase (required)

After persisting the phase result and transition, finalize the phase with
`poimen context phase-end --task <task-id> --phase plan --status <manifest-phase-status>`.
Follow `SHOW`: paste the Markdown summary unchanged in visible assistant text before
another tool call (between automatic phases `SHOW` may say the Poimen hook already showed it). At a stop, begin your final reply with that summary. Recover it with
`poimen task summary --last` if needed. Obey the final `NEXT` line. On `NEXT (auto)`,
load and execute the next phase contract in this same active task. Use structured
choices when the directive calls for an engineer decision.

## Invocation ownership

Manual mode is human-invoked and stops after this phase. Auto mode may enter only from
persisted task-local authorization under `governance/automatic-execution.md`.

## Preconditions

Lifecycle preflight passed · scope locked (`approvals.scope` approved or eligible auto
`not-required`). Works only on the current task.

## Inputs

Locked scope (`clarification.md`) · requirements and analysis artifacts.

## Required context

Use existing normalized artifacts by default. Discover and resolve a capability only when
the plan requires current external evidence, following `governance/capability-resolution.md`.

Role `solution-architect` · `lifecycle.md` · `templates/plan.md` · applicable
technology-profile standards (enabled profiles only) · context discovery per
`governance/context-discovery.md` under the active context strategy
(`project.yaml → context.mode`): mandatory set always; knowledge candidates via the
hierarchical index chain, loaded only after selection.

## Guardrail selection

Compute the Effective Guardrail Set at invocation per `guardrails/selection.md`
(kernel always; expect `architecture-and-planning`, plus categories matching the
planned operations and enabled profiles). Record references in the task manifest
`guardrails` block; runtime expansion is machine-local per `guardrails/injection.md`.

## Allowed reads

Task artifacts · repo code for design verification · knowledge via index
triggers · cross-repo findings via workers.

## Allowed writes

`{{paths.tasks}}/<task-id>/plan.md`; manifest updates (risk,
`repository_knowledge_impact`, plan-approval record) only. In workspace mode with
multiple affected registered repos, record the decision per repo under
`repository_knowledge_impact.repos[]` (schema: `schemas/task-manifest.schema.json`)
instead of the flat fields.

## Prohibited actions

Create detailed executable task definitions (those belong only in optional `tasks.md`) ·
implement anything · expand locked scope (PG-003) · self-validate readiness (the plan
author never validates their own plan) · skip rollback for high-risk work · start
implementation · modify knowledge · deploy · merge.

## Required role

`solution-architect` (`{{paths.runtime}}/roles/solution-architect.md`).

## Required workers

`readiness-validator` — **mandatory, independent of the plan author**. Optional:
`cross-repo-impact-analyst` for multi-repo changes. The readiness validator's
concrete execution is recorded machine-locally under the runtime phase id
`readiness-validation` (`{{paths.local}}/tasks/<task-id>/runtime.yaml`); its result is
recorded in `plan.md` and the manifest `phases.readiness_validation` status.

## Required integrations

`source-control` on demand for cross-repo verification.

## Artifact ownership

Owns `plan.md`; records readiness validation and the plan approval in the manifest.

## Approval gate

Independent readiness validation always runs first; failed or unavailable validation
pauses auto mode. Manual then requires human plan approval. Eligible low-risk auto mode
records `approvals.plan: not-required` with null approver fields and the authorization
reference. High/critical risk (per the confirmed blast-radius assessment,
`governance/blast-radius.md`), material scope growth, and protected operations pause.

## Exit criteria

Record each affected repository's expected code-change decision, validation-only
need, evidence-backed reason, and repository-relative expected areas in the
existing `manifest.yaml -> repos.affected[]` entries. Keep contract relationships
in `contracts[]`. `poimen task dashboard --task <task-id>` derives the Task
Repository Map from those fields; it is a read-only view and never approves scope.

Every requirement covered by stable high-level workstreams · durable-test action recorded
for every materially changed behavior, with every `add | update | remove` authorized by
approved expected behavior or evidence-backed defective-test correction · architecture, contracts,
affected components, risks, recovery, knowledge impact, sequence, and validation strategy
recorded · plan sufficient for direct implementation when Tasks is skipped (record `phases.tasks: skipped` and `lifecycle.tasks_skip_reason`) · readiness
validation passed · plan approval recorded · `risk.classification` and `risk.blast_radius`
confirmed with no unresolved material unknown carried past this phase · required reviewer
coverage for the confirmed risk level identified.

## Phase-transition output

Structured result plus execution block recommending the optional Tasks phase for normal
work or direct Implementation for a small, sufficiently explicit plan. Manual stops;
eligible auto runs Tasks by default and may record a justified skip before continuing.

## Stop condition

Finalize with `poimen context phase-end` as described in **End of phase (required)**.
Show the Markdown phase summary verbatim in your next assistant message to the
engineer, then follow the final `NEXT` line.

## Failure behavior

Readiness validation FAIL → revise the plan, revalidate; never present an invalid plan
for approval. Unknown scope discovered → return to clarification (recorded, human
informed). Rejected plan → recorded (`rejected`), revised plan supersedes it.
