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

Human-invoked only; one workflow per human invocation. Never started by another
workflow; never starts one.

## Preconditions

Lifecycle preflight passed · scope locked (`approvals.scope` approved). Works only on
the current task.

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

Task artifacts · repository code for design verification · knowledge via index
triggers · cross-repository findings via workers.

## Allowed writes

`{{paths.project}}/tasks/<task-id>/plan.md`; manifest updates (risk,
`repository_knowledge_impact`, plan-approval record) only.

## Prohibited actions

Implement anything · expand locked scope (PG-003) · self-validate readiness (the plan
author never validates their own plan) · skip rollback for high-risk work · start
implementation · modify knowledge · deploy · merge.

## Required role

`solution-architect` (`{{paths.runtime}}/roles/solution-architect.md`).

## Required workers

`readiness-validator` — **mandatory, independent of the plan author**. Optional:
`cross-repo-impact-analyst` for multi-repository changes. The readiness validator's
concrete execution is recorded machine-locally under the runtime phase id
`readiness-validation` (`{{paths.local}}/tasks/<task-id>/runtime.yaml`); its result is
committed in `plan.md` and the manifest `phases.readiness_validation` status.

## Required integrations

`source-control` on demand for cross-repository verification.

## Artifact ownership

Owns `plan.md`; records readiness validation and the plan approval in the manifest.

## Approval gate

Two gates, in order: **independent readiness validation** (worker verdict recorded in
`plan.md`; a failed validation blocks the approval ask) and **human plan approval** —
structured record (`approvals.plan` + the artifact's "Human plan approval" section).

## Exit criteria

Every requirement covered by tasks · every task traced with validation stated ·
rollback defined for high-risk · knowledge impact recorded · readiness validation
passed · human plan approval recorded.

## Phase-transition output

Structured `phase_result` block recommending `implementation` (fresh session per
context policy) with a capability profile. Recommendation only.

## Stop condition

Stops after plan approval and the recommendation. Never begins implementation.

## Failure behavior

Readiness validation FAIL → revise the plan, revalidate; never present an invalid plan
for approval. Unknown scope discovered → return to clarification (recorded, human
informed). Rejected plan → recorded (`rejected`), revised plan supersedes it.
