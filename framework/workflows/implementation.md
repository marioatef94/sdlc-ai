---
scope: framework
workflow: implementation
kind: delivery
phase: 6
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workflow contract: implementation (phase 6)

Neutral source contract for the future implementation skill (Claude Code
`/{{commands.skill_prefix}}-implement`, Codex `${{commands.skill_prefix}}-implement`). Lifecycle authority:
`{{paths.runtime}}/governance/lifecycle.md`.

## Purpose

Execute every pending task by default or an explicitly selected task set, resolving
dependencies before writes and recording the effective selection, batches, outcomes,
deviations, and evidence. When Tasks was skipped, execute the complete approved plan.

## Invocation ownership

Manual mode is human-invoked and stops after this phase. Auto mode may enter only from
persisted task-local authorization under `governance/automatic-execution.md`.

## Preconditions

Lifecycle preflight passed · **readiness validation passed** and **human plan approval
recorded** (`approvals.plan` approved or eligible auto `not-required`) — readiness validation is re-verified from
`plan.md` before any code change; either missing → stop, do not implement. Works only
on the current task.

## Inputs

`plan.md` + optional `tasks.md` + `manifest.yaml` (fresh session recommended after plan approval).

## Required context

Role `senior-engineer` · `lifecycle.md` · `templates/implementation.md` · applicable
profile standards · context discovery per `governance/context-discovery.md` under the
active context mode (`project.yaml → context.mode`): mandatory set always; knowledge
candidates matched by the touched paths (path triggers), loaded only after selection.

## Guardrail selection

Compute the Effective Guardrail Set at invocation per `guardrails/selection.md`
(kernel always; expect `implementation-and-operations`, `architecture-and-planning`
for plan-deviation discipline, and profile categories for enabled profiles). Record
references in the task manifest `guardrails` block; runtime expansion is
machine-local per `guardrails/injection.md`.

## Allowed reads

Task artifacts · repo code · test output.

## Allowed writes

Repo code and tests **within the approved plan's and task selection's scope** ·
`{{paths.project}}/tasks/<task-id>/implementation.md` · manifest phase status ·
`{{paths.project}}/knowledge/**` only when `repo_knowledge_impact.required` and
only for the listed documents (stable facts, in-branch).

## Prohibited actions

Implement beyond locked scope (PG-003) · continue past a **material plan deviation**
(PG-016 — stop, record, return to planning) · weaken/skip/delete tests to pass
(evidence-policy) · claim untested work as verified (PG-004) · start testing phase ·
deploy (PG-012) · merge (PG-013) · store secrets (PG-007).

## Required role

`senior-engineer` (`{{paths.runtime}}/roles/senior-engineer.md`).

## Required workers

Optional: `evidence-runner` for targeted checks in a bounded context;
`fast-bounded-worker`-capability children for mechanical subtasks. No worker may write
outside this workflow's write boundary.

## Required integrations

`source-control` on demand (branch work only; PR creation is approval-gated per
PG-009/PG-013). `design` on demand for implementation reference.

## Artifact ownership

Owns `implementation.md`, manifest `implementation_selection`, and the in-scope code changes; owns in-branch knowledge
updates only when the approved plan requires them.

## Approval gate

None mid-phase — except deviations: a material deviation requires returning to
planning; human-granted per-task exceptions follow `guardrails/core.md`.

## Exit criteria

Selection resolved before writes (all pending by default, or explicit IDs plus required
dependencies) · unknown IDs rejected · completed, deferred, blocked, and pending tasks
recorded · execution batches and complete-vs-partial plan outcome recorded · targeted
checks and evidence recorded · deviations recorded (none material unresolved) ·
out-of-scope observations not fixed · required knowledge updates made in-branch.

## Phase-transition output

Structured result plus execution block. Manual recommends testing and stops. Eligible
auto persists and continues; any material deviation pauses and returns to planning.

## Stop condition

Manual stops after recording task execution. Auto continues to testing only with no
material deviation or other pause condition and after atomic persistence.

## Failure behavior

Material deviation → STOP, record in `implementation.md`, recommend return to plan.
Failing targeted checks → fix within scope or record honestly; never suppressed.
Blocked tasks reported as blocked, never as done.
