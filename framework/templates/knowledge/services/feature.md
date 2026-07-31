---
# Feature Metadata — the third hop of hierarchical discovery
# ({{paths.runtime}}/governance/context-discovery.md). Discovery reads THIS
# frontmatter (never the body) to decide candidacy; the body loads only after
# selection. Keep frontmatter in sync with the service index entry.
feature: ""                    # feature id, e.g. authentication
service: ""                    # service id — matches services/<service-id>/
category: ""                   # architecture | business | contracts | data | testing | operations
status: draft                  # draft | approved | stale | conflicted
trust: draft                   # verified | approved | draft | stale | conflicted
                               # (see governance/context-policy.md "Trust";
                               # external-untrusted never applies to project knowledge)
owner: ""                      # team/human owner
topic_triggers: []             # terms that make this document a candidate
path_triggers: []              # path globs that make this document a candidate
last_validated: null           # date + by whom/what
evidence: []                   # paths/commands that ground the claims
---

# <Feature>: <one-line purpose>

<!-- Reusable framework template — defines a future generated feature
     knowledge document:
     {{paths.project}}/knowledge/services/<service-id>/<category>/<feature>.md
     Generated (draft) by init where discovery finds evidence, or authored
     during delivery when PG-018 knowledge reconciliation requires it.
     Approved by a human.

     ONE feature × ONE knowledge category per document. The SAME document
     serves every lifecycle phase that needs this feature's knowledge —
     knowledge is never duplicated per phase (a phase needing a different
     ASPECT of the feature uses the sibling category document).

     Contains STABLE feature facts only — never task details (PG-010).
     Structure below is guidance per category; keep what applies:
       architecture/ — components, flow, design decisions, dependencies
       business/     — rules, invariants, edge cases, money paths
       contracts/    — endpoints/events/queues, schemas, compatibility notes
       testing/      — test locations, commands, fixtures, coverage focus
       operations/   — configuration, alarms, dashboards, runbooks -->

For `data/` documents, cover entities, relationships, ownership, persistence boundaries,
retention/lifecycle, migrations, sensitive-data handling, and evidence-backed unknowns.

## Facts

<!-- The feature knowledge itself. Every claim grounded in evidence
     (frontmatter evidence list); UNKNOWN facts are questions for a human,
     never guesses.

     For the architecture category only, include a focused Mermaid component or flow
     diagram when evidence-backed topology or a meaningful multi-step flow is materially
     clearer visually. Do not force Mermaid into business, testing, operations, or
     contracts knowledge unless that content genuinely contains a topology or flow.
     Keep CONFIRMED, INFERRED, and UNKNOWN qualifications outside the diagram. -->

## Known gaps

<!-- What this document deliberately does not cover, and where that knowledge
     lives instead. -->
