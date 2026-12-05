# Testing & Evidence: <task-id>

<!-- Phase 7 artifact. Role: test-engineer. Evidence rules:
     {{paths.runtime}}/governance/evidence-policy.md. Raw output →
     {{paths.local}}/tasks/<task-id>/raw/. Mandatory sections marked (M). -->

## Test matrix (M)

| # | Scenario | Traces to (Rn) | Classification | Status | Evidence |
|---|---|---|---|---|---|

<!-- Classification: AUTOMATABLE_NOW | AUTOMATABLE_WITH_SETUP | PARTIALLY_AUTOMATABLE |
     HUMAN_ONLY | NOT_APPLICABLE
     Status: EXECUTED-PASS | EXECUTED-FAIL | INSPECTED | PROPOSED | UNAVAILABLE
     Never report INSPECTED/PROPOSED work as executed (PG-004). -->

## Durable-test reconciliation (M)

<!-- Compare Plan's add/update/remove/none decisions to Implementation's actual test diff.
     Testing does not author or rewrite durable project tests. Missing required coverage
     is an evidence gap and return to Implementation. -->

| Scenario / behavior | Planned action | Implementation artifact/change | Reconciliation | Trace |
|---|---|---|---|---|

## Executed commands (M — may be empty only if nothing was executable)

| Command | Result | Key output (curated) | Raw log |
|---|---|---|---|

## Native project runner execution (M)

<!-- Native runner output is authoritative for durable project tests. Reading/replaying a
     test through a browser integration is not native execution. -->

| Runner | Command | Test artifacts/scenarios | Status | Native report / raw evidence |
|---|---|---|---|---|

## QA-provided test cases (if any)

<!-- Normalized: scenario / preconditions / steps / expected → classified in the matrix. -->

## Browser / external integration evidence (only when the matrix requires it)

<!-- Curated supplemental evidence from integration-agent. Configuration/provider
     availability alone does not invoke it and does not prove a native test passed. -->

## Diagnosed issues (M — may be "none")

<!-- Execution status stays separate from diagnosis and severity.
     Failure: NONE | PRODUCT_DEFECT | TEST_DEFECT | ENVIRONMENT_FAILURE |
     AUTH_SETUP_FAILURE | FLAKY | UNKNOWN
     Severity: low | medium | high | critical | none. EXECUTED-FAIL never maps
     automatically to critical. -->

| Issue | Test cases | Execution status | Failure classification | Severity | Evidence / summary |
|---|---|---|---|---|---|

## Blast-radius regression coverage (M)

<!-- Map every planned dimension to evidence: focused (low), bounded related-flow
     (medium), expanded cross-boundary (high/critical). No invented percentages.
     Material UNAVAILABLE evidence remains visible to Review. -->

| Dimension | Planned classification | Regression evidence | Status | Gap / limitation |
|---|---|---|---|---|

## Coverage of acceptance criteria (M)

<!-- Every requirement: evidenced, or an honest gap with classification. -->

## Knowledge reconciliation check (M when repository_knowledge_impact.required)

<!-- Verify implementation.md's knowledge_reconciliation: required documents updated,
     updated content matches implemented behavior, planned vs. actual agree, no
     task-specific or speculative content leaked into stable knowledge. A missing
     required update is an honest gap here, not a silent pass. -->

## Human-only validation required (M — may be "none")

<!-- Explicit checklist for the human reviewer, with instructions. -->

## Limitations (M — may be "none")

<!-- What could not be validated and why (no credentials, env-only behavior, etc.). -->

## Local dashboard artifacts (M)

- Normalized JSON: `{{paths.local}}/tasks/<task-id>/reports/testing-results.json`
- Schema validation: EXECUTED-PASS | EXECUTED-FAIL | UNAVAILABLE
- HTML dashboard: `{{paths.local}}/tasks/<task-id>/reports/testing-report.html`
- Renderer: `{{paths.runtime}}/reporting/render-testing-report.mjs`
- Generation status: EXECUTED-PASS | EXECUTED-FAIL | UNAVAILABLE

<!-- Renderer failure is an evidence/reporting gap. Never hand-author a replacement and
     call it the canonical Poimen dashboard. -->

## Phase transition (M)

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md. Next phase: review. -->
