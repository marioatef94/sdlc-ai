# Analysis: <task-id>

<!-- Phase 2 artifact. Role: repo-analyst. Findings only — no scope lock,
     no business answers, no solution design. Mandatory sections marked (M). -->

## Knowledge loaded (M)

<!-- Exact repo-scoped documents selected by `poimen context resolve`, with reasons.
     Structured identity/revisions are recorded in manifest context.selected_context. -->

## Knowledge validation result (M)

<!-- From repo-context validation work or own verification. Claims checked:
     ACCURATE | STALE | CONTRADICTED | UNVERIFIABLE, with evidence.
     Report staleness — do not silently fix or ignore. -->

## Existing behavior (M)

<!-- What the affected code does today, with evidence paths.
     Classify: CONFIRMED / INFERRED / UNKNOWN. -->

## Affected surface (M)

| Area | Items | Evidence (paths) |
|---|---|---|
| Modules (src) | | |
| Infrastructure (lib) | | |
| Contracts (tables/events/queues/APIs) | | |
| Tests | | |
| Integrations | | |
| Other repos | | |

<!-- Update manifest contracts[] / repos.affected[] accordingly. -->

## Blast-radius assessment (M)

<!-- Per {{paths.runtime}}/governance/blast-radius.md. An impact/exposure assessment, not a
     regression-probability estimate. A material unknown must never silently read as low. -->

- Dimensions touched (from the affected surface above and: shared/core components, API
  contracts, events/queues, data/schema/migrations, infrastructure, production
  configuration, integrations, authentication/authorization, permissions/trust boundaries,
  sensitive data/privacy, financial/critical flows, observability, containment/rollback):
- Recommended classification: low | medium | high | critical
- Reasons:
- Material unknowns (may be "none"):

<!-- Plan confirms or revises this and is the manifest risk.classification /
     risk.blast_radius writer. -->

## Reuse opportunities (M — may be "none found")

<!-- Existing constructs/services/utilities/tests the change should build on. -->

## External repos (if any)

<!-- Findings from external-repo analysis workers / the source-control
     integration, summarized. -->

## Unresolved questions (M)

<!-- Everything clarification must settle. Do NOT answer business questions here. -->

## Phase transition (M)

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md -->
