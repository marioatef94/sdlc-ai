---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Durable automated-test lifecycle

This is the canonical, provider- and technology-neutral ownership contract for durable
project tests. A durable test is a repository artifact executed by the adopting project's
native test infrastructure: for example Playwright Test, Cypress, Jest, Vitest, JUnit,
pytest, a Selenium-backed suite, or another project-native runner.

Browser or external integrations provide a different evidence layer. They may observe,
interact with, or investigate an application, but they do not prove that a repository test
file ran. The distinction is mandatory throughout the lifecycle.

## Lifecycle ownership

| Phase | Durable-test responsibility |
|---|---|
| Requirements | Define expected behavior, acceptance criteria, bug-regression expectations, and no-regression constraints. |
| Analysis | Discover existing test infrastructure, native commands, relevant durable tests, coverage, fixtures, configuration, and gaps. |
| Plan | For every materially changed behavior, decide `add | update | remove | none`, with requirement and blast-radius traceability. |
| Implementation | Create, update, or remove the approved durable project test artifacts and record the actual test diff. |
| Testing | Reconcile the Plan decision with the Implementation test diff; execute and evaluate through native runners; do not author or rewrite durable tests. |
| Review | Verify Plan decision = Implementation test diff = native execution evidence, then leave final authority to Human Review. |

## Plan decision vocabulary

- `add` — a new durable regression scenario is required.
- `update` — approved expected behavior changed, or an existing test is demonstrably
  defective, and the durable test must change.
- `remove` — covered behavior was removed/superseded, approved architecture or contract
  change makes it irrelevant, or stronger equivalent coverage demonstrably replaces it.
- `none` — no durable test artifact changes, with an evidence-backed reason.

Every `add | update | remove` decision traces to an approved requirement, bug-regression
requirement, contract change, blast-radius regression requirement, or evidence-backed
defective-test correction. “The current implementation behaves differently” is never a
valid reason to change a test expectation.

## Implementation record

For each planned decision, Implementation records the test artifact, scenario, planned
action, requirement/Plan trace, and actual change. Tests must not be weakened merely to
make the implementation pass. An expectation may change only because approved expected
behavior changed or the test is demonstrably defective. Test deletion requires one of the
`remove` rationales above.

## Testing is an evidence phase

Testing must not silently create, delete, or rewrite durable repository test files. If
required coverage is missing, record an evidence gap and return to Implementation; after
correction, run Testing again. Machine-local evidence helpers may be created under the
local task tree when necessary, but they are not durable project regression tests.

The authoritative path for durable-test evidence is:

```text
project test files
  -> project-native test runner
  -> native output/report
  -> evidence-runner
  -> testing.md + local normalized/reporting artifacts
```

The project determines the command (`npm test`, `npx playwright test`, `pytest`, `mvn
test`, `gradle test`, `dotnet test`, or equivalent). A native test is never labeled
`EXECUTED-PASS` unless that native runner actually executed it successfully.

## Supplemental integration evidence

Browser and other integrations run through `integration-agent` only when an approved test
matrix requires distinct evidence. A browser integration may navigate, interact, inspect
visible state, console/network behavior, responsiveness, and screenshots, or investigate
a native-runner failure. Replaying the apparent steps from a test file through an
integration is not native execution and must not be labeled as the native test passing.
Provider availability alone never activates an integration.

## Failure diagnosis and severity

Execution status and diagnosis are separate. Executed failures may be diagnosed as exactly:

```text
NONE | PRODUCT_DEFECT | TEST_DEFECT | ENVIRONMENT_FAILURE |
AUTH_SETUP_FAILURE | FLAKY | UNKNOWN
```

`NONE` is used when no failure exists. Diagnosis never changes the captured execution
status. Severity is separately based on evidence-backed impact and blast radius using
`low | medium | high | critical`, or absent when no product severity applies. An
environment failure can therefore have no product severity; `EXECUTED-FAIL` never maps
automatically to `critical`.

## Blast-radius regression evidence

Testing maps the Plan's assessed dimensions to evidence without invented percentages:

- low: focused regression around the affected behavior;
- medium: bounded related-flow regression;
- high/critical: expanded cross-boundary regression evidence.

Material `UNAVAILABLE` evidence for a high/critical dimension remains visible in
`testing.md`, the normalized result, Review, and Human Review.

## Evidence layers and reporting

- Curated authority: `{{paths.tasks}}/<task-id>/testing.md`.
- Raw local evidence: `{{paths.local}}/tasks/<task-id>/raw/**`.
- Normalized local result: `{{paths.local}}/tasks/<task-id>/reports/testing-results.json`.
- Deterministic local dashboard: `{{paths.local}}/tasks/<task-id>/reports/testing-report.html`.

The JSON must validate against
`{{paths.runtime}}/schemas/testing-report.schema.json` before the canonical renderer at
`{{paths.runtime}}/reporting/render-testing-report.mjs` writes HTML. Raw evidence and
reports are machine-local and are not committed by default. Report-generation failure is
an evidence/reporting gap; a hand-authored replacement is not the canonical dashboard.

