---
# Feature Metadata is the second hop of canonical discovery. Discovery reads
# frontmatter before selecting a body. Legacy service-oriented documents also
# retain a `service` field for compatibility.
feature: ""
category: ""                   # architecture | business | contracts | data | testing | operations
status: draft                  # draft | approved | stale | conflicted
trust: draft                   # verified | approved | draft | stale | conflicted
owner: unassigned
topic_triggers: []
path_triggers: []
last_validated: null
evidence: []
---

# <Feature>: <one-line purpose>

<!-- Canonical destination:
     <resolved-knowledge-root>/<category>/<feature-id>.md

     Resolve the root using workflows/workspace-knowledge.md before confirmation:
     standalone/control: <target-repo>/{{paths.project}}/knowledge;
     registered target-repo member: <bound-member>/knowledge;
     reference-only member: no permanent knowledge writes.
     <resolved-knowledge-root> is descriptive, not a namespace token or literal folder.

     The configured repository is already the service/project boundary. New
     initialization never adds services/<service-id> below knowledge. Create
     this document only when inspected evidence supports it; empty placeholders
     and generic api-contract.md, data-model.md, or business-knowledge.md files
     are prohibited.

     One feature x one category per document:
       architecture — internal components, flows, persistence models, relationships, migrations
       business     — rules, calculations, eligibility, invariants, edge cases
       contracts    — APIs, events, queues, payloads, external schemas, compatibility
       data         — supported data-oriented knowledge in the existing data category
       testing      — tests, fixtures, commands, coverage focus
       operations   — runtime config, deployment, alarms, dashboards, runbooks

     The service-index template remains only for reading or explicitly migrating
     legacy service-oriented repositories. Generated documents are draft until
     human approval. They contain stable facts only, never task details (PG-010),
     and the same category document is reused across lifecycle phases. -->

## Coverage boundary

<!-- State the exact feature and inspected path/evidence boundary. -->

## Facts

<!-- Every claim is grounded in frontmatter evidence. For the architecture category only,
     include a focused Mermaid component or flow diagram when evidence-backed
     relationships are materially clearer visually. Do not force Mermaid where prose
     or a table is clearer. Keep CONFIRMED, INFERRED, and UNKNOWN qualifications outside
     diagrams; UNKNOWN items are questions, never guesses. -->

## Known gaps

<!-- Report omitted or unknown aspects honestly. Use `No evidence found` when
     inspection found none; do not claim the category was generated. -->
