---
service: ""
purpose: ""
owner: unassigned
status: draft
trust: draft
category_coverage:
  - category: architecture
    status: unknown
    reason: "Not analyzed yet."
    evidence: []
  - category: business
    status: unknown
    reason: "Not analyzed yet."
    evidence: []
  - category: contracts
    status: unknown
    reason: "Not analyzed yet."
    evidence: []
  - category: data
    status: unknown
    reason: "Not analyzed yet."
    evidence: []
  - category: testing
    status: unknown
    reason: "Not analyzed yet."
    evidence: []
  - category: operations
    status: unknown
    reason: "Not analyzed yet."
    evidence: []
---

# Service knowledge index: <service-id>

> Legacy compatibility template. New initialization uses
> `layout: repo-feature-oriented` and does not create a service-index tier.

<!-- Reusable framework template — defines the future generated file
     <knowledge-root>/services/<service-id>/index.md (knowledge-root: {{paths.project}}/knowledge for
     standalone/control repositories, knowledge/ for a registered target-repo member): the SERVICE
     INDEX, the middle hop of hierarchical discovery
     ({{paths.runtime}}/governance/context-discovery.md):

       Root Knowledge Index → SERVICE INDEX → Feature Metadata
         → Candidate List → Selection

     Generated (draft) by the workspace-knowledge workflow when discovery identifies the
     service; extended as feature knowledge is added. Approved by a human.
     The generated instance does not exist at the framework-source stage.

     This index is loaded ONLY when the root index's service entry matched a
     topic or path trigger — it is never always-loaded. It lists this
     service's feature documents grouped by KNOWLEDGE CATEGORY. The same
     feature knowledge is reused across all lifecycle phases — knowledge is
     NEVER duplicated per phase.

     Knowledge categories (directory names under this service):
       architecture/  — feature structure, components, design
       business/      — business rules, domain invariants, money paths
       contracts/     — the feature's external contracts (HTTP, events, queues)
       testing/       — how the feature is tested, its fixtures and checks
       operations/    — how the feature runs: config, alarms, runbooks -->

The supported category directories are `architecture/`, `business/`, `contracts/`,
`data/`, `testing/`, and `operations/`. Data documents cover entities, storage
ownership, persistence rules, lifecycle, and migrations.

- Service: <service-id>
- Purpose: <one line — must agree with the root index entry>
- Owner: <team/human owner>
- Source location: <e.g. src/<service>/**>

## Feature documents

<!-- One entry per feature document, grouped by category. Entry fields mirror
     the document's frontmatter (the authoritative metadata — see
     {{paths.runtime}}/templates/knowledge/services/feature.md); keep them in
     sync. All fields required. -->

### architecture/<feature>.md

- Path: `<knowledge-root>/services/<service-id>/architecture/<feature>.md`
- Feature: <feature-id>
- Purpose: <one line>
- Status: draft <!-- draft | approved | stale | conflicted -->
- Trust: draft <!-- see context-policy.md "Trust" -->
- Owner: <team/human owner>
- Topic triggers: <feature terms>
- Path triggers: <e.g. src/<service>/<feature>/**>
- Last validated: <date + by whom/what>
- Evidence references: <paths/commands>

## Category coverage

The frontmatter `category_coverage` list is authoritative for scan completeness. Every
full scan accounts for all six categories. `covered` requires at least one indexed
document in that category. `not-applicable` and `unknown` require a non-empty reason and
at least one evidence reference; they never become invented content.

## Index maintenance

- New feature documents are added here (and only here) with all fields the
  moment they are created; the root index lists this service once and is not
  touched.
- A feature document whose claims fail validation is marked `stale` or
  `contradicted` here, in its frontmatter, and in a finding — never silently
  edited. The root index service entry's aggregate Status reflects the worst
  status in this index.
- Trigger lists stay precise so discovery descends into a feature only when
  its triggers actually match.
