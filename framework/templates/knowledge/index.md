---
layout: repo-feature-oriented
repo_id: ""
scan_mode: full
coverage: ""
status: draft
trust: draft
category_coverage:
  - category: architecture
    status: unknown
    reason: "No evidence found"
    evidence: ["<inspected scope>"]
  - category: business
    status: unknown
    reason: "No evidence found"
    evidence: ["<inspected scope>"]
  - category: contracts
    status: unknown
    reason: "No evidence found"
    evidence: ["<inspected scope>"]
  - category: data
    status: unknown
    reason: "No evidence found"
    evidence: ["<inspected scope>"]
  - category: testing
    status: unknown
    reason: "No evidence found"
    evidence: ["<inspected scope>"]
  - category: operations
    status: unknown
    reason: "No evidence found"
    evidence: ["<inspected scope>"]
---

# Repo knowledge index: <project-name>

<!-- Destination: <resolved-knowledge-root>/index.md.
     Resolve the root using workflows/workspace-knowledge.md before confirmation:
     standalone/control: <target-repo>/{{paths.project}}/knowledge;
     registered target-repo member: <bound-member>/knowledge;
     reference-only member: no permanent knowledge writes.
     <resolved-knowledge-root> is descriptive, not a namespace token or literal folder.

     Canonical generated root index. The configured repository is already the
     service/project knowledge boundary, so new initialization does not add a
     services/<service-id> tier.

       Root Knowledge Index -> Feature Metadata -> Candidate List -> Selection

     This file is always-loaded context. Keep it concise (about 150 lines or
     fewer), list each repo-local feature document exactly once, and never put
     detailed knowledge bodies here. Discovery reads document frontmatter before
     selecting a body and never recursively bulk-loads knowledge/**.

     `repo-feature-oriented` is canonical for new initialization. `flat` and the
     service-oriented `feature-oriented` layout remain read-compatible legacy
     paths and are migrated only with explicit human approval.

     Binding rules:
     - Workspace Knowledge generates draft knowledge; only a human can approve it.
     - Stable project facts only; task-specific details never enter permanent
       knowledge (PG-010).
     - Stale or conflicted knowledge is reported, never silently overwritten.
     - Persisted statuses are draft | approved | stale | conflicted and trust
       follows governance/context-policy.md. -->

## System documents

<!-- Add only evidence-supported system documents. Omit unsupported documents;
     do not create empty placeholders. -->

- [System overview](system/overview.md) — purpose, users, domains, and shared conventions
- [System architecture](system/architecture.md) — topology, shared components, and system-wide constraints

## Feature documents

<!-- Add one concise entry for every generated feature document, grouped by
     category. Each path must occur exactly once. Remove examples that are not
     backed by inspected evidence. -->

### architecture

- [`architecture/<feature-id>.md`](architecture/<feature-id>.md) — <one-line purpose>

### business

- [`business/<feature-id>.md`](business/<feature-id>.md) — <one-line purpose>

### contracts

- [`contracts/<feature-id>.md`](contracts/<feature-id>.md) — <one-line purpose>

### data

- [`data/<feature-id>.md`](data/<feature-id>.md) — <one-line purpose>

### testing

- [`testing/<feature-id>.md`](testing/<feature-id>.md) — <one-line purpose>

### operations

- [`operations/<feature-id>.md`](operations/<feature-id>.md) — <one-line purpose>

## Coverage

For a full scan, frontmatter accounts for all six supported feature categories.
`covered` requires at least one evidence-backed document. `unknown` and
`not-applicable` require an honest reason and evidence reference. If inspection
finds nothing, report `No evidence found`; never claim the category was generated.

## Index maintenance

- Add or remove a feature reference in the same approved artifact plan as its document.
- Keep status equal to the worst status among system and feature documents.
- Keep trigger and evidence detail in document metadata, not in this index.
- Never silently migrate an existing flat or service-oriented repository.
