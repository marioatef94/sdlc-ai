---
subsystem: knowledge-engine
kind: architecture-proposal
status: promoted
authoritative: false
canonical: false
superseded: false
implementation_status: implemented-structural-foundation
promotes_to: architecture/specifications/knowledge-engine.md
related_specification: architecture/specifications/knowledge-engine.md (behavioral, approved)
---

# Knowledge Engine — Structural Architecture Proposal (NON-AUTHORITATIVE)

> **Status: Promoted.** The approved structural model is canonical in
> `architecture/specifications/knowledge-engine.md`; this proposal remains historical context.
> This document is a **proposal**. It does not bind implementation and is not a decision.
> It is the *structural* layer counterpart to the approved *behavioral* specification
> (`architecture/specifications/knowledge-engine.md`). Neither layer supersedes the other;
> on approval, this proposal is to be **reconciled into** the canonical specification, with
> any behavioral↔structural conflicts reported for human resolution rather than resolved
> automatically.

## Purpose

Propose the structural model for how Poimen knowledge is organized, owned, discovered, and
integrated into context — across a single repository and across multiple repositories.
This is a summary of the standing structural proposal; it deliberately does **not** decide
the open questions in the final section.

## Proposed concepts (for discussion, not approved)

- **Standalone repository** — one repository owns one Poimen scope.
- **Federated workspace** — a workspace scope over multiple child repository scopes.
- **Workspace and repository responsibilities** — the workspace owns system-level and
  cross-repository knowledge; each child owns its own detailed knowledge; the parent knows
  about children by reference, not duplication.
- **Scope hierarchy** — Scope → Component → Feature → Knowledge category.
- **Component** — a human-approved, independently understandable project area (service,
  application, module, package, library, infrastructure area, worker, data pipeline, …);
  intentionally neutral, never "every class/directory".
- **Feature** — a unit of knowledge within a component.
- **Knowledge categories** — e.g. architecture, business, contracts, testing, operations.
- **Ownership** — each permanent knowledge item has exactly one authoritative scope.
- **Federation** — cross-scope reference and discovery without recursive bulk loading.
- **Discovery** — progressive, index-first traversal (registry → child index → feature
  metadata → selection), only affected scopes consulted.
- **Authoritative knowledge** — owned and maintained by its authoritative scope.
- **Referenced knowledge** — pointed to across scopes, never copied.
- **Derived knowledge** — locally produced from named sources.
- **Inherited knowledge** — represented by reference plus optional local annotation.
- **Registry behavior** — a workspace registry as the level-1 cross-scope discovery index.
- **Context integration** — how structural discovery feeds the Context Engine's lazy,
  budget-bounded selection.

## Relationship to the approved behavioral specification

The behavioral specification (lifecycle, provenance/source classes, refresh, semantic
relationships) is approved and independent of this structural model. This proposal must not
contradict it; where the two overlap (e.g. ownership vs. the behavioral "ownership
proposal", or the structural cross-scope reference types vs. the behavioral semantic
relationship types), the overlap is flagged below as an open question.

## Open questions and conflicts requiring human approval

These are **not** silently resolved:

1. **Layout & migration** — introduce a `components/` knowledge layout beside the existing
   `services/` (feature-oriented) and flat layouts? Migration must remain explicit and
   non-destructive. (Undecided.)
2. **Hierarchy ordering** — the proposal orders Component → Feature → Knowledge category,
   while the current on-disk tree is `<service>/<category>/<feature>.md`. Logical vs.
   directory ordering is undecided.
3. **Scope declaration** — how `standalone | workspace | repository` is declared and
   discovered; exact CLI surface. (Undecided.)
4. **Ownership vocabulary overlap** — structural ownership relationships
   (authoritative / referenced / derived / inherited) vs. the behavioral spec's semantic
   relationship types (`depends-on`, `implements`, `validated-by`, `supersedes`,
   `contradicts`, `constrains`) and its "ownership proposal". These are different concepts
   sharing similar words; reconciliation is required and undecided.
5. **Cross-scope references** — file-based vs. schema-based structured references; registry
   staleness and missing/moved child handling. (Undecided.)
6. **Knowledge-item schema** — whether to formalize a knowledge-item schema and how it
   relates to the behavioral provenance envelope. (Undecided.)
7. **Enum reconciliation** — how any new status/ownership vocabulary aligns with the
   existing `status`/`trust` enums. (Undecided.)

## Explicit non-status

- Not approved.
- Not canonical.
- Not implemented.
- Not superseded.
- No structural code may be written before this proposal is approved (federated workspace
  support in particular remains proposed and not implemented).
