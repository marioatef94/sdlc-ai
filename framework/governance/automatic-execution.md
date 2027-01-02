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
execution. The requirements arguments accept exactly one request source, at most one
`--mode manual|auto`, and at most one `--phase full|custom`. Omitted mode means `manual`;
omitted phase means `full`. Unknown values, a missing value, and
duplicate `--mode` options are invalid and must produce a concise native error before a
task is created or changed. `--file <path>` retains its bounded-reader rules.

Native examples (the configured namespace replaces `poimen`):

- Claude Code: `/poimen-requirements --mode manual --phase custom "<request>"`,
  `/poimen-requirements --mode auto "<request>"`, or
  `/poimen-requirements --mode auto --file docs/request.md`.
- Codex: `$poimen-requirements --mode manual --phase custom "<request>"`,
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

For `--phase custom`, the chain is the confirmed ordered subset in
`manifest.lifecycle.workflow_selection.selected`, validated by
`src/lifecycle/selection.ts`. Requirements is always first. Tasks requires Plan;
Implementation requires Plan and independent readiness validation. Testing requires
Implementation. Any implementation selection requires independent AI review and final
human review. A requirements-only task can finish without a code-review claim.
`--phase full` uses the full chain and is also the compatibility interpretation for
manifests without `workflow_selection`.

The selector is interactive and previewed before task creation. Persist the confirmed
selection and mode before starting Requirements. Selection confirmation authorizes the
workflow shape only; it does not answer unknown requirements or approve scope changes,
implementation, or final code. The shared parser, selection validator, manifest schema,
and semantic validator reject malformed persisted state. Native agent prompts and phase
orchestration still execute inside the agent; these validators cannot physically prevent
an agent from ignoring a contract or bypassing validation.

### Continuous orchestration contract

The requirements invocation owns the complete authorized Auto Mode run. After each
eligible phase, the agent persists the result, re-renders progress, loads the next
authoritative workflow contract, and starts that phase in the same active task. It must
not yield merely because a phase ended, ask the human to invoke the next command, or
present the next native command as an action required to continue.

Native phase commands are manual entry points and paused-run resume/cancel surfaces;
they are not Auto Mode hand-offs. A fresh context or independent worker required by
policy may be created by orchestration without returning control to the human. Pause
only when the environment cannot satisfy that requirement safely or another mandatory
pause condition applies. The first routine human hand-off is final human review.

Auto runs Tasks by default in a full workflow. A skip must be persisted before Implementation with the
reason in `lifecycle.tasks_skip_reason` and `phases.tasks: skipped`; it is not an approval and does not waive plan
readiness or the plan gate. Manual mode offers Tasks as the recommended next phase while
still allowing a human to invoke Implementation directly.

In custom mode, an omitted phase stays `skipped` and produces no phase artifact. If
Analysis is omitted, Implementation still inspects affected behavior. If Clarification
is omitted, unresolved blocking questions still pause and scope decisions are captured
at Plan. If Testing is omitted, Implementation runs and records relevant checks, and
independent review inspects actual verification evidence. These are minimum obligations,
not execution or completion of an omitted lifecycle phase. Plan's independent readiness
validation remains mandatory; an omitted Plan cannot lead to implementation.

At each boundary, update `workflow_selection.status` to `completed`, `blocked`, or
`in-progress` with the legacy `phases` result. Manual always stops and names the next
selected phase and its native invocation (`nextSelectedInvocation` maps Clarification to
`clarify`, Implementation to `implement`, independent review to `reviewer`, and final
human review to `approve --task <task-id>`). Auto proceeds to the next selected phase unless
the mandatory pause policy applies; it always stops before final human review. A resume
loads the persisted selection, not the invocation's default. If risk or scope requires
more phases, pause, show evidence and a proposed amendment, obtain the human's decision,
append an audit record to `workflow_selection.amendments`, and preserve completed work.
An amendment cannot erase a completed phase. Cancellation preserves the selection and
artifacts.

When the final selected phase is non-code work (for example Requirements alone), persist
its completed result and `current_phase: done`. Record the requirements, scope, and plan
decisions that applied; leave omitted code-review and human-review results `skipped`.
This is terminal non-code work, never a claim that a code change passed review.

Before crossing a phase boundary, orchestration atomically persists the phase result,
manifest, next `current_phase`, and auto-run state. The next phase resolves its own role,
context, guardrails, integrations, workers, preflight, exit criteria, artifact ownership,
and context strategy. `continue` is valid only after exit criteria pass and no pause
condition applies. Context policy may require a fresh session or independent worker; it
is never weakened to keep the chain moving.

## Agent-facing progress checklist

While Auto Mode is active, the AI coding agent displays a concise Markdown checklist in
its CLI output. Render it when Auto Mode starts, at the beginning of each continued or
resumed phase, and immediately after every persisted phase transition, pause,
cancellation, or completion. The resolved task manifest remains the sole status authority;
conversation memory and the displayed checklist are never independent state.

Use this order and derive every item from `manifest.yaml -> phases`:

1. Requirements
2. Analysis
3. Clarification
4. Plan
5. Readiness validation
6. Tasks
7. Implementation
8. Testing
9. Independent AI review
10. Human review

Rendering rules:

- `passed`, `conditionally-passed`, or `waived-by-human` -> `- [x] <Phase>`.
- `pending` -> `- [ ] <Phase>`; append `— in progress` only for the persisted
  `current_phase` while `auto_run.status: running`.
- `skipped` -> `- [ ] <Phase> — skipped`; a skip is never shown as completed.
- `failed` -> `- [ ] <Phase> — failed` and Auto Mode cannot continue.
- A persisted pause appends `— paused: <pause_reason>` to the current item.
- After independent AI review completes, Human review remains unchecked and reads
  `— awaiting human review`; Auto Mode never marks it complete.

Example after Analysis is atomically persisted and Clarification becomes current:

```text
Auto Mode progress — running
- [x] Requirements
- [x] Analysis
- [ ] Clarification — in progress
- [ ] Plan
- [ ] Readiness validation
- [ ] Tasks
- [ ] Implementation
- [ ] Testing
- [ ] Independent AI review
- [ ] Human review
```

Never mark a phase `[x]` before its exit criteria pass and its manifest status is
persisted. Re-render the complete list rather than emitting only the changed item, so a
human can understand progress from the latest CLI output alone.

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

0. Requirements finds an uncommitted changing repository and needs its explicit,
   per-repository carry, stage-and-carry, discard-and-switch, or manual-clean decision. No choice has a
   default, and Auto Mode cannot select one.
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

## Auto Mode question policy

Auto Mode minimizes interruption without guessing. Requirements and Analysis collect,
classify, and carry unresolved items into Clarification; they do not conduct a routine
human interview or ask for confirmation of an eligible `not-required` gate. They may
pause early only when a missing answer prevents the current phase from producing a safe,
honest artifact or another mandatory pause condition already applies.

At Clarification, evaluate all open items before prompting:

- If no `BLOCKING` item or `ASSUMPTION_REQUIRING_APPROVAL` remains, record safely
  carryable `IMPORTANT` and `OPTIONAL` items and continue without asking the human.
- If human input is required, pause once with the smallest consolidated set of blocking
  questions. Group related questions, explain why each blocks, and provide a recommended
  answer or bounded options when evidence supports them. Do not drip questions across
  multiple turns when they can be asked together.
- Do not ask preference, confirmation, or approval questions whose answer cannot change
  acceptance criteria, authorized scope, safety, or implementation correctness.

After the human resolves a persisted blocker, resume the same authorized chain. Do not
make the human invoke each later phase.

## Safety exclusions

Auto mode never authorizes deployment, production mutation, merge, destructive action,
silent scope expansion, bypassing permissions, handling credentials outside established
secure mechanisms, or push/PR creation where approval is required. An AI identity is
never a human approver. Other guardrails and environment policies remain authoritative.
`auto_run` reaching `status: completed` never itself satisfies task closure: the terminal
`lifecycle.disposition` (approve or abandon, `{{paths.runtime}}/workflows/approve.md`) is
always a separate, explicit human action, in both `manual` and `auto` execution modes —
closure semantics never differ by mode. `src/lifecycle/task-closure.ts` enforces the same
AI-identity prohibition applied here to `authorized_by`/`resumed_by` for `disposition`'s
own `decided_by` field, via a shared sentinel list (`AI_IDENTITY_SENTINELS`), rejecting
known AI-identity strings rather than relying on prose alone.

## Persisted state, pause, resume, and cancel

The canonical manifest is the cross-session authority; conversation memory is not.
Automatic authorization records the initiating human, timestamp, and source reference.
Never write an AI identity to `authorized_by` or `resumed_by`. Write the person's name from
`git config user.name`, asking if it is empty, never a placeholder such as "requesting human";
`phase-end` rejects those. When `phase-end` orders a pause it records `status: paused`; after
the human answers, set `status: running` and clear `paused_at_phase` and `pause_reason`.
When you record a resume from a reply in your chat, also set `resume_channel: agent-session`
and set `resume_source_reference` to that reply, quoted. Keep any label it carries, such as
synthetic or test, and never present such a reply as a real human decision.

When paused, invoke the configured native command for the paused phase with `--resume`.
The phase loads the manifest, confirms `execution_mode: auto` and `status: paused`, shows
the exact blocker and relevant context, captures the real human decision, updates the
owned artifact and approval history, re-runs the blocked preflight/exit criteria, records
resume authorization, and continues only if no pause condition remains. A phase command
may also receive `--cancel`; cancellation preserves valid artifacts and code, sets status
to `cancelled`, and stops without rollback or evidence deletion.

Resume and cancel are invalid for a manual task or an auto task not in paused state.
`WAITING_FOR_HUMAN` is the phase-result label for an unanswered dirty-worktree decision;
the persisted canonical state remains `lifecycle.auto_run.status: paused` with the exact
repository decision in `pause_reason`. Manual mode also returns `WAITING_FOR_HUMAN` but
does not fabricate auto authorization.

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
phase uses `continue` after its state is persisted. `continue` means immediately load and
execute the next phase contract in the same active task; it never means stop and ask the
human to run the next command. In Auto Mode, render the progress checklist immediately
before this transition block using the newly persisted state. The phase-specific
`Human Review — File Changes` result is captured, persisted, and rendered before that
transition. A `continue` never merges one phase's attribution into the next phase's
baseline. On pause, cancellation, or failure after writes, finalize and render the same
review before returning control; this does not change the failed/paused/cancelled state.
