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

From a workspace control repo, `poimen config --manage-repos` opens the interactive
repo-registration journey. It collects repo ID, display name, local Git path, repo type,
knowledge-placement policy, and enabled state. It rejects duplicate IDs, duplicate or
inaccessible paths, and unsupported values before showing the standard repo and
file-change tables. The complete preview must be confirmed before either the tracked
registry or machine-local binding is written.

Repo management appends to the existing configuration. It does not replace existing
registrations or introduce another CLI command.

Multiple agents may be enabled. Availability and verification are machine facts. No
agent-selection precedence exists.

Config never scans source, generates semantic knowledge, starts a lifecycle phase, stores
credentials, or invokes an AI coding agent. On successful changes it renders only
adapter-declared native init commands.
