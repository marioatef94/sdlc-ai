---
status: draft
trust: draft
owner: unassigned
topic_triggers: [system, services, domains, overview]
path_triggers: []
last_validated: null
evidence: []
---

# System overview: <project-name>

<!-- Reusable framework template — defines the future generated file
     <resolved-knowledge-root>/system/overview.md (repo-feature-oriented layout,
     SYSTEM level). Generated (draft) by the workspace-knowledge workflow; approved by a
     human. Resolve the root using workflows/workspace-knowledge.md:
     standalone/control: <target-repo>/{{paths.project}}/knowledge;
     registered target-repo member: <bound-member>/knowledge;
     reference-only member: no permanent knowledge writes.
     The generated instance does not exist at the framework-source
     stage.

     Contains STABLE system facts only — never task details (PG-010).
     Status: draft | approved | stale | conflicted (tracked in the root
     index entry and mirrored in the Status line below). -->

## What this system is

<!-- One or two paragraphs: the system's purpose, its users, and the business
     capability it provides. Facts only, each grounded in evidence. -->

## Domains and project boundary

<!-- List only evidenced domains/components. The repo is already the knowledge
     boundary, so no nested service index is required. -->

| Domain/component | Responsibility | Source location |
|---|---|---|

## How services relate

<!-- The system's macro-structure: which services call, own, or subscribe to
     which; shared data stores; shared infrastructure. When multiple meaningful,
     evidence-backed macro relationships exist, a concise Mermaid diagram may be used
     here. Omit it for a single service or a structurally simple repository. Never add
     speculative relationships or fake example components. -->

## System-wide conventions

<!-- Conventions every service follows (naming, deployment units, shared
     libraries). Technology-profile standards live in profiles, not here. -->

## Discovery findings

<!-- Appended by init: facts classified CONFIRMED / INFERRED / UNKNOWN with
     evidence paths. UNKNOWN facts are questions for a human, never guesses. -->
