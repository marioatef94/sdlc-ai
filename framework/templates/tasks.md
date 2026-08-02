# Tasks: <task-id>

<!-- Optional, recommended phase 5 artifact. Convert approved PLAN-WORKSTREAM IDs into
     small executable units without expanding locked scope. Keep exactly one fenced YAML
     document so the artifact remains machine-validatable. -->

```yaml
schema_version: 1
tasks:
  - id: T-001
    title: <task title>
    goal: <one executable outcome>
    traces_to:
      requirements: [R-001]
      plan: [PLAN-WORKSTREAM-01]
    dependencies: []
    scope:
      includes: [<in-scope change>]
      excludes: [<explicit exclusion>]
    deliverables: [<reviewable output>]
    acceptance_criteria:
      - id: AC-T001-01
        criterion: <observable completion condition>
        validation: <command or inspection that proves the criterion>
    expected_areas: [<component or path family>]
    validation: [<task-level check>]
    risk: low
    capability_profile: balanced-engineering
    status: pending
```

## Decomposition notes

<!-- Optional human-readable rationale. Do not duplicate the YAML task definitions. -->

## Phase transition

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md. Next phase: implementation. -->
