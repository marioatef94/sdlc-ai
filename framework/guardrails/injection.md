---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Runtime Guardrail Injection

Injection turns the recorded guardrail selection (references — see `selection.md`)
into the resolved rule text an execution actually operates under, and delivers to each
worker only the subset it requires.

## Pipeline

Executed at the start of every explicit lifecycle execution:

1. **Select categories** — per `selection.md` (kernel always included).
2. **Filter rules** — within selected categories, by the selection inputs; kernel
   rules are never filtered.
3. **Merge project rules** — from `{{paths.project}}/guardrails.md`.
4. **Merge profile rules** — from each enabled profile's `guardrails.md`
   (each profile rule carries a `Category:` tag mapping it onto one canonical
   category; profiles never invent new category ids).
5. **Validate core kernel** — every rule in `guardrails/core.yaml` must be present in
   the merged set; a missing kernel rule is a blocking failure, reported to the human.
6. **Inject effective guardrails** — the resolved set becomes the execution's
   operating rules; the phase records the reference snapshot in the task manifest and
   the machine-local expansion location in the runtime record.

## Where expanded guardrails live

The expanded (resolved-text) Effective Guardrail Set is **machine-local and
task-scoped**:

- Location: `{{paths.local}}/tasks/<id>/effective-guardrails.yaml`.
- It is never committed (the local tier is gitignored), never copied into task
  artifacts, and never edited by hand — it is regenerated from references at each
  explicit execution.
- The committed audit trail is the reference block in
  `{{paths.project}}/tasks/<id>/manifest.yaml` plus
  `catalog_hash_at_execution` in the machine-local runtime record
  (`{{paths.local}}/tasks/<id>/runtime.yaml`), which together identify exactly which
  rules were in force without duplicating their bodies.

## Workers receive only what they require

Workers never load the guardrail catalog, category files, or the full effective set.
The invoking phase places the subset of resolved rules a worker requires into that
worker's context envelope (`selected_guardrails` — see
`governance/worker-envelope.md`). The subset:

- always includes every kernel rule relevant to an autonomous execution boundary
  (at minimum: PG-003, PG-004, PG-005, PG-007, PG-008, PG-014, plus any kernel rule
  touching the worker's allowed operations);
- includes category/profile/project rules matching the worker's allowed operation
  categories and write boundary;
- is recorded in the envelope by rule id **with** resolved text (the envelope is
  machine-local, so this is the one deliberate expansion point outside
  `effective-guardrails.yaml`).

## Honesty rules

- Injection distributes **rules**, not enforcement. Actual enforcement remains where
  it really exists (agent permission rules, hooks, CI, platform) and is documented in
  `{{paths.project}}/guardrails.md` — never claimed by the injection pipeline
  (PG-017).
- A failed injection (missing category file, kernel validation failure, hash mismatch
  against the recorded selection) stops the execution and is reported to the human;
  execution never proceeds on a partial guardrail set.
