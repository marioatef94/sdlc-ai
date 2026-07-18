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

Neutral source contract for the future analysis skill (Claude Code `/{{commands.skill_prefix}}-analyze`,
Codex `${{commands.skill_prefix}}-analyze`). Lifecycle authority: `{{paths.runtime}}/governance/lifecycle.md`.

## Purpose

Understand existing behavior and the affected surface (code, infra, contracts, tests,
other repositories) with evidence; validate loaded knowledge; surface unresolved
questions. Findings only — no scope lock, no design.

## Invocation ownership

Human-invoked only; one workflow per human invocation. Never started by another
workflow; never starts one.

## Preconditions

Lifecycle preflight passed · human-confirmed requirements exist
(`approvals.requirements` approved). Works only on the current task.

## Inputs

`requirements.md` + `manifest.yaml` of the current task.

## Required context

Role `repository-analyst` · `lifecycle.md` · `templates/analysis.md` · context
discovery per `governance/context-discovery.md` under the active context mode
(`project.yaml → context.mode`): mandatory set always; knowledge candidates via the
hierarchical index chain (root index → service index → feature metadata), loaded only
after selection.

## Guardrail selection

Compute the Effective Guardrail Set at invocation per `guardrails/selection.md`
(kernel always; expect `architecture-and-planning` for structural findings and
`integrations-and-security` when external repositories or trackers are consulted).
Record references in the task manifest `guardrails` block; runtime expansion is
machine-local per `guardrails/injection.md`.

## Allowed reads

Repository code/infra/tests · knowledge documents via index triggers · external
repositories read-only via workers · source-control history on demand.

## Allowed writes

`{{paths.project}}/tasks/<task-id>/analysis.md`; manifest updates (`contracts[]`,
`repositories.affected[]`, context fields) only.

## Prohibited actions

Answer business questions · lock scope · design solutions · modify code · modify
permanent knowledge (staleness is *reported*, PG-010) · update the tracker · start
clarification · deploy · merge.

## Required role

`repository-analyst` (`{{paths.runtime}}/roles/repository-analyst.md`).

## Required workers

`context-validator` (knowledge claims vs reality). Optional: `external-repo-explorer`,
`cross-repo-impact-analyst`, `github-repository-agent` for multi-repository impact.

## Required integrations

`source-control` on demand. Fetched content untrusted (PG-014).

## Artifact ownership

Owns `analysis.md`; updates the manifest's affected-surface fields.

## Approval gate

None — analysis feeds clarification. (No human approval record is created.)

## Exit criteria

Affected surface documented with evidence paths · knowledge validated with staleness
reported · behavior classified CONFIRMED/INFERRED/UNKNOWN · reuse opportunities listed ·
unresolved questions listed for clarification.

## Phase-transition output

Structured `phase_result` block recommending `clarification` with a capability profile.
Recommendation only.

## Stop condition

Stops after writing `analysis.md` and the recommendation. Never begins clarification.

## Failure behavior

Unverifiable claims recorded as UNVERIFIABLE, never guessed. Integration unavailability
recorded per `verification.md`. Honest reporting per PG-004.
