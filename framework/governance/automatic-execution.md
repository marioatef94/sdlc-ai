---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Automatic lifecycle execution

This is the authoritative, provider-neutral policy for delivery execution modes. Workflow
contracts reference this policy instead of reproducing its orchestration rules.

## Entry and argument contract

Only an explicit human invocation of the requirements entry point can select automatic
execution. The requirements arguments accept exactly one request source and at most one
`--mode manual|auto`. Omitted mode means `manual`. Unknown values, a missing value, and
duplicate `--mode` options are invalid and must produce a concise native error before a
task is created or changed. `--file <path>` retains its bounded-reader rules.

Native examples (the configured namespace replaces `poimen`):

- Claude Code: `/poimen-requirements --mode manual "<request>"`,
  `/poimen-requirements --mode auto "<request>"`, or
  `/poimen-requirements --mode auto --file docs/request.md`.
- Codex: `$poimen-requirements --mode manual "<request>"`,
  `$poimen-requirements --mode auto "<request>"`, or
  `$poimen-requirements --mode auto --file docs/request.md`.

Native skills remain explicit entry points. Claude keeps `disable-model-invocation: true`,
Codex keeps `policy.allow_implicit_invocation: false`, and other adapters keep their
equivalent explicit-entry controls. Automatic continuation is neutral orchestration over
the authoritative contracts; it is not spontaneous model invocation of native skills.

## Modes and authorized chain

`manual` is the default and preserves one human invocation per phase, the requirements,
scope, plan, and final-review gates, and stop-after-phase behavior.

`auto` is task-local authorization for this chain only:

`requirements -> analysis -> clarification -> plan -> tasks (recommended; may be skipped
for a small, sufficiently explicit plan) -> implementation -> testing -> independent AI
review -> stop for human review`.

Auto runs Tasks by default. A skip must be persisted before Implementation with the
reason and `phases.tasks: skipped`; it is not an approval and does not waive plan
readiness or the plan gate. Manual mode offers Tasks as the recommended next phase while
still allowing a human to invoke Implementation directly.

Before crossing a phase boundary, orchestration atomically persists the phase result,
manifest, next `current_phase`, and auto-run state. The next phase resolves its own role,
context, guardrails, integrations, workers, preflight, exit criteria, artifact ownership,
and context strategy. `continue` is valid only after exit criteria pass and no pause
condition applies. Context policy may require a fresh session or independent worker; it
is never weakened to keep the chain moving.

## Eligibility and risk

Auto continuation is intended for bounded low-risk work such as small bug fixes, focused
behavior-preserving refactors, documentation fixes, small test changes, and narrow UI or
configuration corrections. Risk is derived from the affected surface and active policy,
not from the requested mode. High and critical risk always pause before implementation.

At eligible requirements, scope, and plan gates, the phase records `not-required` with
null approver fields and this auditable reason (substituting the real source reference):

> Task-local automatic lifecycle execution was explicitly authorized by <reference>; no
> pause condition applied at this gate.

History is preserved. Independent AI review is a phase result, never an approval.
`approvals.human_review` remains pending until an actual human decides.

## Mandatory pause policy

Pause, persist the exact blocker, and request the required human action when any of these
conditions exists:

1. A `BLOCKING` clarification or `ASSUMPTION_REQUIRING_APPROVAL` exists.
2. Requirements, intended behavior, or scope contradict one another.
3. Risk is high or critical.
4. Planning discovers material scope outside the authorized request.
5. Independent readiness validation fails or is unavailable.
6. Implementation requires a material plan deviation.
7. Required context, knowledge, integration, permission, worker, or evidence is
   unavailable and safe continuation is impossible.
8. An operation is external-write, destructive, production-facing, deployment-related,
   merge-related, credential-related, security-sensitive, privacy-sensitive,
   financial/payment-related, or a data/schema migration.
9. A guardrail or active platform approval policy requires human authorization.
10. Context policy prohibits starting the next phase in the current context.
11. Testing or review sends the lifecycle backward and the correction changes scope,
    risk, architecture, contracts, or an approved assumption.

`IMPORTANT` and `OPTIONAL` questions may be carried only when they require no business
decision, do not affect acceptance criteria or scope, and do not make implementation
speculative. Never invent an answer to avoid a pause. A routine phase boundary alone is
not a pause condition.

## Safety exclusions

Auto mode never authorizes deployment, production mutation, merge, destructive action,
silent scope expansion, bypassing permissions, handling credentials outside established
secure mechanisms, or push/PR creation where approval is required. An AI identity is
never a human approver. Other guardrails and environment policies remain authoritative.

## Persisted state, pause, resume, and cancel

The canonical manifest is the cross-session authority; conversation memory is not.
Automatic authorization records the initiating human, timestamp, and source reference.
Never write an AI identity to `authorized_by` or `resumed_by`.

When paused, invoke the configured native command for the paused phase with `--resume`.
The phase loads the manifest, confirms `execution_mode: auto` and `status: paused`, shows
the exact blocker and relevant context, captures the real human decision, updates the
owned artifact and approval history, re-runs the blocked preflight/exit criteria, records
resume authorization, and continues only if no pause condition remains. A phase command
may also receive `--cancel`; cancellation preserves valid artifacts and code, sets status
to `cancelled`, and stops without rollback or evidence deletion.

Resume and cancel are invalid for a manual task or an auto task not in paused state.

## Transition output

Every phase appends the lifecycle transition block defined in `lifecycle.md`, including:

```yaml
execution:
  mode: manual
  auto_status: not-requested
  transition: stop
  reason: ""
  pause_conditions: []
```

`transition: pause` names the exact blocker and required human action. `transition: stop`
is mandatory for cancellation and at final human review. An eligible completed auto
phase uses `continue` after its state is persisted.
