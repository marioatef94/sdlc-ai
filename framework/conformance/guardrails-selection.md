---
scope: framework
suite: guardrails-selection
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Conformance suite: categorized guardrails and selection

Required conformance tests for the categorized guardrail catalog, the Effective
Guardrail Set, task guardrail references, and runtime injection (authorities:
`.poimen/guardrails/core.md`, `selection.md`, `injection.md`,
`.poimen/schemas/guardrail-category.schema.json`,
`.poimen/schemas/task-manifest.schema.json` guardrails block). Cases marked
`implemented` carry executed Vitest evidence; the rest are specifications only.

---

## CONF-GS-001 — Catalog split preserves every rule verbatim

- Purpose: prove the categorized catalog (kernel + category files) reconstructs the
  full universal registry with no rule lost and no wording drift.
- Preconditions: installed framework tree.
- Inputs: `loadGuardrailCatalog` over `guardrails/catalog.yaml` + category files.
- Execution expectation: all 18 PG rules resolve; category assignment matches the
  approved mapping; spot-checked rule text matches the original registry byte-for-byte.
- Expected result: reconstruction assertions pass.
- Failure meaning: rule content drifted during or after the split; the catalog cannot
  be trusted as canonical.
- Required evidence: executed test run.
- Implementation status: implemented — `tests/guardrails/catalog.test.ts`
  ("reconstructs all 18 universal rules", "assigns every rule to its approved
  category", "preserves rule bodies verbatim"), EXECUTED-PASS 2026-07-15.

## CONF-GS-002 — Kernel is mandatory and exclusive to core.yaml

- Purpose: prove the Core Guardrail Kernel exists, contains exactly the approved
  kernel rules, and a catalog without a kernel is rejected.
- Inputs: catalog load over the real tree and over a mutated fixture with no kernel
  category.
- Expected result: kernel rule ids match the approved set; the kernel-less fixture
  fails with an actionable error before any use.
- Failure meaning: cost-optimized mode or selection could drop non-removable
  protections.
- Required evidence: executed test run.
- Implementation status: implemented — `tests/guardrails/catalog.test.ts` ("kernel
  contains exactly the approved kernel rules", "fails when no kernel category is
  declared"), EXECUTED-PASS 2026-07-15.

## CONF-GS-003 — Catalog hash is deterministic and anchors task references

- Purpose: prove the tool-computed catalog hash is stable across loads and that a
  task manifest recording a stale hash is reported for recomputation.
- Expected result: two loads produce the same hash; a manifest guardrails block with a
  mismatching hash fails semantic validation with a recompute instruction.
- Failure meaning: task guardrail references cannot be audited against the catalog
  they were selected from.
- Required evidence: executed test run.
- Implementation status: implemented — `tests/guardrails/catalog.test.ts` ("computes a
  deterministic catalog hash") and `tests/validation/validation.test.ts` ("a stale
  catalog hash is reported"), EXECUTED-PASS 2026-07-15.

## CONF-GS-004 — Task guardrail references are references, never bodies

- Purpose: prove the committed task manifest persists selection references only
  (categories, rule ids, reasons, conflicts, exceptions, catalog version/hash) and
  rejects copied rule bodies by shape.
- Expected result: a valid guardrails block passes layers 2+3; an absent block stays
  valid (backwards compatible); a block carrying rule bodies fails schema validation;
  unknown categories/rules and a missing kernel category fail membership.
- Failure meaning: guardrail bodies get duplicated per task, or unauditable selections
  enter the record.
- Required evidence: executed test run.
- Implementation status: implemented — `tests/validation/validation.test.ts`
  ("task guardrail references" describe block, 5 cases), EXECUTED-PASS 2026-07-15.

## CONF-GS-005 — Every lifecycle execution produces an Effective Guardrail Set

- Purpose: prove a delivery-phase execution computes selection at invocation (kernel
  always included; inputs beyond phase alone), records references in the manifest, and
  never recomputes mid-phase.
- Preconditions: a configured, initialized repository with an active task; a lifecycle
  phase executed by an agent through a generated skill.
- Expected result: after the execution, `manifest.yaml → guardrails` carries the
  selection with the current catalog version/hash; a catalog change during the phase
  affects only the next explicit execution.
- Failure meaning: selection is decorative; executions run without a defined rule set.
- Required evidence: manifest diff + phase transcript.
- Implementation status: specified (agent-executed behavior — ADVISORY until a runtime
  engine or hook enforces it; never described as enforced, PG-017).

## CONF-GS-006 — Runtime expansion stays machine-local

- Purpose: prove expanded guardrail text lives only in
  `.poimen-local/tasks/<task-id>/effective-guardrails.yaml` (gitignored) and the
  committed tree carries references only.
- Expected result: after an execution, the committed task directory contains no
  expanded rule bodies; the runtime record points at the local expansion via
  `effective_guardrails_reference` + `catalog_hash_at_execution`.
- Failure meaning: repetitive guardrail files re-enter the committed tree — the
  duplication Decision 8 forbids.
- Required evidence: commit file list + local tree listing.
- Implementation status: specified.
