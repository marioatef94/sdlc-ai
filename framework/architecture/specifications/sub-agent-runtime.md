---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 0.2.0
---

# Sub-agent runtime contract

Poimen owns logical worker contracts, routing policy, envelope/result schemas,
provider-neutral integration resolution, and supported native materialization. The
selected coding agent owns discovery, spawning, native permissions, execution, and its
ambient runtime. CLI contract validation never proves native isolation.

## Runtime chain

1. The catalog selects an active worker and phase-specific activation.
2. The parent resolves scope, writes, artifacts, guardrail hash, await/fallback policy,
   and—only for `integration-agent`—one verified integration binding.
3. A unique machine-local v2 envelope is validated before native invocation.
4. The native host discovers and runs a supported materialized worker definition.
5. The parent awaits when required, validates the local result and artifact evidence,
   then consumes its STATUS / SUMMARY / DETAILS projection.

Integration resolution is one integration, one purpose, and one bounded operation set.
Tracked configuration stores intent and permissions; local Poimen state stores only
non-secret connection references, readiness, mappings, and fingerprints; credentials
and server authentication remain solely in native secure configuration. A changed
provider, transport, reference, or tool mapping invalidates the fingerprint.

Support has three independent meanings: **declared** in a catalog, **materialized** as a
native definition, and **runtime-verified** by adapter/environment-specific executed
evidence. No one status implies another. Unsupported scoped integration execution blocks
or becomes human-required; it never inherits unrestricted parent MCP access.
