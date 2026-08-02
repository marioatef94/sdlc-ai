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

Produce options, a selected approach, full impact analysis (including rollback), and a
small traced task breakdown; obtain independent readiness validation and human plan
approval.

## Invocation ownership

Manual mode is human-invoked and stops after this phase. Auto mode may enter only from
persisted task-local authorization under `governance/automatic-execution.md`.

## Preconditions

Lifecycle preflight passed · scope locked (`approvals.scope` approved or eligible auto
`not-required`). Works only on the current task.

## Inputs

Locked scope (`clarification.md`) · requirements and analysis artifacts.

## Required context

Role `solution-architect` · `lifecycle.md` · `templates/plan.md` · applicable
technology-profile standards (enabled profiles only) · context discovery per
`governance/context-discovery.md` under the active context mode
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

`{{paths.project}}/tasks/<task-id>/plan.md`; manifest updates (risk,
`repo_knowledge_impact`, plan-approval record) only.

## Prohibited actions

Implement anything · expand locked scope (PG-003) · self-validate readiness (the plan
author never validates their own plan) · skip rollback for high-risk work · start
implementation · modify knowledge · deploy · merge.

## Required role

`solution-architect` (`{{paths.runtime}}/roles/solution-architect.md`).

## Required workers

`readiness-validator` — **mandatory, independent of the plan author**. Optional:
`cross-repo-impact-analyst` for multi-repo changes. The readiness validator's
concrete execution is recorded machine-locally under the runtime phase id
`readiness-validation` (`{{paths.local}}/tasks/<task-id>/runtime.yaml`); its result is
committed in `plan.md` and the manifest `phases.readiness_validation` status.

## Required integrations

`source-control` on demand for cross-repo verification.

## Artifact ownership

Owns `plan.md`; records readiness validation and the plan approval in the manifest.

## Approval gate

Independent readiness validation always runs first; failed or unavailable validation
pauses auto mode. Manual then requires human plan approval. Eligible low-risk auto mode
records `approvals.plan: not-required` with null approver fields and the authorization
reference. High/critical risk, material scope growth, and protected operations pause.

## Exit criteria

Every requirement covered by tasks · every task traced with validation stated ·
rollback defined for high-risk · knowledge impact recorded · readiness validation
passed · human plan approval recorded.

## Phase-transition output

Structured result plus execution block recommending implementation with the required
fresh context. Manual stops; eligible auto persists and continues in fresh context.

## Stop condition

Manual stops after plan approval. Auto pauses on any policy condition; otherwise neutral
orchestration continues implementation only after state persistence and fresh context.

## Failure behavior

Readiness validation FAIL → revise the plan, revalidate; never present an invalid plan
for approval. Unknown scope discovered → return to clarification (recorded, human
informed). Rejected plan → recorded (`rejected`), revised plan supersedes it.
