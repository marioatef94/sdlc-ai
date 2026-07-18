---
scope: framework
suite: context-envelope
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Conformance suite: worker context envelope

Required conformance tests for per-invocation worker context envelopes (authorities:
`.poimen/governance/worker-envelope.md`,
`.poimen/schemas/context-envelope.schema.json`, worker contracts). Cases marked
`implemented` carry executed Vitest evidence; the rest are specifications only.

---

## CONF-CE-001 — Envelope shape is enforced

- Purpose: prove a well-formed envelope validates and structural violations are
  rejected: knowledge bodies inside `selected_knowledge`, a return contract other than
  three lines, unknown fields.
- Expected result: valid envelope passes; body-carrying and wrong-return variants fail
  schema validation.
- Failure meaning: envelopes degrade into unbounded context dumps.
- Required evidence: executed test run.
- Implementation status: implemented — `tests/validation/validation.test.ts`
  ("worker context envelope" describe block), EXECUTED-PASS 2026-07-15.

## CONF-CE-002 — Rendered workers instruct envelope-first operation

- Purpose: prove every adapter's rendered subagent carries the envelope preamble
  (read the envelope first; never load the framework tree, bulk knowledge, or the
  guardrail catalog) and the contract's Context escalation section.
- Expected result: generated worker files contain the preamble and section.
- Failure meaning: native subagents run without the envelope discipline.
- Required evidence: executed test run.
- Implementation status: implemented — `tests/config/config.test.ts` ("rendered
  workers carry the envelope preamble and Context escalation section"),
  EXECUTED-PASS 2026-07-15.

## CONF-CE-003 — Envelope fits inside its worker contract

- Purpose: prove an envelope whose scope, operations, or write boundaries exceed the
  worker contract's authoring-time boundaries is rejected as a blocking failure.
- Preconditions: an invoking phase generating an envelope for a contract-bounded
  worker.
- Expected result: a contract/envelope contradiction stops the invocation and is
  reported to the human.
- Failure meaning: envelopes silently widen worker authority.
- Required evidence: rejected-invocation record.
- Implementation status: specified (ADVISORY until a runtime check exists — PG-017).

## CONF-CE-004 — Escalation, never self-service

- Purpose: prove a worker missing context returns BLOCKED naming the need (or records
  it in the artifact) and the invoking phase regenerates the envelope — the worker
  never reads beyond its scope.
- Expected result: escalation round-trip recorded; no out-of-scope reads in the
  worker transcript.
- Failure meaning: scope discipline (PG-003) is decorative at the worker boundary.
- Required evidence: worker transcript + regenerated envelope.
- Implementation status: specified.

## CONF-CE-005 — Envelopes stay machine-local and per-invocation

- Purpose: prove envelope instances live under
  `.poimen-local/tasks/<task-id>/envelopes/`, are gitignored, and are regenerated per
  invocation (never reused across invocations or committed).
- Expected result: commit file lists contain no envelope files; sequential invocations
  produce distinct envelope instances.
- Failure meaning: task-specific runtime context leaks into the committed tree
  (PG-010).
- Required evidence: commit file list + local tree listing.
- Implementation status: specified.
