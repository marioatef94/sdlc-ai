---
scope: framework
capability: browser-testing
provider: playwright
status: draft
owner_role: engineering-governance-owner
load: skill
---

# Provider: playwright (browser-testing)

Maps the browser-testing capability onto Playwright. The project configuration or
agent adapter selects the transport: local Playwright installation, MCP, or API.
Whether the browser-testing capability is enabled is defined only in the project
configuration (`project.yaml → capabilities["browser-testing"].enabled`).

## Behavior when enabled

| Capability operation | Playwright mapping |
|---|---|
| Execute approved scenarios | Scripted navigation/actions per approved test matrix |
| Validate visible behavior | Locator assertions, accessibility-tree snapshots |
| Detect console errors | Console event capture (error/warn) |
| Detect network failures | Request/response capture, 4xx/5xx detection |
| Validate responsive behavior | Viewport presets (mobile/tablet/desktop) |
| Capture screenshots | Per-scenario screenshots to local raw evidence |

## Boundaries

- Local/dev/approved QA targets only; **no production execution by default**.
- No destructive flows, no real financial transactions, no real-PII form input.
- Evidence honesty per `.poimen/governance/evidence-policy.md` — a scenario that didn't
  run is PROPOSED or UNAVAILABLE, never implied as executed.
