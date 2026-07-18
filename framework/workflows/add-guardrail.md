---
scope: framework
workflow: add-guardrail
kind: maintenance
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workflow contract: add-guardrail

Neutral source contract for the project-maintenance skill that adds or revises a
{{namespace.display_name}} guardrail. The generated skill is project-related but
general: it guides framework contributors through safe guardrail evolution.

## Purpose

Add or revise a {{namespace.display_name}} guardrail while preserving guardrail
precedence, enforcement honesty, tests, and durable project context.

## Invocation ownership

Human-invoked only; one workflow per human invocation. Never started by another
workflow; never starts one.

## Preconditions

The human explicitly requested a new or changed guardrail and identified the risk,
behavior, or policy gap it should address. The request is framework/project-maintenance
work, not approval to bypass an existing guardrail.

## Inputs

Human request; `guardrails/catalog.yaml` (index) and the affected category file(s);
`guardrails/core.md`; related workflows, adapter descriptors, tests, and project
documentation.

## Required context

`guardrails/catalog.yaml` (index) · the category file the rule belongs in (kernel
rules: `guardrails/core.yaml`) · `guardrails/core.md` · `guardrails/selection.md`
when selection behavior is affected · relevant workflow contracts · adapter
descriptors when enforcement or generated skills are affected · project knowledge via
index triggers when the guardrail records a durable project fact.

## Guardrail selection

None — maintenance workflows operate on no delivery task, so no task guardrail
selection is produced. The Core Guardrail Kernel (`guardrails/core.yaml`) still binds
every agent action.

## Allowed reads

Guardrail catalog and core rules · workflow contracts · adapter descriptors · tests ·
project documentation and knowledge required to understand the requested guardrail.

## Allowed writes

Guardrail rule entries in the appropriate category file (and the catalog index when a
category is added) · supporting guardrail documentation · focused tests · affected
workflow or adapter guidance · durable project documentation or knowledge needed to
keep approved context synchronized.

## Prohibited actions

Silently weaken an existing guardrail · claim ADVISORY or DEFERRED controls are
enforced · create exceptions without explicit human approval · change unrelated
delivery scope · write secrets · deploy · merge · start another workflow.

## Required role

`senior-engineer` with engineering-governance-owner review.

## Required workers

Optional `context-validator` for reference checks. Optional `independent-reviewer` for
critical, security, deployment, merge, or human-approval guardrails.

## Required integrations

None by default.

## Artifact ownership

Owns the changed guardrail catalog entry, supporting documentation, focused tests, and
any durable documentation updates needed by PG-018.

## Approval gate

Human approval of the guardrail wording, risk classification, and enforcement claims is
required. Evidence must distinguish executed, inspected, proposed, and unavailable
checks.

## Exit criteria

The guardrail has a stable ID · title, category, scope, risk, rule, minimum
enforcement, recommended enforcement, status, and owner are recorded · the rule lives
in exactly one category file, and kernel placement (core.yaml) is justified by human
authority, safety, scope, evidence, or mandatory governance · enforcement claims
remain honest · related docs or workflow guidance are synchronized · focused tests or
validation pass where applicable. (The catalog hash recorded by tasks is computed by
tooling, never hand-edited.)

## Phase-transition output

Structured `phase_result` block recommending no automatic next workflow.

## Stop condition

Stops after reporting changed files, validation evidence, remaining gaps, and any
recommended follow-up. Never starts another workflow.

## Failure behavior

If the risk or desired behavior is unclear, stop and ask for clarification. If a
proposed guardrail conflicts with an existing stricter rule, report the conflict to the
human. If validation fails, report the failed command and leave the guardrail
unapproved.
