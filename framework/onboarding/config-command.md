---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: on-demand
---

# Config command

`poimen config` is a read-only dashboard and displays the current configuration as workspace,
AI-coding-agent, model-mapping, registered-repo, and integration tables. Saved display
names are rendered verbatim. It presents current state before these management areas:
Workspace, AI coding agents, Model mappings, Repos, Integrations, and Verification.

`poimen config validate` checks persisted tracked/local configuration and references
without writing and supports deterministic `--json` output. Focused top-level `agent`,
`repo`, `integration`, `model`, and `profile` groups own post-setup changes. Existing beta
flags remain compatibility aliases routed through the same underlying services.

`poimen status` is the read-only orientation command. Setup completion and the config
dashboard reuse its state-derived readiness summary instead of maintaining separate
next-step rules.

Edits use the same safe journey and normal binary confirmation defaults to Yes:

```text
collect -> validate -> review -> confirm -> apply -> validate
```

From a workspace control repo, `poimen repo add` opens the focused interactive
repo-registration journey. It collects repo ID, display name, local Git path, repo type,
knowledge-placement policy, and enabled state. It rejects duplicate IDs, duplicate or
inaccessible paths, and unsupported values before showing the standard repo and
file-change tables. The complete preview must be confirmed before either the tracked
registry or machine-local binding is written.

Repo management appends to the existing configuration. It does not replace existing
registrations. The focused repository group is the primary public surface.

`poimen config --integration` remains a backward-compatible, unpromoted route to intent-first
integration management. `poimen integration list|add|enable|disable|remove|status` is the preferred
surface. Catalog listing and status read stored declarative intent/readiness only and
never execute native integration discovery. Native configuration, authentication, access
mechanism, and provider-specific diagnostics belong to the invoked AI coding agent.

`poimen repo list` is a read-only workspace-control command. `poimen repo add` and
The unpromoted compatibility alias `poimen config --manage-repos` invokes the same registration implementation.

Integration actions are deliberately separate:

- List/search declarative catalog entries and show project selection.
- Add intent with safe policy defaults and pending agent readiness.
- Show stored readiness without executing native discovery.
- Review the advanced-policy boundary without changing native configuration (the current
  `edit-policy` action is informational; interactive policy mutation is planned).
- Disable project use or remove only the Poimen project association.
- Hand native configuration and verification to each enabled agent independently.
- Advanced provider/capability authoring creates reusable catalog YAML and starter Markdown
  contracts under `{{paths.project}}/integrations/` as an advanced path, not the normal
  selection questionnaire.

Planned, not currently reachable from the CLI: project/per-agent capability-preference
editing, provider-replacement preview, human-confirmed project-only custom classification,
and the `project.capabilities` + local `integrations.bindings` migration composers. The
current `migrate-legacy` action only translates preserved `mcp_discovery` observations into
conservative connection readiness for already selected canonical connections. It never
promotes evidence to verified or removes legacy source blocks.

Every action follows collect → validate → preview → explicit confirmation → atomic apply →
persisted reread → schema/semantic/integrity validation → result. Dry-run and cancellation
write nothing. Success is printed only after persisted validation passes.

Multiple agents may be enabled. Availability and verification are machine facts. No
agent-selection precedence exists.

An AI coding agent is the installed tool that hosts Poimen workflows. A model is an
optional machine-local capability mapping used by that agent. `poimen model set` with no
arguments opens the focused interactive mapping journey; fully specified arguments remain
available for scripting. `poimen model route` (or `poimen route` → Models) manages several
prioritized routes per capability; see `{{paths.runtime}}/governance/routing.md`. Missing
mappings do not block native workflow execution.

Config never scans source, generates semantic knowledge, starts a lifecycle phase, stores
credentials, or invokes an AI coding agent. On successful changes it renders only
adapter-declared native workspace-knowledge commands.
