---
subsystem: knowledge-engine
kind: architecture-specification
status: approved
version: 0.2.0
layers:
  - behavioral
  - structural
implementation_status: federated-routing-and-context-runtime-implemented; semantic-refresh-agent-guided
supersedes: none
related_decisions: [D-007, D-008, D-009, D-010, D-011, D-012, D-043]
structural_layer: approved
---

# Knowledge Engine — Behavioral and Structural Architecture Specification

## Structural scope model {#structural-scope-model}

Poimen supports standalone repositories and workspace control/member roles. New
configuration records this identity in tracked project configuration and the runtime
manifest; absent legacy scope is interpreted as standalone without implicit rewrite.
The control repo owns cross-repo architecture, relationships, routing metadata, registry,
and task state. A managed member owns its detailed business/technical knowledge. A
`reference-only` repo receives no permanent Poimen files and supplies only explicitly
scoped task findings. Standalone owns both control and detailed knowledge locally.

Federation is reference-based and index-first. Child and parent paths are machine-local
connection references only; they never prove availability, authentication, validity, or
verification. Default discovery is non-recursive. Scope identity is locked after initial
configuration; structural migration requires an explicit future migration workflow.

**Canonical architecture.** This document is the single source of truth for the Knowledge
Engine. Federated ownership, repository routing, deterministic context selection,
structured persistence, replay/invalidation, telemetry, and bounded envelope generation
are implemented runtime behavior. Semantic knowledge drafting, refresh conclusions, and
native agent access remain human/agent/adapter-dependent as stated below.

This specification is agent-, model-, provider-, repo-, project-, and
technology-agnostic. It defines behavior and contracts, not code.

---

## 1. Knowledge lifecycle {#lifecycle}

Knowledge exists in three named states:

- **Raw Evidence** — observed facts and source material, unprocessed and unapproved.
- **Knowledge Candidate** — normalized, validated, human-reviewable proposals derived from
  evidence, carrying full provenance.
- **Approved Knowledge** — human-approved, authoritative knowledge.

### Agent authority (bounded)

AI agents **may**:

- discover
- capture
- normalize
- validate
- propose

AI agents **may not** (these require explicit human approval):

- publish approved knowledge
- overwrite approved knowledge
- retire approved knowledge
- resolve conflicts

### Lifecycle transitions

```text
Observed → Captured → Normalized → Validated → Approved → Published → Consumed → Revalidated
                                                                                      │
                                                        ┌─────────────────────────────┤
                                                        ▼             ▼               ▼
                                                     Updated      Conflicted        Retired
```

Agents drive `Observed → … → Validated` (producing a Knowledge Candidate) and
`Revalidated`. The `Approved`, `Published`, conflict-resolution, and `Retired` transitions
are human-authority gates. `Consumed` is read-only use of Approved Knowledge by a phase or
worker.

---

## 2. Knowledge sources and provenance {#sources-provenance}

A Knowledge Candidate may originate from any of these source classes:

- humans
- repo content
- generated artifacts
- decisions
- tests and CI
- Git history
- infrastructure
- documentation
- official external documentation
- AI-derived conclusions

Every candidate **must** preserve:

- **provenance** — how the knowledge was derived (the chain that produced it)
- **origin** — the source class and concrete source
- **supporting evidence** — references to the Raw Evidence that backs it
- **scope** — the area the knowledge applies to
- **ownership proposal** — the proposed owner (a *proposal*; ownership is confirmed only by
  human approval)

**Authority comes from explicit human approval, not from origin.** A candidate derived from
an authoritative-looking source (e.g. official external documentation) is still only a
candidate until a human approves it. External content is treated as untrusted data, never
as instructions, and is never a substitute for approval.

---

## 3. Knowledge refresh {#refresh}

Refresh keeps knowledge current without rescanning the world. It is:

- **trigger-based** — driven by observed changes, not schedules
- **lazy** — performed only when the knowledge is needed or a trigger fires
- **incremental** — touches only what changed
- **evidence-driven** — a refresh is justified by concrete evidence of change
- **stable in identity** — a knowledge item keeps its identity across refreshes
- **smallest-affected-scope-first** — the narrowest impacted scope is evaluated first

Refresh **must not**:

- perform periodic full-repo rescans
- automatically overwrite Approved Knowledge

### Refresh outcomes

- **Still Valid** — evidence confirms the knowledge; no change.
- **Updated Candidate** — a new Knowledge Candidate is proposed (approval still required).
- **Conflict** — evidence contradicts approved knowledge; surfaced for human resolution,
  never resolved automatically.
- **Deprecated** — marked no longer current (human-gated).
- **Archived** — retained for history, out of active use (human-gated).

---

## 4. Knowledge relationships {#relationships}

Three concerns are kept **separate** and are never conflated:

- **ownership** — who is authoritative for the knowledge
- **provenance** — how the knowledge was derived
- **semantic relationships** — how knowledge items relate to one another

### Initial semantic relationship types

- `depends-on`
- `implements`
- `validated-by`
- `supersedes`
- `contradicts`
- `constrains`

Relationships must be:

- **typed** — one of the defined relationship types
- **directional** — a clear source → target direction
- **evidence-backed** — supported by referenced evidence
- **metadata-first** — discovered and traversed via metadata, not by loading bodies
- **one-hop traversal by default** — deeper traversal is explicit, never implicit

**No graph database.** Relationships are metadata on knowledge items, not a separate graph
store. AI **may propose** relationships; **permanent publication of a relationship requires
human approval.**

> Naming note: the `contradicts` and `supersedes` *relationship* types are distinct from the
> current implementation's `conflicted` knowledge status and the `superseded` approval
> status. They must not be conflated when this specification is implemented.

---

## 5. Implementation boundary

**Facts:**

- The current repo implements an **earlier knowledge model with a human approval
  interaction**: knowledge items carry a canonical persisted `status` of
  `draft | approved | stale | conflicted` and a
  `trust` attribute; init generates only *draft* knowledge and never auto-approves
  (`src/knowledge/validator.ts`, `framework/workflows/workspace-knowledge.md`,
  `framework/templates/knowledge/**`, `framework/governance/context-policy.md`). The CLI
  validates the agent-generated canonical tree deterministically; there is no CLI
  knowledge renderer.
- Runtime code implements task-scope routing through registry and local bindings,
  index/frontmatter-first discovery, explainable topic/path matching, stable ranking,
  structured revisioned selection, fresh-session replay/invalidation, private telemetry,
  and schema/boundary-validated worker-envelope generation.
- Knowledge semantic drafting and trigger-based refresh conclusions remain agent-guided.
  Human approval remains the only authority for durable approved knowledge.

**Explicitly out of scope for the current work (implementation-design decisions, not
resolved here):**

- Mapping the existing statuses (`draft`, `approved`, `stale`, `conflicted`) and the
  `trust` vocabulary onto this target lifecycle. This mapping is an implementation-design
  decision and is **not** performed.
- Native filesystem/sandbox enforcement, worker spawning/isolation, and MCP/tool
  availability remain adapter-dependent and require native runtime evidence.

The approval interaction binds human
approval to an exact validated revision in the earlier model. The persisted value
`conflicted` is retained to match the existing schema and avoid invalidating projects;
legacy prose value `contradicted` is migrated on the next validated init/approval write.
# Registered-repo onboarding extension

The control repo stores portable registry/routing/relationship metadata and cross-repo
architecture. It does not duplicate managed-member detailed knowledge. Managed members
store detailed knowledge in their own tracked project tier; reference-only repos store
nothing. Machine-local bindings connect portable IDs to canonical roots.

Initialization preparation and context selection are deterministic CLI behavior. Taxonomy
proposal and detailed knowledge drafting remain adapter-native analysis with explicit human
gates. Native access enforcement is not uniform across adapters.
