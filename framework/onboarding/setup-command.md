---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: on-demand
---

# Setup command

## Interactive navigation

Every editable setup step uses the shared hint `Esc back · Ctrl+C cancel` (with readable
ASCII fallback). Escape returns one logical step, including from review/apply to the last
configurable section. First-step Escape asks whether to cancel the whole journey. Ctrl+C
cancels immediately. Back never applies a plan, restores prior values as defaults, and
discards dependent downstream answers when an upstream selection changes.

`poimen setup` owns first-time deterministic configuration. It collects:

- Framework namespace and brand identity.
- Workspace ID and role.
- Control repo ID and display name.
- One or more locally detected and available AI coding agents. Unavailable catalog
  adapters are summarized but never shown as checkbox choices; an empty submission is
  rejected inline.
- Registered repo ID, saved display name, type, local binding, and approved knowledge
  placement policy.

The journey is:

```text
[1/6] Namespace
[2/6] Workspace
[3/6] AI coding agents
[4/6] Repos
[5/6] Integrations
[6/6] Review and apply
```

Each stage follows context → current state → required decisions → preview → confirmation
→ result → recommended next step. Setup states exactly: `No source code will be analyzed
during setup.` Integrations are optional and may be skipped without blocking setup.
Setup loads trusted permission/fallback defaults and may map existing non-secret native
connection names per enabled agent. It never asks a human to declare connected,
authenticated, available, or verified state.

No file is written before the default-No apply confirmation. Cancellation writes nothing.
The review separates tracked changes from machine-local bindings and states explicitly that
setup will not analyze source, generate business or technical knowledge, start a lifecycle
phase, store credentials, install integrations, authenticate, or mutate native MCP/agent
configuration.

After post-write validation, setup renders the adapter-native Poimen init handoff. It never
launches an agent or performs semantic analysis.
