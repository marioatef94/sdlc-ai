---
status: draft
trust: draft
owner: unassigned
topic_triggers: [architecture, components, contracts, dependencies]
path_triggers: []
last_validated: null
evidence: []
---

# System architecture: <project-name>

<!-- Reusable framework template — defines the future generated file
     <resolved-knowledge-root>/system/architecture.md (repo-feature-oriented
     layout, SYSTEM level). Generated (draft) by the workspace-knowledge workflow; approved
     by a human. Resolve the root using workflows/workspace-knowledge.md:
     standalone/control: <target-repo>/{{paths.project}}/knowledge;
     registered target-repo member: <bound-member>/knowledge;
     reference-only member: no permanent knowledge writes.
     The generated instance does not exist at the framework-source
     stage.

     SYSTEM-level architecture only: cross-service structure, shared
     components, inter-service contracts. Architecture internal to one
     feature belongs in its repo-local document
     (knowledge/architecture/<feature-id>.md), never here.
     Contains STABLE facts only — never task details (PG-010). -->

## Architecture topology

<!-- Conditional: include one scoped Mermaid diagram only when inspected evidence
     establishes system topology, service relationships, component dependencies, or a
     meaningful flow. Omit this entire section when no useful evidence-backed visual
     relationship exists. Never invent missing nodes or edges. Record CONFIRMED, INFERRED,
     and UNKNOWN qualifications outside the diagram.

     ```mermaid
     <evidence-backed topology>
     ```
-->

## Component map

<!-- Major components/services and their source locations. -->

| Component | Responsibility | Source location |
|---|---|---|

## Inter-service contracts

<!-- Contracts BETWEEN services: HTTP APIs, events, queues, shared schemas.
     Contracts internal to one feature live in that feature's contracts
     document. -->

| Contract | Type | Owner | Consumers | Evidence |
|---|---|---|---|---|

## Shared components and data

<!-- Shared libraries, shared data stores, shared infrastructure — and which
     services depend on them. -->

## Architectural decisions and constraints

<!-- System-wide decisions that bound every service (e.g. event-driven only,
     no synchronous cross-service calls). Each with its reason and evidence. -->

## Discovery findings

<!-- Appended by init: facts classified CONFIRMED / INFERRED / UNKNOWN with
     evidence paths. -->
