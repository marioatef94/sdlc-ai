---
layout: feature-oriented
repo_id: ""
scan_mode: full
coverage: ""
status: draft
trust: draft
services: []
---

# Repo knowledge index: <project-name>

<!-- Reusable framework template — defines the future generated file
     {{paths.project}}/knowledge/index.md: the ROOT KNOWLEDGE INDEX, the top of
     the hierarchical discovery chain
     ({{paths.runtime}}/governance/context-discovery.md):

       Root Knowledge Index → Service Index → Feature Metadata
         → Candidate List → Selection

     Generated (draft) by the init workflow; approved by a human. The generated
     instance does not exist at the framework-source stage.

     This index is ALWAYS-LOADED context ({{paths.runtime}}/governance/context-policy.md)
     — keep it small (≤ ~150 lines): it lists SYSTEM-level documents and ONE
     entry per service/domain, never every feature document. Breadth lives in
     service indexes; depth in feature metadata. Never bulk-load knowledge/**.

     Layout marker (binding): feature-oriented is the default for new
     initializations; flat is the legacy layout (documents listed directly in
     this index, no service hop) and remains fully supported — migration:
     {{paths.runtime}}/onboarding/existing-project-migration.md.

     Rules (binding):
     - Init generates DRAFT knowledge only; a human approval moves a document
       to approved.
     - Task-specific information never enters permanent knowledge (PG-010);
       stable project facts may be reconciled in-branch during a delivery task
       when the approved plan requires it.
     - Stale or conflicted knowledge is REPORTED (status updated, finding
       recorded) — approved content is never silently overwritten.
     - Canonical persisted statuses: draft | approved | stale | conflicted.
     - Trust (first-class context attribute, see context-policy.md "Trust"):
       verified | approved | draft | stale | conflicted | external-untrusted.
     - Compatibility: legacy prose may say "contradicted"; migrate it to
       "conflicted" on the next validated init/approval write. -->

Layout is declared in frontmatter. New initialization uses `feature-oriented`; `flat`
remains a compatibility-only legacy value.

## System documents

<!-- Cross-service knowledge: system structure, shared contracts, system-wide
     operations. One entry per document; all fields required. -->

### system/overview.md

- Path: `{{paths.project}}/knowledge/system/overview.md`
- Purpose: What this system is, its services/domains, and how they relate
- Status: draft <!-- draft | approved | stale | conflicted -->
- Trust: draft <!-- see context-policy.md "Trust" -->
- Owner: <team/human owner>
- Load category: on-demand <!-- per context-policy loading categories -->
- Topic triggers: system, services, domains, boundaries, overview
- Path triggers: <e.g. src/**, packages/**>
- Last validated: <date + by whom/what>
- Evidence references: <paths/commands that ground the claims>

### system/architecture.md

- Path: `{{paths.project}}/knowledge/system/architecture.md`
- Purpose: Cross-service structure, shared components, and inter-service contracts
- Status: draft
- Trust: draft
- Owner: <team/human owner>
- Load category: on-demand
- Topic triggers: architecture, components, contracts, dependencies, integration
- Path triggers: <e.g. src/**, lib/**>
- Last validated: <date + by whom/what>
- Evidence references: <paths/commands>

## Services

<!-- ONE entry per service/domain — never individual feature documents (those
     live in the service index). Service boundaries are never guessed by
     tooling: entries are added with human approval during analysis or
     knowledge reconciliation (PG-018). Entry shape (all fields required):

     ### service-id
     - Service index: {{paths.project}}/knowledge/services/service-id/index.md
       (template: {{paths.runtime}}/templates/knowledge/services/service-index.md)
     - Purpose: one line - what this service/domain does
     - Status: draft            (aggregate: worst status of the service's documents)
     - Owner: team/human owner
     - Topic triggers: service-level terms that should descend into this service
     - Path triggers: e.g. src/service/**, services/service/**                  -->

None yet — service/domain boundaries require human review; deterministic discovery
never invents them. Add entries per the commented shape above.

## Index maintenance

- New system documents and new services are added here with all fields the
  moment they are created; new FEATURE documents are added to their service
  index, never here.
- A document whose claims fail validation is marked `stale` or `conflicted`
  (here for system docs, in its service index for feature docs) and in a
  finding — never silently edited.
- Trigger lists are kept precise so hierarchical discovery stays cheap: a
  service whose triggers match nothing is never descended into; a document
  that always loads belongs in the always category only with human approval.
