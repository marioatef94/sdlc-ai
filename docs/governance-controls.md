# Governance controls: what is enforced

Poimen separates controls the CLI enforces in code from controls that rely on the coding agent following instructions.

## How a human decision is recorded

`poimen approve` has two channels:

- **terminal**: a person runs the command in their own terminal and confirms interactively.
- **agent-session** (`--agent-session`): the person chose Approve or Abandon in their coding agent's choice menu, and the agent ran the command for them.

`poimen knowledge approve-adopted` (human approval of adopted documentation) uses the same two channels and the same AI-identity check. Over the agent-session channel it also needs the `--revision` the dry run showed, so the record covers exactly the documents the human reviewed.

The agent-session channel is **attestation, not authentication**. Poimen cannot independently verify that a human made the choice; it records the decision, the stated human identity, a source reference and the channel, so an audit can tell the channels apart. Poimen rejects known AI identities as the decider and never chooses Approve or Abandon itself: exactly one of `--approve` or `--abandon` must be passed, and the agent workflow only runs it after an explicit answer. Treat the record as evidence for review, not as proof of identity.

## Control classification

| Control | Class | Notes |
|---|---|---|
| Approval requires exactly one explicit `--approve` or `--abandon` | Technically enforced | CLI rejects anything else. |
| Approval eligibility (selected phases passed, no blocking findings, valid review verdict) | Partially enforced | The CLI checks the recorded task manifest at approval time; the manifest is written by the coding agent and is not authenticated, so Poimen cannot prove the selection was confirmed by a human. See the list below for exactly what is checked. |
| AI identity rejected as `decided_by` | Technically enforced | Known sentinel names only. A different non-human name is not detected. |
| Terminal approval inside a detected coding-agent session | Partially enforced | Blocked when the agent's environment markers are present; a user-supplied environment can hide them. |
| `agent-session` channel records a human choice | Advisory (attestation) | Relies on the agent asking first and reporting honestly. |
| Adopted-document approval covers exact content | Technically enforced | Each approval records the document's content hash. Status, validation and context resolution treat a changed, moved or deleted document as an unverified draft, and `knowledge adopt` drops the stale approval. |
| Auto Mode pause conditions | Partially enforced | State is validated by the CLI; the agent drives the loop. |
| Independent AI review by a separate worker | Advisory | Required by the workflow contracts; isolation depends on the agent runtime. Where the host's spawn tool cannot select the generated worker definition (Codex without `agent_type`), the worker contract is not applied and the child follows it only because the prepared message tells it to. |
| Model routing evidence | Partially enforced | Selection and request are recorded by Poimen; the model actually used is only recorded when the host exposes it. |
| No push, merge or publish by Poimen | Technically enforced for the CLI | Agents running with their own permissions can still do these; use the agent's permission controls. |

## What approval eligibility checks

`poimen approve --approve` reads the recorded task manifest and refuses when any of these fail:

- The task is in the human-review phase and `human_review.status` is `pending`; no earlier disposition exists.
- A recorded `workflow_selection` must satisfy the same rules as `poimen lifecycle select`: Requirements first, phases in lifecycle order, Tasks, Implementation and Testing only with their prerequisites, and a code change only with independent AI review and final human review. A hand-edited selection that narrows the lifecycle past those rules is refused.
- The selection `mode` matches `lifecycle.execution_mode`, and every selected phase except human review is recorded as `completed` and reads `passed`, `conditionally-passed` or `waived-by-human`. Plan also needs passed readiness validation. Omitted phases must read `skipped`.
- When independent AI review was selected, `review.md` must have a readable verdict that is not `BLOCKED` or `UNAVAILABLE`, and no review finding may be `BLOCKED`.
- Manifests without a recorded selection keep the original rule: Testing and AI review must have passed.

Not checked: who wrote the manifest, or whether the selection was confirmed by a human. Treat those as agent-workflow expectations.
