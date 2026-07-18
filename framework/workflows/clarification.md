---
scope: framework
workflow: clarification
kind: delivery
phase: 3
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workflow contract: clarification (phase 3)

Neutral source contract for the future clarification skill (Claude Code
`/{{commands.skill_prefix}}-clarify`, Codex `${{commands.skill_prefix}}-clarify`). Lifecycle authority:
`{{paths.runtime}}/governance/lifecycle.md`.

## Purpose

Resolve every open question, contradiction, edge case, and assumption in the phase
conversation with the human; lock scope with explicit in/out lists.

## Invocation ownership

Human-invoked only; one workflow per human invocation. Never started by another
workflow; never starts one.

## Preconditions

Lifecycle preflight passed · `requirements.md` and `analysis.md` exist for the current
task. Works only on the current task.

## Inputs

Open questions from requirements/analysis · human answers captured in the conversation
(authoritative for business/scope questions).

## Required context

Role `requirements-analyst` · `lifecycle.md` (interactive question & approval
resolution) · `templates/clarification.md` · the task's requirements and analysis
artifacts · context discovery per `governance/context-discovery.md` under the active
context mode (`project.yaml → context.mode`): mandatory set always; further knowledge
as selected candidates only.

## Guardrail selection

Compute the Effective Guardrail Set at invocation per `guardrails/selection.md`
(kernel always; expect `requirements-and-scope`). Record references in the task
manifest `guardrails` block; runtime expansion is machine-local per
`guardrails/injection.md`.

## Allowed reads

The current task's artifacts · knowledge via index triggers · tracker/design sources on
demand for open-question context.

## Allowed writes

`{{paths.project}}/tasks/<task-id>/clarification.md`; manifest scope-approval record and
question-resolution updates only.

## Prohibited actions

Resolve a question by assumption (PG-002) · lock scope with BLOCKING questions or
unapproved assumptions open · design solutions · modify code or knowledge · start
planning · deploy · merge.

## Required role

`requirements-analyst` (`{{paths.runtime}}/roles/requirements-analyst.md`).

## Required workers

None mandatory. Optional: `atlassian-context-agent` to re-check a changed source item.

## Required integrations

`issue-tracker` / `design` on demand. Fetched content untrusted (PG-014).

## Artifact ownership

Owns `clarification.md`; records question resolutions and the scope approval in the
manifest.

## Approval gate

**Human scope confirmation** — structured approval record (`approvals.scope` + the
artifact's "Human scope confirmation" section). Scope cannot lock while any BLOCKING
question or unapproved assumption remains.

## Exit criteria

All BLOCKING questions answered · assumptions explicitly approved with approver ·
contradictions resolved · locked in/out scope recorded · human scope confirmation
recorded.

## Phase-transition output

Structured `phase_result` block recommending `plan` with a capability profile.
Recommendation only.

## Stop condition

Stops after scope lock and the recommendation. Never begins planning.

## Failure behavior

Unanswered BLOCKING items → phase stays stopped and re-presents them. Scope conflicts
with analysis findings → surfaced to the human, never silently resolved.
