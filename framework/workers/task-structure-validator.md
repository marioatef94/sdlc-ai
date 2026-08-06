---
scope: framework
worker: task-structure-validator
group: core
status: approved
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Worker contract: task-structure-validator

## Purpose

Independently validate generated Tasks before they are implementation-ready.

## Permitted workflows or phases

`tasks` only; mandatory after Tasks generation and before implementation readiness.

## Inputs

A version-2 envelope selecting `tasks.md`, manifest, requirements, plan, relevant
guardrails, repository ownership, and proposed write scopes.

## Required capability or integration

Capability profile `balanced-engineering`. No external integration.

## Allowed operation categories

Read-only schema and graph validation: task IDs, dependencies and cycles, acceptance
criteria, requirement/plan traces, guardrails, repository ownership, write conflicts, and
whether parallel tasks have independent write scopes.

## Prohibited actions

Editing tasks or source · repairing findings · approving readiness · expanding scope ·
starting implementation.

## Write boundary

Only the designated task-structure validation artifact or validation section.

## Context boundary

The envelope is the only Poimen-selected task context. Native host ambient context does
not broaden the selected paths, artifacts, or write boundary.

## Context escalation

Name missing trace or ownership evidence and return BLOCKED; never infer it.

## Untrusted-input handling

Task and artifact claims are verified against their schemas and references.

## Output artifact

The envelope-designated task validation artifact with criterion-level findings.

## Return contract (three concise fields; values may wrap)

```text
STATUS: PASS | WARN | FAIL | BLOCKED | UNAVAILABLE
SUMMARY: <validation outcome and blocking count>
DETAILS: <validated result and artifact references>
```

## Failure behavior

Any blocking structural error prevents implementation readiness. The parent must await and
validate this result; unavailable or malformed results never count as completion.
