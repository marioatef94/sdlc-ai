---
scope: framework
workflow: tasks
kind: delivery
phase: 5
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workflow contract: tasks (optional, recommended phase 5)

Neutral source contract for task decomposition (Claude Code
`/{{commands.skill_prefix}}-tasks`, Codex `${{commands.skill_prefix}}-tasks`). Lifecycle authority:
`{{paths.runtime}}/governance/lifecycle.md`.

## Purpose

Convert the approved plan's high-level workstreams into small, executable,
machine-validatable implementation units without changing the approved approach or scope.

## Invocation ownership

Manual mode is human-invoked and stops after this phase. In auto mode, neutral
orchestration runs Tasks by default after Plan; it may skip Tasks only when the approved
plan is sufficiently small and explicit for safe direct implementation, recording the skip.

## Preconditions

Lifecycle preflight passed; readiness validation passed; plan gate is approved or an
eligible auto `not-required` record exists. Works only on the current task.

## Inputs

Approved `plan.md`, locked `clarification.md`, `requirements.md`, and `manifest.yaml`.

## Required context

Role `solution-architect`; `lifecycle.md`; `templates/tasks.md`; `schemas/tasks.schema.json`;
the approved plan and requirement IDs. No broad repository rediscovery.

## Guardrail selection

Reuse the approved plan's Effective Guardrail Set and recompute only if the installed
catalog changed. Tasks never expands scope or weakens a selected rule.

## Allowed reads

Current task artifacts and targeted repository paths already identified by the approved plan.

## Allowed writes

`{{paths.tasks}}/<task-id>/tasks.md` and manifest phase/transition state only.

## Prohibited actions

Change requirements, scope, architecture, contracts, or plan decisions; add unapproved
work; implement code; create a Tasks approval gate; duplicate detailed tasks in `plan.md`;
deploy; merge; push; perform destructive or external writes.

## Required role

`solution-architect` (`{{paths.runtime}}/roles/solution-architect.md`).

## Required workers

Mandatory: `task-structure-validator` after generation. Invoke it with a fresh v2
envelope, await its result, validate the result record and artifact, and block
implementation readiness on FAIL, BLOCKED, UNAVAILABLE, malformed output, or invalid
schema/identity/hash evidence. Parent execution is not an allowed substitute.

## Required integrations

None.

## Artifact ownership

Owns `tasks.md`. Each task has a stable ID, goal, dependencies, requirement and plan
traceability, explicit in/out scope, deliverables, task acceptance criteria, validation
and evidence expectations, risk, capability profile, and status.

## Approval gate

None. Tasks consumes the approved plan and cannot revise it. A discovered plan or scope
problem returns to Plan or Clarification under the existing gates.

## Exit criteria

The embedded YAML validates against `tasks.schema.json`; the awaited
`task-structure-validator` result is PASS/WARN and complete; IDs are unique; every dependency
exists and the graph is acyclic; every task traces to known requirement and plan workstream
IDs; no new scope is introduced; every task is independently executable and verifiable.

## Phase-transition output

Structured result recommending implementation. Manual stops. Eligible auto persists and
continues to implementation when no pause condition applies.

## Stop condition

Before stopping, pausing, or continuing to the next phase in auto mode, end the phase with the
phase summary: run `poimen task summary --task <task-id> --phase tasks --format markdown`,
and show it verbatim. Ask for a choice only at a human handoff
(`{{paths.runtime}}/governance/engineer-experience.md`, section 1). Continue automatically
when the automatic-execution policy allows the transition.

Manual stops after valid task decomposition. Auto continues only after atomic persistence;
validation failure or discovered scope/plan defects pause and return to the owning phase.

## Failure behavior

Unknown trace IDs, dependencies, duplicate IDs, cycles, or invalid task shape block before
implementation writes. A decomposition that requires new scope returns to Clarification;
one that changes the approved technical approach returns to Plan.
