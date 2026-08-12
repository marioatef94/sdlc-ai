# Add role workflow

## Deprecation notice

Deprecated as a promoted extension mechanism (decision D-051, "Governed core with native
coding-agent delegation"). This workflow, its catalog entry, and any already-generated
native launchers remain fully functional — nothing here is removed, and no existing
project-owned role content is deleted. New adoptions should not be steered toward custom
specialist roles: for ordinary specialist expertise, prefer `poimen skill add` (contextual
by default) or the active coding agent's own reasoning/native subagents. Built-in lifecycle
roles (`framework/roles/catalog.yaml`, `type: core`) are unaffected and remain mandatory.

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
