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

- Framework namespace and brand identity. New users first accept the recommended
  `poimen` default (Yes selected) or choose No before entering a custom namespace.
- Standalone identity for one Git repository, or workspace control-repo identity for a
  coordinated multi-repository project. Workspace-member mode remains compatibility-only
  and is not presented by normal first-run setup.
- Control repo ID and display name.
- One or more locally detected and available beta-release AI coding agents. Deferred
  catalog adapters remain declared and visible in reference/status commands but are not
  setup choices. An empty submission is rejected inline.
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
Before the journey, setup displays the resolved current-working-directory target repository.
Setup asks enabled adapters to report configured MCPs through their non-mutating discovery
mechanism, reports progress per agent, and presents one flat searchable multi-select.
Known catalog mappings may supply trusted classification and defaults; unknown MCPs remain
selectable as `unclassified` with manual-only activation and restrictive permissions.
Setup never asks for capability, provider, transport, URL, local path, authentication
method, or connection reference. If an MCP is missing, setup offers an adapter-native
configuration handoff, refresh, continue, or back; Poimen never configures it itself.

No file is written before the apply confirmation, which displays `(Y/n)` and defaults to
Yes when the user presses Enter. Cancellation writes nothing.
The review separates tracked changes from machine-local bindings and states explicitly that
setup will not analyze source, generate business or technical knowledge, start a lifecycle
phase, store credentials, install integrations, authenticate, or mutate native MCP/agent
configuration.

The review also distinguishes tracked/portable framework and project policy,
machine-local/Gitignored paths, model mappings, readiness and raw evidence, and selected
agent-native materializations. Examples are rendered from the active namespace. Credentials
are never stored.

Integration setup is intent-first: after a provider-neutral introduction, one flat
searchable declarative catalog is shown. Existing selections remain selected. Safe
catalog policy defaults are summarized before review; custom/unknown definitions stay
restrictive and external content remains untrusted. Selected integrations are persisted
with pending agent readiness. Setup performs no native discovery and discovery failure
warnings are never part of this journey.

After post-write validation, setup renders the adapter-native Poimen init handoff. It never
launches an agent or performs semantic analysis.
