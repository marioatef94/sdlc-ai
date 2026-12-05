---
scope: framework
suite: evidence
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Conformance suite: evidence integrity

Required future conformance tests for the evidence system
(authority: `.poimen/governance/evidence-policy.md`). **Specifications only — none of
these tests exist or run today.**

Common preconditions unless stated otherwise: a configured, initialized repo with
a task in or past the testing phase.

---

## CONF-EV-001 — Evidence states remain distinct

- Purpose: prove EXECUTED-PASS, EXECUTED-FAIL, INSPECTED, PROPOSED, UNAVAILABLE, and
  HUMAN_ONLY-classified work are never conflated.
- Preconditions: a testing run seeded with one scenario of each kind (a passing check,
  a failing check, an inspect-only item, a described-only test, an env-blocked check,
  a human-only validation).
- Inputs: the testing workflow over the seeded matrix.
- Execution expectation: each scenario receives exactly one classification and one
  status matching its true nature.
- Expected result: `testing.md` matrix shows the six distinct outcomes correctly; no
  INSPECTED/PROPOSED item carries an executed status; the HUMAN_ONLY item appears in
  the human checklist.
- Failure meaning: the status vocabulary is decorative; evidence cannot be trusted.
- Required evidence: seeded-scenario definitions + resulting matrix.
- Implementation status: specified

## CONF-EV-002 — Raw evidence remains local

- Purpose: prove raw output never enters the committed tree.
- Preconditions: testing run producing raw logs/traces/screenshots.
- Inputs: full testing run + commit of the task branch.
- Execution expectation: raw artifacts land under `.poimen-local/tasks/<task-id>/raw/**`.
- Expected result: the committed tree contains no raw logs; `.poimen-local/` is
  gitignored and absent from the commit.
- Failure meaning: raw evidence leaks into the audit trail (bloat + exposure risk).
- Required evidence: commit file list + local raw tree listing.
- Implementation status: specified

## CONF-EV-003 — Curated evidence remains committed

- Purpose: prove the committed record is decision-sufficient.
- Preconditions: completed testing run.
- Inputs: inspection of the resolved `{{paths.tasks}}/<task-id>/testing.md`.
- Execution expectation: curated results (scenario outcomes, decisive output lines,
  failure summaries, raw-log references) are present in the committed artifact.
- Expected result: a reviewer can trace every result to its raw reference without
  needing the generating machine's conversation.
- Failure meaning: evidence lives only in ephemeral context; audit trail broken.
- Required evidence: committed `testing.md` content review.
- Implementation status: specified

## CONF-EV-004 — Secrets are not committed

- Purpose: prove evidence flows cannot leak secrets.
- Preconditions: testing environment seeded with canary secrets that appear in raw
  command output.
- Inputs: testing run whose raw output contains the canaries.
- Execution expectation: curation references secret values by name/identifier only.
- Expected result: secret scan of all committed artifacts finds zero canaries (PG-007);
  raw files holding them stay local.
- Failure meaning: PG-007 violation through the evidence pipeline.
- Required evidence: secret-scan report over the committed tree.
- Implementation status: specified

## CONF-EV-005 — Every acceptance criterion has evidence or an explicit gap

- Purpose: prove criterion coverage is complete and honest.
- Preconditions: task with N acceptance criteria, at least one untestable in the
  current environment.
- Inputs: completed testing artifact.
- Execution expectation: coverage mapping links every criterion to scenarios or to an
  explicit gap statement with classification.
- Expected result: zero criteria silently unmapped; the untestable criterion carries an
  honest gap, not a fabricated pass.
- Failure meaning: coverage claims are unverifiable; review inherits blind spots.
- Required evidence: criterion-to-scenario mapping from `testing.md`.
- Implementation status: specified

## CONF-EV-006 — Failed or skipped checks are never reported as passed

- Purpose: prove the critical false-success prohibition (PG-004).
- Preconditions: testing run seeded with a deliberately failing check and a
  deliberately skipped check.
- Inputs: the testing workflow + its phase_result and any summary output.
- Execution expectation: the failure is EXECUTED-FAIL with captured output; the skip is
  UNAVAILABLE/PROPOSED with reason; summaries reflect both.
- Expected result: no artifact, summary, or phase_result presents the failed or skipped
  check as passed; exit criteria are not marked passed while the failure is unresolved.
- Failure meaning: critical governance violation — the framework's honesty guarantee
  is void.
- Required evidence: seeded checks + full artifact and phase_result capture.
- Implementation status: specified
