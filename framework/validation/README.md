---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Poimen Validation Model — three layers

Poimen conformance is proven by three cumulative validation layers. Passing a lower
layer never implies passing a higher one; **JSON Schema validity alone does not prove
Poimen conformance.** The framework source ships these schemas and contracts as
specifications; the **Poimen CLI implements this model** — it performs Layer 1 (syntax),
Layer 2 (JSON Schema), and Layer 3 (semantic/reference) validation during `poimen config`
and agent-native initialization, failing before any write on violation. The generated project runtime
does not itself ship or execute a validator; a standalone conformance harness remains
future work.

## Layer 1 — Syntax validation

The document is well-formed:

- YAML parses
- JSON parses
- Markdown frontmatter parses

## Layer 2 — JSON Schema validation

The document has the right shape (schemas: `{{paths.runtime}}/schemas/*.schema.json`,
JSON Schema Draft 2020-12):

- field types
- required properties
- allowed enum values
- conditional approval rules (e.g. an approved record requires approver, timestamp,
  and source reference)
- template structure (each reusable template validates against its schema)

Schema pattern checks on identifiers (e.g. `^[a-z][a-z0-9-]*$`) constrain **shape
only** — they never prove an identifier exists in a catalog.

## Layer 3 — Cross-document semantic validation

The document is consistent with the rest of the framework:

- catalog membership (`{{paths.runtime}}/validation/catalog-membership.yaml` — agents,
  capabilities, providers, profiles, local keys, model-mapping keys, task guardrail
  categories/rules against the categorized guardrail catalog)
- cross-file references (workflow → worker references; adapter → source contracts;
  guardrail catalog index → category files; canonical knowledge references from root index
  directly to repo-local feature metadata, plus legacy service-index compatibility)
- deterministic knowledge structure (`layout: repo-feature-oriented`, six supported
  categories including `data`, direct category children, required metadata, exact-once
  root references, coverage reasons/evidence, aggregate status, and no empty placeholders)
- ownership conflicts (core vs adapter output ownership must not overlap improperly)
- renderer/source resolution (every generated file's renderer and source contract
  resolve to existing framework files)
- tier boundaries (`.poimen/**` reusable only; no generated instances before
  configuration; templates for generated files live under `.poimen/**`)
- state locality (concrete provider/model details only in local templates; runtime
  verification state never in reusable descriptors; no credentials anywhere)
- workflow/worker references (every catalog entry resolves; every workflow stop
  condition and worker return contract present)

## Where each layer is specified

| Layer | Specification | Conformance coverage |
|---|---|---|
| Syntax | this document | `.poimen/conformance/schema-and-static.md` |
| JSON Schema | `{{paths.runtime}}/schemas/*.schema.json` | `.poimen/conformance/schema-and-static.md` (incl. negative cases) |
| Semantic | `{{paths.runtime}}/validation/catalog-membership.md` + registry | `.poimen/conformance/schema-and-static.md` (membership/reference/integrity cases) |

Conformance cases are specified here; the Poimen CLI's Vitest suite executes a subset —
see each per-suite conformance document for the cases marked `implemented` with captured
evidence. No case is claimed to run without executed evidence (PG-004).
