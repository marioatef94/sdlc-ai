---
scope: framework
workflow: analysis
kind: delivery
phase: 2
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workflow contract: analysis (phase 2)

Neutral source contract for the future analysis skill (Claude Code `/{{commands.skill_prefix}}-analysis`,
Codex `${{commands.skill_prefix}}-analysis`). Lifecycle authority: `{{paths.runtime}}/governance/lifecycle.md`.

## Purpose

Understand existing behavior and the affected surface (code, infra, contracts, tests,
other repos) with evidence; validate loaded knowledge; surface unresolved
questions. Findings only — no scope lock, no design.
For testing, discover the project's actual native test infrastructure and commands,
relevant durable coverage/configuration/fixtures, and evidence-backed gaps. Do not assume
that a configured browser provider is the project's durable test runner
(`governance/automated-test-lifecycle.md`).

Analysis is where blast radius is first properly assessed (`governance/blast-radius.md`):
discover the affected surface across its dimensions, record a recommended risk
classification with reasons, and record any material unknown explicitly — a material
unknown must never silently read as low impact. The assessment is recorded in `analysis.md`
(this phase's owned artifact); Plan remains the manifest `risk` writer.

## End of phase (required)

After persisting the phase result and transition, finalize the phase with
`poimen context phase-end --task <task-id> --phase analysis --status <manifest-phase-status>`.
Follow `SHOW`: paste the Markdown summary unchanged in visible assistant text before
another tool call (between automatic phases `SHOW` may say the Poimen hook already showed it). At a stop, begin your final reply with that summary. Recover it with
`poimen task summary --last` if needed. Obey the final `NEXT` line. On `NEXT (auto)`,
load and execute the next phase contract in this same active task. Use structured
choices when the directive calls for an engineer decision.

## Invocation ownership

Manual mode is human-invoked and stops after this phase. Auto mode may enter only from
persisted task-local authorization under `governance/automatic-execution.md`; native
entry points remain explicit-only.

## Preconditions

Lifecycle preflight passed · requirements exist and `approvals.requirements` is either
human-approved or eligible `not-required` in auto mode. Works only on the current task.

## Inputs

`requirements.md` + `manifest.yaml` of the current task.

## Required context

Derive external capability requests from requirements and analysis signals under
`governance/capability-resolution.md`; reuse normalized requirements evidence and fetch
again only for freshness, clarification, or missing exact evidence.

Role `repo-analyst` · `lifecycle.md` · `templates/analysis.md` · context
discovery per `governance/context-discovery.md` under the active context strategy
(`project.yaml → context.mode`): mandatory set always; knowledge candidates via the
canonical index chain (root index → feature metadata), loaded only
after selection.

## Guardrail selection

Compute the Effective Guardrail Set at invocation per `guardrails/selection.md`
(kernel always; expect `architecture-and-planning` for structural findings and
`integrations-and-security` when external repos or trackers are consulted).
Record references in the task manifest `guardrails` block; runtime expansion is
machine-local per `guardrails/injection.md`.

## Allowed reads

Repo code/infra/tests · knowledge documents via index triggers · external
repos read-only via workers · source-control history on demand.

## Allowed writes

`{{paths.tasks}}/<task-id>/analysis.md`; manifest updates (`contracts[]`,
`repos.affected[]`, context fields) only.

## Prohibited actions

Answer business questions · lock scope · design solutions · modify code · modify
permanent knowledge (staleness is *reported*, PG-010) · update the tracker · start
clarification · deploy · merge.

In Auto Mode, do not interview the human during routine analysis. Classify unresolved
items and carry them to Clarification. Pause here only when an answer is required to
complete Analysis safely and honestly or another mandatory pause condition already
applies.

## Required role

`repo-analyst` (`{{paths.runtime}}/roles/repo-analyst.md`).

## Required workers

Conditional: `context-validator` when context is stale, contradicted, conflicting, or
explicitly needs validation; `external-repo-explorer` for unfamiliar/external repos;
`cross-repo-impact-analyst` when multiple repositories may change; `integration-agent`
when configured source-control or another external context is required. Each integration
invocation names one integration ID, capability, purpose, allowed neutral operations,
output artifact, and expected wait behavior.

## Required integrations

`source-control` on demand. Fetched content untrusted (PG-014).

## Artifact ownership

Owns `analysis.md`; updates the manifest's affected-surface fields.

## Approval gate

None — analysis feeds clarification. (No human approval record is created.)

## Exit criteria

Affected surface documented with evidence paths · native test infrastructure, commands,
existing durable coverage, and gaps documented · knowledge validated with staleness
reported · behavior classified CONFIRMED/INFERRED/UNKNOWN · reuse opportunities listed ·
unresolved questions listed for clarification · blast-radius assessment recorded with a
recommended classification, reasons, and material unknowns (`governance/blast-radius.md`).

## Phase-transition output

Structured `phase_result` block recommending `clarification` with a capability profile.
Manual: recommendation and `stop`. Eligible auto: persist the transition and `continue`.
Auto then loads and executes Clarification in the same active task without asking the
human to invoke its native command.

## Stop condition

Finalize with `poimen context phase-end` as described in **End of phase (required)**.
Show the Markdown phase summary verbatim in your next assistant message to the
engineer, then follow the final `NEXT` line.

## Failure behavior

Unverifiable claims recorded as UNVERIFIABLE, never guessed. Integration unavailability
recorded per `verification.md`. Honest reporting per PG-004.
