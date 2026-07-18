---
scope: framework
workflow: add-skill
kind: maintenance
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workflow contract: add-skill

Neutral source contract for the project-maintenance skill that adds or revises a
{{namespace.display_name}} workflow/skill. The generated skill is project-related but
general: it guides framework contributors through safe skill evolution without starting
delivery lifecycle work.

## Purpose

Add or revise a {{namespace.display_name}} workflow skill while keeping agent adapter
outputs, documentation, validation, and durable project context synchronized.

## Invocation ownership

Human-invoked only; one workflow per human invocation. Never started by another
workflow; never starts one.

## Preconditions

The human explicitly requested a new or changed skill and identified its intended
purpose. The work is framework/project-maintenance work, not a delivery lifecycle
phase for an application change.

## Inputs

Human request; existing workflow catalog; relevant adapter descriptors; existing
workflow contracts; guardrail catalog; tests that cover generated skills.

## Required context

`workflows/catalog.yaml` · relevant files under `workflows/` ·
`adapters/adapter-contract.md` · selected adapter descriptors ·
`guardrails/catalog.yaml` (index) and relevant category files · `guardrails/core.md` · project knowledge via index
triggers when the request depends on project facts.

## Guardrail selection

None — maintenance workflows operate on no delivery task, so no task guardrail
selection is produced. The Core Guardrail Kernel (`guardrails/core.yaml`) still binds
every agent action.

## Allowed reads

Framework workflow contracts · adapter descriptors and rendering contracts · tests ·
project documentation and knowledge required to understand the requested skill.

## Allowed writes

Workflow catalog entries · workflow contract files · adapter descriptor generated-file
declarations needed for native skill/command metadata · focused tests · durable
project documentation or knowledge needed to keep approved context synchronized.

## Prohibited actions

Start a delivery lifecycle phase · implement unrelated product changes · create
agent-specific behavior that is not grounded in the neutral workflow contract · weaken
manual invocation controls · write secrets · deploy · merge · leave generated skill
surfaces undocumented.

## Required role

`senior-engineer` with engineering-governance-owner review.

## Required workers

Optional `context-validator` for path and reference checks. Optional
`independent-reviewer` when the skill changes lifecycle gates, permissions, or
guardrails.

## Required integrations

None by default.

## Artifact ownership

Owns the changed workflow contract, workflow catalog entry, adapter descriptor
declarations, focused tests, and any durable documentation updates needed by PG-018.

## Approval gate

Human approval of the skill purpose and generated surfaces is required before treating
the skill as part of the project framework. Evidence must distinguish executed,
inspected, proposed, and unavailable checks.

## Exit criteria

The skill has a neutral workflow contract · catalog entries point to existing files ·
selected adapters can materialize the skill or intentionally document no native wrapper ·
manual-only/no-auto-start semantics are preserved · focused tests pass · durable docs or
knowledge are updated when the approved change affects future context.

## Phase-transition output

Structured `phase_result` block recommending no automatic next workflow.

## Stop condition

Stops after reporting changed files, validation evidence, remaining gaps, and any
recommended follow-up. Never starts another workflow.

## Failure behavior

If the skill purpose is unclear, stop and ask for clarification. If adapter support is
not known, mark it unavailable or proposed rather than inventing behavior. If validation
fails, report the failed command and leave the skill unapproved.
