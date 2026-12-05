---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Poimen Evidence Policy

Evidence integrity is non-negotiable: the review phase and the human decision depend on it.

## Status vocabulary (mandatory in testing artifacts)

| Status | Meaning |
|---|---|
| EXECUTED-PASS | The command/scenario actually ran and passed; output captured |
| EXECUTED-FAIL | It ran and failed; failure output captured |
| INSPECTED | Code/config was reviewed but nothing was executed |
| PROPOSED | A test is described but neither run nor written |
| UNAVAILABLE | Cannot run in this context (missing credentials/env); reason recorded |

**Never present INSPECTED or PROPOSED work as executed. Never claim success for a failed
or skipped check. A false success claim is a critical governance violation.**

## Scenario classifications

```
AUTOMATABLE_NOW | AUTOMATABLE_WITH_SETUP | PARTIALLY_AUTOMATABLE | HUMAN_ONLY | NOT_APPLICABLE
```

Every scenario in the test matrix carries exactly one classification and one status.

## Traceability

Every acceptance criterion maps to at least one scenario, or carries an explicit,
honest gap statement. HUMAN_ONLY items are listed with instructions for the human
reviewer — they are part of the evidence record, not an omission.

## Raw vs curated evidence

- **Curated** (in the resolved task root at `{{paths.tasks}}/<task-id>/testing.md`): scenario results,
  decisive output lines, failure summaries, raw-log references.
- **Raw** (never committed, in `{{paths.local}}/tasks/<task-id>/raw/`): full command
  output, logs, reports, screenshots.
- Never committed anywhere: secrets, environment values, tracker history dumps,
  repeated repo listings.

## Phase-scoped file-change evidence

File-change attribution is content-identity evidence captured against the phase-start
working tree, not a `git diff` against HEAD. Completed normalized path metadata belongs
in the machine-local task runtime record; raw contents and full diffs do not. A phase
review distinguishes actual phase mutations, untouched pre-existing dirty paths, and
unexpected/out-of-scope mutations. Capture failure is UNAVAILABLE/BLOCKED evidence, not
permission to guess or omit the Human Review section.

## Test integrity

- Never weaken, skip, delete, or restructure existing tests to make work pass.
- Durable repository tests are governed by `automated-test-lifecycle.md`: Plan decides
  `add | update | remove | none`, Implementation owns the approved test diff, and Testing
  executes/evaluates without silently authoring or rewriting durable tests.
- The project-native runner is authoritative for durable-test execution. Browser/MCP
  observation is supplemental integration evidence and never becomes native-runner PASS.
- Keep execution status, failure diagnosis, and product severity separate. Diagnosis uses
  `NONE | PRODUCT_DEFECT | TEST_DEFECT | ENVIRONMENT_FAILURE | AUTH_SETUP_FAILURE | FLAKY |
  UNKNOWN`; severity remains evidence-backed `low | medium | high | critical` or absent.
- Never modify application code merely to make a test pass; return product defects to
  Implementation and rerun Testing after correction.
- After any behavior-affecting change: rerun relevant testing, then rerun independent
  review, then return to human review.

## Normalized local reporting

Testing writes a schema-valid normalized result under
`{{paths.local}}/tasks/<task-id>/reports/testing-results.json`, then uses the canonical
self-contained renderer at `{{paths.runtime}}/reporting/render-testing-report.mjs` to
produce `testing-report.html`. Report generation never changes the curated authority in
`testing.md`; failure is recorded as an evidence/reporting gap. Raw logs and secret-bearing
state are referenced, never embedded in the report.
