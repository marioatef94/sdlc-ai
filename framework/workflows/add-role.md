# Add role workflow

## Purpose

Create a reusable behavioral perspective or responsibility contract without treating it as a technology profile or lifecycle phase.

## Invocation ownership

Explicitly human-invoked only. It is never inferred, never implicitly invoked, and never starts another workflow.

## Invocation

Explicitly human-invoked only through the current coding agent's native `{{commands.skill_prefix}}-add-role` form. Arguments are `[--scope global|project] <request>`; scope defaults to `global`.

## Preconditions

Load the Core Guardrail Kernel, the role catalogs, and the selected destination. Validate a lower-case kebab-case identifier, metadata, applicable workflow references, conflicts, and destination ownership.

## Required behavior

Collect the requested responsibility and scope. Validate that the role is additive, does not replace a core role, and is not confused with a technology profile. Preview every file and catalog entry. Ask for explicit approval with No as the default. Apply the complete change atomically, then validate the persisted catalog and files. Never overwrite an existing definition silently.

## Boundaries

Do not start a lifecycle phase, create an executable CLI resource group, claim mechanical enforcement, write credentials, or modify files outside the approved scope. This workflow never starts another workflow.

## Artifact ownership

Owns only the reviewed role contract and catalog entry in the selected global or project scope, plus generated Poimen-owned native launchers where supported.

## Stop condition

Stop after persisted-state validation, cancellation with zero writes, or an actionable validation/conflict report.

## Failure behavior

Stop before writes for invalid scope, identity, metadata, ownership, or conflicts. Report an actionable correction and never claim creation or verification.
