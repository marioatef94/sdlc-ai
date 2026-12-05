# Architecture: <project-name>

<!-- Reusable framework template — LEGACY FLAT LAYOUT (Layout: flat).
     New initializations default to the repo-feature-oriented layout
     (knowledge/system/** + knowledge/<category>/<feature-id>.md, see
     {{paths.runtime}}/governance/context-discovery.md); this flat template
     remains fully supported for repos initialized with it — migration
     path: {{paths.runtime}}/onboarding/existing-project-migration.md.

     Defines the future generated file
     {{paths.project}}/knowledge/architecture.md. Generated (draft) by init;
     approved by a human; reconciled (stable facts only) during delivery tasks
     when the approved plan requires it. Task-specific details never belong
     here (PG-010). Every claim carries evidence (paths); unverified claims
     are marked as such. -->

Status: draft <!-- draft | approved | stale | contradicted — mirror in index.md -->

## System purpose

<!-- 2–4 sentences: what this repo is and what it serves. -->

## Component map

<!-- Major modules/services and their responsibilities, with paths. -->

| Component | Responsibility | Location (evidence) |
|---|---|---|

## External contracts

<!-- APIs/events/queues/tables this repo exposes or consumes.
     Keep aligned with task-manifest contracts[] vocabulary
     (http | database | event | queue | file | other). -->

| Contract | Type | Direction (exposes/consumes) | Owner | Evidence |
|---|---|---|---|---|

## Key dependencies

<!-- Runtime and infrastructure dependencies that shape changes. -->

## Architectural decisions and constraints

<!-- Standing decisions a change must respect, each with its source/evidence. -->

## Known gaps / unverified claims

<!-- Anything asserted without evidence goes here, explicitly. -->
