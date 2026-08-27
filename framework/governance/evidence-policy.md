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
- Never modify application code merely to make a test pass (fix the defect, not the signal).
- After any behavior-affecting change: rerun relevant testing, then rerun independent
  review, then return to human review.
