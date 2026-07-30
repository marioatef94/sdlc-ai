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

`poimen config --integration` opens action-based management for flat agent-reported MCP
discovery and project policy keyed by stable connection ID. Config never installs,
authenticates, enables, disables, or changes native MCP permissions. `--yes` may skip only
the reviewed Poimen file confirmation; it never broadens filesystem, integration, MCP, or
authentication authority.

The normal actions are deliberately separate:

- List discovered and selected MCPs.
- Select discovered MCPs in one flat searchable list, without a capability/provider hierarchy.
- Refresh discovery independently for every enabled adapter.
- Show one MCP connection and only the non-secret evidence actually proven.
- Edit Poimen project policy without changing native configuration.
- Verify availability only when adapter evidence supports it.
- Disable project use or remove only the Poimen project association.
- Hand off missing MCP configuration to an enabled native agent.
- Add custom provider/capability authors declarative catalog YAML and starter Markdown
  contracts under `{{paths.project}}/integrations/` as an advanced path, not the normal
  selection questionnaire.

When valid legacy capability-keyed configuration exists, management reads and displays it
without claiming discovery or availability. An explicit migration is previewed and
confirmation-gated; cancellation leaves both files unchanged. Migration preserves
non-secret references and stricter permissions, and ambiguous mappings remain pending
manual classification.

Every action follows collect → validate → preview → explicit confirmation → atomic apply →
persisted reread → schema/semantic/integrity validation → result. Dry-run and cancellation
write nothing. Success is printed only after persisted validation passes.

Multiple agents may be enabled. Availability and verification are machine facts. No
agent-selection precedence exists.

Config never scans source, generates semantic knowledge, starts a lifecycle phase, stores
credentials, or invokes an AI coding agent. On successful changes it renders only
adapter-declared native init commands.
