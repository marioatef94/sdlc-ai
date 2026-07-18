# Analysis: <task-id>

<!-- Phase 2 artifact. Role: repository-analyst. Findings only — no scope lock,
     no business answers, no solution design. Mandatory sections marked (M). -->

## Knowledge loaded (M)

<!-- Docs loaded from {{paths.project}}/knowledge/index.md + why.
     Also record in manifest context.loaded_documents. -->

## Knowledge validation result (M)

<!-- From repository-context validation work or own verification. Claims checked:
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
| Other repositories | | |

<!-- Update manifest contracts[] / repositories.affected[] accordingly. -->

## Reuse opportunities (M — may be "none found")

<!-- Existing constructs/services/utilities/tests the change should build on. -->

## External repositories (if any)

<!-- Findings from external-repository analysis workers / the source-control
     integration, summarized. -->

## Unresolved questions (M)

<!-- Everything clarification must settle. Do NOT answer business questions here. -->

## Phase transition (M)

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md -->
