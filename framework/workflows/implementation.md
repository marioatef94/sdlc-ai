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

## Before startup

This workflow requires an isolated Guarded launch. In a native conversation, show these steps for the human's separate terminal and stop before using tools. Never edit the checkout or run shell commands here. Hooks and Auto Mode cannot grant this permission.

1. Register locally once with `poimen setup --local`. Choose `codex`, `claude-code` or `gemini-cli`.
2. Start with `poimen iterate start --agent <id> --scope <path> --intent "<intent>"`, or use the existing session and its current generation.
3. Use `poimen launch --workflow implementation --session <session> --generation <n> --agent <id> --task <task-id> --image sha256:<trusted-local-image-id> --request "<request>"`. Append `--edit` only for an explicitly authorized proposal in a read-write affected repository. Each scope must fit the approved `expected_areas`.

Inside the isolated worker, use only the session interface for scoped reads and draft proposals. All subsequent instructions are subject to this limit. Report unavailable checks and missing prerequisites. Never execute project code, claim an unperformed transition or bypass a blocked action.

## Purpose

Execute every pending task by default or an explicitly selected task set, resolving
dependencies before writes and recording the effective selection, batches, outcomes,
deviations, and evidence. When Tasks was skipped, execute the complete approved plan.
Implementation owns durable project test artifacts: create, update, or remove them only as
approved by Plan, and record the planned action, trace, and actual test diff
(`governance/automated-test-lifecycle.md`).

## End of phase (required)

After persisting the phase result and transition, finalize the phase with
`poimen context phase-end --task <task-id> --phase implementation --status <manifest-phase-status>`.
Follow `SHOW`: paste the Markdown summary unchanged in visible assistant text before
another tool call (between automatic phases `SHOW` may say the Poimen hook already showed it). At a stop, begin your final reply with that summary. Recover it with
`poimen task summary --last` if needed. Obey the final `NEXT` line. On `NEXT (auto)`,
load and execute the next phase contract in this same active task. Use structured
choices when the directive calls for an engineer decision.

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

Capability needs follow approved-plan work and implementation signals, never fixed provider
or phase mappings. Use the phase-frozen logical resolution and record use only with evidence.

Role `senior-engineer` · `lifecycle.md` · `templates/implementation.md` · applicable
profile standards · context discovery per `governance/context-discovery.md` under the
active context strategy (`project.yaml → context.mode`): mandatory set always; knowledge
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
`{{paths.tasks}}/<task-id>/implementation.md` · manifest phase status ·
`{{paths.project}}/knowledge/**` only when `repository_knowledge_impact.required` and
only for the listed documents (stable facts, in-branch) · manifest
`knowledge_reconciliation`.

## Knowledge reconciliation

After source changes are complete, reconcile project knowledge incrementally — never a
full repository scan:

1. Review the actual implementation diff (not the plan's prediction).
2. Compare it against the Plan's `repository_knowledge_impact` decision.
3. Update only the project-knowledge documents affected by a **stable project fact**
   the diff actually changed (architecture/component responsibilities, contracts, data
   models, integration behavior, business rules, operational behavior, or repo
   structure/ownership future tasks depend on). Never promote temporary implementation
   notes, task-specific detail, raw evidence, or speculative conclusions.
4. Update the knowledge index/metadata only when the existing knowledge contract
   requires it for the updated documents.
5. Record `knowledge_reconciliation` in `implementation.md` and the manifest: planned
   vs. updated vs. unchanged documents, deviations, and a `validation` result. In
   workspace mode with multiple affected registered repos, reconcile per repo under
   `knowledge_reconciliation.repos[]`, matching the repo IDs named in the Plan's
   `repository_knowledge_impact.repos[]`; unaffected repos must not be scanned.

If the diff changes a stable fact the Plan's decision did not identify: do not ignore
it. Record it under `deviations`, apply the smallest safe correction the lifecycle
rules allow, and if it is a **material** plan deviation, follow the existing
return-to-Plan rule (PG-016) rather than silently absorbing it here. The actual changed
surface materially exceeding the plan's confirmed blast radius
(`governance/blast-radius.md` — a new repository, contract, migration, security-sensitive
path, or other dimension the plan did not cover) is a material plan deviation under this
same rule; never downgrade or reclassify risk to avoid returning to Plan.

## Prohibited actions

Implement beyond locked scope (PG-003) · continue past a **material plan deviation**
(PG-016 — stop, record, return to planning) · weaken/skip/delete tests to pass or change an
expectation merely because the implementation behaves differently
(evidence-policy) · claim untested work as verified (PG-004) · start testing phase ·
deploy (PG-012) · merge (PG-013) · store secrets (PG-007) · run a complete repository
knowledge scan as part of reconciliation · promote task-specific or speculative content
into stable project knowledge.

## Required role

`senior-engineer` (`{{paths.runtime}}/roles/senior-engineer.md`).

## Required workers

Conditional: `evidence-runner` for targeted checks; `test-failure-triager` only after
an executed check fails and diagnosis is required; `security-reviewer` when selected
guardrails or changed surfaces are security-sensitive; and `integration-agent` when a
configured external integration is required. Activated triage/security workers are
awaited and their result records validated. Each integration invocation declares one
integration ID, capability, bounded purpose, neutral operations, output artifact, and
wait policy. No worker may write outside this workflow's write boundary.

## Required integrations

`source-control` on demand (branch work only; PR creation is approval-gated per
PG-009/PG-013). `design` on demand for implementation reference.

## Artifact ownership

Owns `implementation.md`, manifest `implementation_selection` and `knowledge_reconciliation`,
the in-scope code changes, and the approved durable project test changes; owns in-branch knowledge updates only when the approved
plan requires them or an unplanned stable-fact deviation is corrected per the Knowledge
reconciliation section above.

## Approval gate

None mid-phase — except deviations: a material deviation requires returning to
planning; human-granted per-task exceptions follow `guardrails/core.md`.

## Exit criteria

Selection resolved before writes (all pending by default, or explicit IDs plus required
dependencies) · unknown IDs rejected · completed, deferred, blocked, and pending tasks
recorded · Plan durable-test decisions reconciled to actual test artifacts and changes ·
execution batches and complete-vs-partial plan outcome recorded · targeted
checks and evidence recorded · deviations recorded (none material unresolved) ·
out-of-scope observations not fixed · required knowledge updates made in-branch ·
`knowledge_reconciliation` recorded and agrees with `repository_knowledge_impact`.

## Phase-transition output

Structured result plus execution block. Manual recommends testing and stops. Eligible
auto persists and continues; any material deviation pauses and returns to planning.

## Stop condition

Finalize with `poimen context phase-end` as described in **End of phase (required)**.
Show the Markdown phase summary verbatim in your next assistant message to the
engineer, then follow the final `NEXT` line.

## Failure behavior

Material deviation → STOP, record in `implementation.md`, recommend return to plan.
Failing targeted checks → fix within scope or record honestly; never suppressed.
Blocked tasks reported as blocked, never as done.
