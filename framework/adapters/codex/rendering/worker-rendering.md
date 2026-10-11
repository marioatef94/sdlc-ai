---
adapter: codex
renderer: worker-rendering
status: draft
---

Render `.codex/agents/<worker>.toml` from each neutral worker contract.
Concrete model IDs are never rendered; capability mappings stay local.

Configured model mappings omit fixed reasoning effort so invocation parameters cannot be shadowed. Zero mappings retain compatibility effort defaults. Only exact prior managed compatibility renders migrate automatically; modified native files remain conflicts. Parent invokes explicit native spawn_agent parameters from context resolve, then verifies actual native model metadata.

## Adapter-owned routing prerequisites

The context result returns `model_routing.native_dispatch` and an ignored local envelope. STOP semantic parent work for a configured route. Verify actual native tool/full-ID model support, version, nesting, managed-definition reload and non-secret forcing overrides, then call Codex `spawn_agent` or Claude `Agent` with exact parameters and bounded envelope. Await completion and validate STATUS / SUMMARY / DETAILS and artifacts. Parent alone owns lifecycle approvals/transitions and permanent knowledge. Independent validation/review requires its own isolated specialized worker.

Codex custom model/effort settings can shadow invocation arguments: materialize/reload neutral `.codex/agents` definitions first. Local profiles outside native discovery roots are not discoverable. Pass effort only when the actual host tool supports it. Claude version/full-ID/allowlist/nesting restrictions must be verified; forced subagent model settings block. Do not alter organization policy. Reusable definitions contain no concrete models. No shared fake runtime, implicit parent fallback or prompt-only model switch is permitted.
