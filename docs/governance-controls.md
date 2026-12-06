# Governance controls: what is enforced

Poimen separates controls the CLI enforces in code from controls that rely on the coding agent following instructions.

## How a human decision is recorded

`poimen approve` has two channels:

- **terminal**: a person runs the command in their own terminal and confirms interactively.
- **agent-session** (`--agent-session`): the person chose Approve or Abandon in their coding agent's choice menu, and the agent ran the command for them.

The agent-session channel is **attestation, not authentication**. Poimen cannot independently verify that a human made the choice; it records the decision, the stated human identity, a source reference and the channel, so an audit can tell the channels apart. Poimen rejects known AI identities as the decider and never chooses Approve or Abandon itself: exactly one of `--approve` or `--abandon` must be passed, and the agent workflow only runs it after an explicit answer. Treat the record as evidence for review, not as proof of identity.

## Control classification

| Control | Class | Notes |
|---|---|---|
| Approval requires exactly one explicit `--approve` or `--abandon` | Technically enforced | CLI rejects anything else. |
| Approval eligibility (selected phases passed, no blocking findings, valid review verdict) | Technically enforced | Evaluated from the confirmed lifecycle selection at approval time. |
| AI identity rejected as `decided_by` | Technically enforced | Known sentinel names only. A different non-human name is not detected. |
| Terminal approval inside a detected coding-agent session | Partially enforced | Blocked when the agent's environment markers are present; a user-supplied environment can hide them. |
| `agent-session` channel records a human choice | Advisory (attestation) | Relies on the agent asking first and reporting honestly. |
| Auto Mode pause conditions | Partially enforced | State is validated by the CLI; the agent drives the loop. |
| Independent AI review by a separate worker | Advisory | Required by the workflow contracts; isolation depends on the agent runtime. |
| Model routing evidence | Partially enforced | Selection and request are recorded by Poimen; the model actually used is only recorded when the host exposes it. |
| No push, merge or publish by Poimen | Technically enforced for the CLI | Agents running with their own permissions can still do these; use the agent's permission controls. |
