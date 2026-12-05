---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: on-demand
---

# Status command

`poimen status` is the read-only orientation surface after setup and at any later
point. It derives readiness from persisted tracked configuration, machine-local
bindings and evidence, materialized adapters, repository knowledge, and active task
manifests. It never writes files, scans source, contacts an integration, invokes an AI
coding agent, or advances the lifecycle.

The display separates required blockers from optional enhancements. Missing model
mappings and integrations are optional unless a current phase explicitly requires
them. Agent availability is a local CLI check; native workflow execution and
agent-native integration verification are separate evidence.

The next action is state-derived and names its execution surface:

- Terminal actions repair configuration, agents, workspace registration, or local bindings.
- Workspace Knowledge is shown as one command per enabled agent, but the human runs exactly one for each
  repository. A workspace command always contains the real registered repository ID.
- Draft or partial knowledge may enter Requirements only with an explicit warning;
  invalid or conflicted knowledge must be repaired, and stale knowledge should be refreshed.
- Approved knowledge offers Manual Requirements first and explicit Auto Mode second.
- An active task takes precedence over onboarding and shows the current phase, mode,
  pause reason when present, and the native continuation or resume command.

Setup completion and `poimen config` reuse this readiness model in compact form. They
must not maintain independent next-step logic.
