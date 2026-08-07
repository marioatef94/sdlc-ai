# Add profile workflow

## Purpose

Create reusable technology or domain guidance and guardrails without activating the profile in a project.

## Invocation ownership

Explicitly human-invoked only. It is never inferred, never implicitly invoked, and never starts another workflow.

## Invocation

Explicitly human-invoked only through the current coding agent's native `{{commands.skill_prefix}}-add-profile` form. Arguments are `[--scope global|project] <request>`; scope defaults to `global`.

## Preconditions

Load the Core Guardrail Kernel, profile catalog, and selected destination. Validate a lower-case kebab-case identifier, metadata, conflicts, referenced guidance, and destination ownership.

## Required behavior

Collect the requested technology/domain guidance and scope. Keep profiles distinct from behavioral roles. Preview every definition, guardrail, testing, and catalog file. Ask for explicit approval with No as the default. Apply atomically and validate the persisted definition. Never overwrite an existing definition silently and never enable the new profile automatically.

## Boundaries

Advisory profile guidance is not mechanically enforced. Do not start a lifecycle phase, invent a CLI authoring group, scan source code, write credentials, or modify files outside the approved scope. This workflow never starts another workflow.

## Artifact ownership

Owns only the reviewed profile definition, guidance, guardrails, testing contract, and catalog entry in the selected scope, plus generated Poimen-owned native launchers where supported.

## Stop condition

Stop after persisted-state validation, cancellation with zero writes, or an actionable validation/conflict report.

## Failure behavior

Stop before writes for invalid scope, identity, metadata, ownership, or conflicts. Report an actionable correction and never claim creation, activation, or enforcement.
