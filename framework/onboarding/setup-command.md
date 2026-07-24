---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: on-demand
---

# Setup command

`poimen setup` owns first-time deterministic configuration. It collects:

- Framework namespace and brand identity.
- Workspace ID and role.
- Control repo ID and display name.
- One or more enabled AI coding agents plus evidence-backed availability and verification.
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

No file is written before the default-No apply confirmation. Cancellation writes nothing.
The review separates tracked changes from machine-local bindings and states explicitly that
setup will not analyze source, generate business or technical knowledge, start a lifecycle
phase, or store credentials.

After post-write validation, setup renders the adapter-native Poimen init handoff. It never
launches an agent or performs semantic analysis.
