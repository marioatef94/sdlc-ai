---
scope: framework
suite: knowledge-discovery
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Conformance suite: feature-oriented knowledge and hierarchical discovery

Required conformance tests for the feature-oriented knowledge structure, hierarchical
discovery, and context modes (authorities:
`.poimen/governance/context-discovery.md`, `.poimen/governance/context-policy.md`,
knowledge templates). Cases marked `implemented` carry executed Vitest evidence; the
rest are specifications only.

---

## CONF-KD-001 — Init scaffolds the feature-oriented layout without guessing services

- Purpose: prove a fresh initialization generates the root index (feature-oriented
  marker) + system documents, routes discovery facts to the right documents, and never
  invents service boundaries.
- Expected result: `knowledge/index.md` (Layout: feature-oriented, Services section
  explicitly empty), `system/overview.md`, `system/architecture.md` exist as drafts;
  architecture facts land in the architecture doc; domain UNKNOWN lands in the
  overview.
- Failure meaning: init either guesses structure or produces an unusable scaffold.
- Required evidence: executed test run.
- Implementation status: implemented — `tests/init/init.test.ts` ("generates draft
  knowledge with evidence-classified facts", "knowledge index references resolve"),
  EXECUTED-PASS 2026-07-15.

## CONF-KD-002 — Legacy flat layout is preserved, never silently migrated

- Purpose: prove a repository initialized with the flat layout keeps its index
  untouched, reconciles its concern documents, and gains no feature-oriented tree
  without the human-approved migration.
- Expected result: legacy index byte-identical after init; no `knowledge/system/`
  appears; legacy concern documents reconcile.
- Failure meaning: silent migration breaks adopted repositories.
- Required evidence: executed test run.
- Implementation status: implemented — `tests/init/init.test.ts` ("legacy flat
  knowledge layout is preserved"), EXECUTED-PASS 2026-07-15.

## CONF-KD-003 — Hierarchical references and feature metadata are validated

- Purpose: prove a broken service tier (missing service index, broken references,
  feature documents without metadata frontmatter) blocks initialization before any
  write with precise problems.
- Expected result: init aborts with per-problem messages; zero writes (snapshot
  identical).
- Failure meaning: the discovery chain silently dereferences into nothing.
- Required evidence: executed test run.
- Implementation status: implemented — `tests/init/init.test.ts` ("a broken service
  tier ... blocks init before any write"), EXECUTED-PASS 2026-07-15.

## CONF-KD-004 — Discovery inspects metadata, never full documents

- Purpose: prove a lifecycle phase's discovery pass reads indexes, manifests,
  metadata, headings, and changed paths only — knowledge bodies load only after
  selection.
- Preconditions: an initialized repository with populated service/feature tiers; an
  agent-executed phase.
- Expected result: the phase transcript shows candidate identification from
  index/frontmatter reads; full bodies are read only for selected candidates recorded
  in `context.loaded_documents`.
- Failure meaning: discovery degenerates into bulk loading.
- Required evidence: phase transcript + manifest.
- Implementation status: specified (agent-executed behavior — ADVISORY, PG-017).

## CONF-KD-005 — Context mode governs selection and never a running phase

- Purpose: prove `project.yaml → context.mode` changes selection behavior at the NEXT
  explicit execution only, the mandatory set and kernel guardrails load identically in
  both modes, and the governing mode is recorded (`context.mode_at_phase_start`).
- Expected result: mode switch mid-phase has no effect on the running phase; next
  execution records the new mode; cost-optimized transcripts show reduced optional
  loads with mandatory set intact.
- Failure meaning: modes mutate running work or erode non-optional context.
- Required evidence: manifests + transcripts across a mode switch.
- Implementation status: specified. (The tracked default and human-override
  preservation ARE implemented — `tests/config/config.test.ts` "context mode defaults
  to knowledge-aware", EXECUTED-PASS 2026-07-15.)

## CONF-KD-006 — Trust travels with every knowledge reference

- Purpose: prove every knowledge reference surface (root index entries, service index
  entries, feature frontmatter, envelope `selected_knowledge`, manifest
  `loaded_documents` context) carries a trust value from the fixed vocabulary, and
  integration-fetched content is always `external-untrusted`.
- Expected result: no reference surface lacks trust; no project knowledge carries
  `external-untrusted`; no fetched content carries anything else.
- Failure meaning: trustworthiness cannot participate in selection.
- Required evidence: generated instances + envelope inspection.
- Implementation status: specified (envelope schema enforces the vocabulary —
  implemented at the schema layer via CONF-CE-001).
