---
scope: framework
workflow: approve
kind: outcome
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: skill
---

# Workflow contract: approve

Neutral terminal task-closure contract. Reuses existing lifecycle/manifest
infrastructure (`{{paths.runtime}}/governance/lifecycle.md`,
`{{paths.runtime}}/governance/automatic-execution.md`, `src/lifecycle/task-closure.ts`)
— it introduces no second eligibility, approval, or abandonment mechanism.

## Purpose

Give a human the single explicit place to close a task in `human-review`: approve it,
abandon it, or defer, without conflating this final closure with the
`approvals.human_review` gate recorded earlier in the lifecycle.
`approvals.human_review.status: approved` means the human-review gate itself passed; it
does not by itself mean the task is closed. Closure requires the task's own
`lifecycle.disposition` record, which this workflow is the only writer of.

## Invocation ownership

Human-invoked only, using one adapter-native form:

```text
<native-approve> --task <task-id>
```

## Inputs

`--task <task-id>` is required. No other requester input is accepted as an implicit
approval, abandonment, or free-form mutation — every disposition requires the explicit
four-way choice below.

## Usage

```text
<native-approve> --task <task-id>
<native-approve> --help
```

## Preconditions

Poimen setup is complete; the current agent is enabled; the named task's manifest exists
and is readable; no other workflow is running. A missing manifest is BLOCKED.

## Required context

Load only the named task's `manifest.yaml`, its `review.md` findings, this workflow, and
`{{paths.runtime}}/governance/lifecycle.md`. Do not bulk-load other tasks or sibling
repository state.

## Guardrail selection

No task guardrail selection is produced. The Core Guardrail Kernel remains binding
(PG-001, PG-003, PG-004, PG-005, PG-007, PG-012, PG-013).

## Allowed reads

The named task's `manifest.yaml`, `review.md`, `testing.md`, and `implementation.md` —
read-only, to compute eligibility and display the summary.

## Allowed writes

`manifest.yaml` only, and only the `lifecycle.disposition` block and (approve only)
`approvals.human_review`. No other task artifact is written. No file is deleted. No
branch, worktree, stash, reset, or clean operation is ever performed — the abandon code
path in `src/lifecycle/task-closure.ts` (`applyAbandon`) contains no git or destructive fs
call, and `tests/lifecycle/task-closure.test.ts` asserts this directly.

## Prohibited actions

Deploy, merge, push, delete a branch or worktree, delete any evidence or artifact,
auto-select a disposition, default-select any of the four choices, accept an AI identity
as `decided_by`, mark `approvals.human_review` as anything but its existing gate outcome
when abandoning, or treat "Other" as closing the task.

## Approval gate — the four-way disposition menu

Present exactly these four choices through the active agent's native structured choice
UI, **with no default selection** — this is a deliberate, documented deviation from
AGENTS.md's usual "Yes recommended and selected by default" binary-question rule, because
this is a 4-way menu whose consequences (approval, abandonment) are irreversible:

1. **Stop and wait** — no mutation at all. Always enabled.
2. **Approve `<task-id>`** — only enabled when every eligibility condition below holds;
   otherwise shown disabled with the exact unmet reason(s), never silently omitted.
3. **Abandon `<task-id>`** — enabled whenever the task has no existing disposition, from
   any non-terminal phase, not only `human-review`.
4. **Other** — free-form note capture only; never mutates any closure state.

If no structured choice UI exists, show a numbered four-option menu; an empty response is
treated as choice 1 (Stop and wait) — never as Approve or Abandon, since neither ever
receives a default.

### Recording the choice (agent-session closure, D-093)

When the human picks Approve or Abandon in this menu, record it yourself immediately; never ask
the human to go and run a command. Use the CLI, which applies the eligibility and mutation rules
below exactly once and validates the manifest; never hand-edit the closure fields:

```text
poimen approve --task <task-id> (--approve | --abandon) --agent-session --decided-by "<human's name>" --source-reference "<agent> session: <choice>" [--reason "<human's words>"]
```

`--decided-by` is the human's own name (`git config user.name`; ask once if empty), never an AI
identity. Use `--agent-session` only for a choice the human made in this session's choice UI.
The record carries `channel: agent-session`. Then show the closure in one line and, if this
workflow was reached from a new Requirements request, continue that request
(`{{paths.runtime}}/governance/engineer-experience.md`, section 3).

### Approve eligibility (all required; computed by `checkApproveEligibility`)

- `lifecycle.current_phase == "human-review"`.
- `approvals.human_review.status == "pending"`.
- `phases.testing` is `passed` or `conditionally-passed` (not merely `pending`).
- `phases.ai_review` is `passed` or `conditionally-passed`.
- No unresolved `BLOCKED` review finding (the vocabulary defined in
  `{{paths.runtime}}/workflows/reviewer.md` and `{{paths.runtime}}/schemas/worker-result.schema.json`
  — `PASS | WARN | BLOCKED`; this workflow invents no separate vocabulary).
- No existing `lifecycle.disposition` (a task closes exactly once).
- Any mandatory `HUMAN_ONLY` acknowledgement item: no such concept currently exists
  anywhere in the schema or templates beyond ordinary human approval records; this is
  treated as a documented no-op until a future change introduces one — it is not invented
  here.

On Approve: persist `approvals.human_review` as `approved` with a real `decided_by`
(rejecting any AI-identity sentinel), `decided_at`, and `source_reference`; append the
prior approval record to its `history`. Set `lifecycle.disposition.state: approved` with
its own `decided_by`/`decided_at`/`source_reference`/`reason`/`history` (prior disposition
state appended to `history`, even though it is always `none` at this point). Set
`lifecycle.current_phase: done`. This is the sole action that allows a subsequent
Requirements invocation to treat the task as terminal.

### Abandon eligibility (required; computed by `checkAbandonEligibility`)

- No existing `lifecycle.disposition` (idempotent — a task cannot be abandoned twice, nor
  abandoned after being approved).

Abandon deliberately does **not** require `human-review`/testing/review completeness —
a task may be abandoned earlier in its lifecycle.

On Abandon: set `lifecycle.disposition.state: abandoned` with its own
`decided_by`/`decided_at`/`source_reference`/`reason`/`history`, and
`lifecycle.current_phase: done`. `approvals.human_review` is left exactly as it was
(usually still `pending`) — abandonment is never recorded as if the human-review gate had
been decided on the merits, since it was not. All artifacts, evidence, branches, and
worktrees are preserved untouched; nothing is deleted. A subsequent Requirements
invocation may proceed once this task is terminal.

### Other

Captures a free-form note only (for example, into the task's history as an
`decided_by`-free entry, or surfaced back to the requester) and performs no mutation of
`lifecycle.disposition` or `approvals.human_review`. It never closes the task.

## Artifact ownership

Owns the `lifecycle.disposition` block and, on approve only, the final
`approvals.human_review` decision, in the named task's `manifest.yaml`. It creates no new
artifact file.

## Exit criteria

Exactly one task was resolved; the four-way choice was presented with no default
selection and an honest per-choice enabled/disabled reason; the selected disposition (if
any) was persisted exactly once with genuine human metadata; no artifact, branch, or
worktree was touched by Abandon; a subsequent Requirements invocation is unblocked once
the task is terminal.

## Stop condition

Stop immediately after Stop and wait, after Other's note capture, or after a persisted
Approve/Abandon, unless this closure was offered while starting a new Requirements request: then
continue that request in the same invocation, as `engineer-experience.md` section 3 defines.

## Failure behavior

Report BLOCKED with the exact failed precondition (missing manifest, disposition already
set, ineligible choice attempted) or the exact unmet eligibility reason list. Never claim
a disposition was persisted unless the manifest write succeeded.
