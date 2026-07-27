---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: on-demand
---

# Config command

`poimen config` with no edit options displays the current configuration as workspace,
AI-coding-agent, model-mapping, registered-repo, and integration tables. Saved display
names are rendered verbatim. It presents current state before these management areas:
Workspace, AI coding agents, Model mappings, Repos, Integrations, and Verification.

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

`poimen config --integration` opens action-based management for provider-neutral capability policy and
records non-secret native connection/verification facts. Config never installs,
authenticates, enables, disables, or changes native MCP permissions. `--yes` may skip only
the reviewed Poimen file confirmation; it never broadens filesystem, integration, MCP, or
authentication authority.

Multiple agents may be enabled. Availability and verification are machine facts. No
agent-selection precedence exists.

Config never scans source, generates semantic knowledge, starts a lifecycle phase, stores
credentials, or invokes an AI coding agent. On successful changes it renders only
adapter-declared native init commands.
