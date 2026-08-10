---
scope: framework
workflow: add-skill
kind: maintenance
status: draft
owner_role: engineering-governance-owner
version: 0.2.0
load: skill
---

# Workflow contract: add-skill

Neutral source contract for human-reviewed, scope-aware skill authoring. It adds or
revises a reusable framework workflow or a tracked skill owned by the active configured
repository without starting delivery lifecycle work.

## Usage

`/<namespace>-add-skill [--scope global|project] <request>`

- Accepted scope values are exactly `global` and `project`.
- Omitted `--scope` resolves to `global`; explicit `--scope global` is equivalent.
- `--scope project` selects only the active configured repository.
- Reject an unknown value, a missing value, or multiple conflicting scope values before
  any write. Show this usage and the two valid values.
- Never infer project scope from request wording and never fall back between scopes.
- Global means reusable Poimen framework source (`scope: framework`); it never means a
  machine-wide or user-home installation.

Examples:

`/poimen-add-skill "create a dependency-audit skill"`

`/poimen-add-skill --scope project "create a release-readiness skill"`

## Purpose

Create or revise a provider-neutral skill contract while keeping its owner, generated
adapter surfaces, documentation, validation, and durable context synchronized.

## Invocation ownership

This maintenance workflow itself: Explicitly human-invoked only; one maintenance workflow
per invocation. It is not eligible for implicit invocation, cannot be started by another
workflow, and never starts another workflow. This governs the workflow's own invocation
only, distinct from the invocation mode of the skill it authors — see "Skill invocation
mode".

## Skill invocation mode

A skill created or revised by this workflow is contextual by default: the coding agent's
native skill discovery decides when it is relevant, driven by a high-quality `description`.
Explicit-only invocation is available only when the human request specifically asks for a
human-only skill, and only for an adapter whose current documented mechanism actually
supports disabling implicit invocation (recorded per-adapter in
`framework/adapters/capabilities.yaml`, e.g. Claude Code's `disable-model-invocation`
frontmatter field). When no verified mechanism exists for an enabled adapter, generate that
adapter's native surface as contextual and report the limitation honestly rather than
asserting an unverified restriction. This choice never changes the fact that the created
skill never starts a lifecycle phase or another workflow on its own.

## Preconditions

After parsing scope, resolve the active namespace and repository identity. Global scope
is available only in a real Poimen framework source checkout verified by authoritative
source files: `framework/poimen.yaml`, `framework/workflows/catalog.yaml`,
`framework/guardrails/catalog.yaml`, and `package.json`. A generated runtime snapshot,
installed package, dependency cache, local directory, or user-home configuration is not
a source checkout. When unavailable, stop without writes, explain global's meaning, and
offer `--scope project` without selecting it automatically.

Project scope requires a configured active repository with a locked namespace and
tracked `.<namespace>-project/` ownership. In workspace mode it applies only where the
workflow was explicitly invoked; registered source repositories remain read-only.
Missing or ambiguous project identity stops without writes.

## Inputs

Human request and arguments; active namespace and repository identity; global workflow
catalog and contracts; project skill catalog when present; adapter descriptors;
guardrail catalog; focused tests and public documentation.

## Required context

For global scope load `workflows/catalog.yaml`, matching `workflows/*.md`, adapter
descriptors/rendering contracts, `guardrails/catalog.yaml`, and `guardrails/core.md`.
For project scope load `templates/project-skills-catalog.yaml`,
`templates/project-skill.md`, the active project's `skills/catalog.yaml` when present,
enabled-adapter declarations, and built-in workflow IDs. Load project knowledge only
through matching index triggers.

## Guardrail selection

No delivery-task guardrail selection is produced. The Core Guardrail Kernel
(`guardrails/core.yaml`) still binds every action.

## Allowed reads

Global: authoritative framework identity files, workflow and guardrail catalogs,
neutral contracts, adapter descriptors/renderers, focused tests, public docs, and
append-only decision/audit records.

Project: the active configured repository's project manifest, project skill catalog and
contracts, built-in workflow IDs, enabled-adapter descriptors and planned native files,
plus the runtime templates. Registered external repositories are read-only references.

## Allowed writes

Global may update `framework/workflows/catalog.yaml`,
`framework/workflows/<skill-id>.md`, relevant adapter declarations, focused
renderer/materialization tests, public documentation, and required decision/audit
records. Use the neutral contract as authority and the active namespace only for
adopter-facing names.

Project may update only `.<namespace>-project/skills/catalog.yaml`,
`.<namespace>-project/skills/<skill-id>.md`, and supported native thin launchers for
currently enabled adapters, such as `.claude/skills/<namespace>-<skill-id>/SKILL.md`,
`.agents/skills/<namespace>-<skill-id>/SKILL.md`, its optional
`agents/openai.yaml`, or `.gemini/commands/<namespace>-<skill-id>.toml` when that
adapter contract supports the surface. Contract paths in the project catalog are
relative to the project skills directory.

## Collision and routing rules

The project catalog records at least `catalog_version`, skill ID, title,
`scope: project`, relative contract path, namespace-prefixed native invocation, status,
and owner role. Reject duplicate global workflow IDs, duplicate project skill IDs,
collisions with built-in workflow IDs or native invocations, mixed namespaces, and path
conflicts. Existing native files that differ from a fresh render are drift conflicts;
never overwrite them silently. Unsupported surfaces are reported as unavailable, not
simulated.

Project scope never edits `framework/workflows/**`, writes to
`.<namespace>/workflows/`, `.<namespace>-local/`, a registered external repository,
an installed package, dependency cache, or user home. Global scope never writes local,
project-owned, generated-runtime, or user-home state.

## Required execution sequence

1. Parse the human request.
2. Parse and validate `--scope`.
3. Resolve an omitted scope to `global`.
4. Resolve the active namespace and repository identity.
5. Validate that the requested scope is available in the current repository.
6. Inspect existing assets, IDs, invocations, and enabled adapters.
7. Detect naming, ID, invocation, drift, and path conflicts.
8. Build an exact bounded mutation plan.
9. Show the resolved Scope, Files to create, Files to update, Files preserved, Native
   generated surfaces, and Validation that will run.
10. Ask for explicit human approval through selectable `Yes`/`No` options, defaulting to **Yes**.
11. Apply only the approved mutation plan.
12. Run focused validation.
13. Report EXECUTED, INSPECTED, PROPOSED, and UNAVAILABLE evidence separately.
14. Stop without starting another workflow.

## Prohibited actions

Start a delivery lifecycle phase; modify lifecycle order or behavior; silently broaden
scope; create agent-specific policy without a neutral contract; weaken this maintenance
workflow's own explicit-only invocation; assert an unverified native invocation-mode
restriction as enforced for a skill it creates; overwrite drift; write credentials or
secrets; write local/user-home state; modify registered external repositories; deploy;
merge.

## Required role

`senior-engineer` with engineering-governance-owner review.

## Validation

Validate catalog and contract syntax, unique IDs and invocations, namespace rendering,
exact adapter paths, invocation-mode policy (contextual by default; explicit-only only
when requested and adapter-verified), drift behavior, runtime inventory,
focused tests, deterministic generated documentation when changed, and absence of
out-of-scope writes. Distinguish mocked adapter scenarios from real native runtimes.

## Artifact ownership

Global owns the approved neutral workflow/catalog change and synchronized generated
tests/docs required by PG-018. Project owns the tracked project catalog/contract and its thin generated
launchers; policy remains only in the tracked project contract.

## Approval gate

Show the exact mutation plan and require explicit human approval before every write.
Use the native structured choice UI with Yes first, recommended, and selected by default;
never require a free-text yes/no response. Approval for one scope does not authorize another.

## Exit criteria

The resolved scope is reported; ownership is deterministic and non-overlapping; the
neutral contract and catalog agree; supported enabled adapters materialize only their
native surfaces; manual-only semantics remain; conflicts are unresolved rather than
overwritten; focused validation is honestly reported.

## Completion output

Report resolved scope, repository identity, files created/updated/preserved, generated
and unavailable adapter surfaces, validation evidence by status, remaining limitations,
and confirmation that no lifecycle phase began.

## Phase-transition output

Structured `phase_result` recommending no automatic next workflow.

## Stop condition

Stop after the maintenance completion report. Never begin or recommend an automatic
workflow transition.

## Failure behavior

Invalid or conflicting scope, unavailable repository ownership, unclear purpose,
collision, drift, unsupported adapter behavior, rejected approval, or failed validation
stops the workflow without unapproved writes. Never silently fall back to another scope.
