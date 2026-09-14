---
scope: framework
capability: browser-testing
provider: playwright
status: draft
owner_role: engineering-governance-owner
load: skill
---

# Provider: playwright (browser-testing)

Maps the browser-testing capability onto Playwright browser integration evidence. The
project configuration or agent adapter describes supported mechanisms such as MCP; the
active agent resolves its native access without Poimen selecting or installing transport.
Whether the browser-testing capability is enabled is defined only in the project
configuration (`project.yaml → capabilities["browser-testing"].enabled`).
Enablement or availability alone does not invoke it; the approved Testing matrix does.

## Native Playwright Test boundary

**Playwright Test** is durable project infrastructure: `@playwright/test`, `*.spec.ts`,
`playwright.config.*`, fixtures, storage state, reporters, projects, and retries. It is
executed only by the project's native Playwright Test command (for example `npx playwright
test`) through `evidence-runner`. Only that execution can support a native Playwright Test
`EXECUTED-PASS` claim.

**Playwright MCP** is separate browser/integration evidence routed through
`integration-agent -> browser-testing -> playwright`. It may navigate, interact, inspect
visible state, console/network failures, responsiveness, screenshots, and investigate a
native Playwright Test failure. Reading a spec and replaying its apparent steps through MCP
does not execute the spec and must never be labeled “Playwright Test passed.”

Poimen does not require a project using Playwright MCP to install Playwright Test. Plan
decides durable-test needs from the project's own testing strategy; Playwright remains one
optional provider and is not a Poimen dependency.

## Behavior when enabled

| Capability operation | Playwright mapping |
|---|---|
| Execute approved browser evidence scenarios | Scripted navigation/actions per approved test matrix |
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
- Authentication state, cookies, tokens, screenshots, and traces stay local; curated
  artifacts contain references only.
