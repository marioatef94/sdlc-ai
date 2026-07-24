---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: on-demand
---

# Config command

`poimen config` with no edit options displays the current configuration as workspace,
AI-coding-agent, and registered-repo tables. Saved display names are rendered verbatim.

Edits use the same setup-owned journey:

```text
collect -> validate -> review -> confirm -> apply -> validate
```

Multiple agents may be enabled. Availability and verification are machine facts. No
agent-selection precedence exists.

Config never scans source, generates semantic knowledge, starts a lifecycle phase, stores
credentials, or invokes an AI coding agent. On successful changes it renders only
adapter-declared native init commands.
