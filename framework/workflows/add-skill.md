---
scope: framework
workflow: add-skill
kind: maintenance
status: deprecated
owner_role: engineering-governance-owner
version: 0.4.0
load: skill
---

# Workflow contract: add-skill (superseded)

Superseded by decision D-060: custom-skill management is CLI-only. This workflow is
no longer present in `framework/workflows/catalog.yaml`, is no longer catalogued for
any adapter, and is no longer materialized into any native launcher
(`/poimen-add-skill`, `$poimen-add-skill`, or equivalent) for newly configured
projects. It is retained only as a historical/reference contract; do not reintroduce
it into the catalog or any adapter's materialization list.

The authoritative custom-skill management surface is the `poimen skill` CLI command
group (`poimen skill add|list|remove`), documented in `README.md` and the generated
public documentation. Everything below describes the retired agent-native redirect
contract and is preserved for historical reference only.

---

Neutral source contract for human-reviewed, scope-aware custom-skill authoring. It
never performs a filesystem write itself: it directs the invoking human or agent to
the `poimen skill` CLI command group, which is the sole authoritative implementation
of skill authoring, canonical storage, and native materialization.

## Usage

`/<namespace>-add-skill [--scope global|project] <request>`

- Accepted scope values are exactly `global` and `project`.
- Omitted `--scope` resolves to `global`; explicit `--scope global` is equivalent.
- `--scope project` selects only the active configured repository.
- Reject an unknown value, a missing value, or multiple conflicting scope values before
  any write. Show this usage and the two valid values.
- Never infer project scope from request wording and never fall back between scopes.
- Global means a per-user, cross-project Poimen home (`POIMEN_HOME`, default
  `~/.poimen`, overridable via the `POIMEN_HOME` environment variable); it never means
  an installed Poimen package directory, framework source, or `node_modules/**`.

Examples:

`poimen skill add --scope global --path "<path>" --name "<name>"`

`poimen skill add --scope project --path "<path>" --name "<name>"`

## Purpose

Create or revise a provider-neutral custom skill while keeping its owner, generated
adapter surfaces, and evidence honest — by delegating the entire operation to
`poimen skill add`, `poimen skill list`, and `poimen skill remove` rather than having
an agent mutate framework or project files directly.

## Invocation ownership

This maintenance workflow itself: Explicitly human-invoked only; one maintenance workflow
per invocation. It is not eligible for implicit invocation, cannot be started by another
workflow, and never starts another workflow. This governs the workflow's own invocation
only, distinct from the invocation mode of the skill it authors — see "Skill invocation
mode".

## Skill invocation mode

A skill created or revised through `poimen skill add` is contextual by default: the
coding agent's native skill discovery decides when it is relevant, driven by a
high-quality `description`. Explicit-only invocation is available only when the human
request specifically asks for a human-only skill, and only for an adapter whose current
documented mechanism actually supports disabling implicit invocation (recorded
per-adapter in `framework/adapters/capabilities.yaml`, e.g. Claude Code's
`disable-model-invocation` frontmatter field). When no verified mechanism exists for an
enabled adapter, the materialized native surface remains contextual and the limitation
is reported honestly rather than an unverified restriction being asserted. This choice
never changes the fact that the created skill never starts a lifecycle phase or another
workflow on its own.

## Preconditions

After parsing scope, direct the human or invoking agent to run `poimen skill add`
(interactively, or non-interactively with `--scope`, `--path`, `--name`, and optional
`--request`). Global scope requires no verified Poimen source checkout, no
installed-package write access, and no elevated privileges: it only requires a
writable `POIMEN_HOME` (default `~/.poimen`). Project scope requires a configured active
repository with a locked namespace and tracked `.<namespace>-project/` ownership; in
workspace mode it applies only where the workflow was explicitly invoked, and
registered source repositories remain read-only. Missing or ambiguous project identity
stops without writes.

## Inputs

Human request and arguments; active namespace and repository identity when scope is
`project`; the existing global and project custom-skill inventories; the set of
currently configured coding agents; focused tests and public documentation.

## Required context

For either scope, defer to `poimen skill add`'s own resolution: it reads the global
skills store under `POIMEN_HOME`, and for project scope the active
`.<namespace>-project/skills/` inventory and the tracked list of enabled coding agents.
This contract itself loads no additional framework or project state, since it performs
no write.

## Guardrail selection

No delivery-task guardrail selection is produced. The Core Guardrail Kernel
(`guardrails/core.yaml`) still binds every action.

## Allowed reads

Global: the global skills store under `POIMEN_HOME`, and the enabled-adapter set of
the repository the CLI is invoked from (materialization targets, not framework
source). Project: the active configured repository's project manifest, its
`.<namespace>-project/skills/` inventory, and enabled-adapter declarations.
Registered external repositories are read-only references.

## Allowed writes

This contract makes no writes; only `poimen skill add`/`poimen skill remove` write,
and only into: global — `<POIMEN_HOME>/skills/<skill-id>/skill.yaml` and
`<POIMEN_HOME>/skills/<skill-id>/instructions.md`, plus every currently configured
coding agent's native materialization (Claude Code's
`.claude/skills/<skill-id>/SKILL.md`; the shared portable
`.agents/skills/<skill-id>/SKILL.md` for Codex, Gemini CLI, Antigravity CLI, and
GitHub Copilot); project — the equivalent canonical pair under
`.<namespace>-project/skills/<skill-id>/`, plus the same native materialization
surfaces for currently enabled adapters. `<packageRoot>/framework/**` and
`node_modules/**` are never written by either scope.

## Collision and routing rules

The canonical `skill.yaml` records at minimum `id`, `name`, `description`, `scope`,
`status`, invocation behavior, and import provenance.
Reject collisions with built-in workflow IDs or native invocations, mixed namespaces, and path conflicts. Existing
native files that differ from a fresh render — and were not themselves written by
Poimen — are drift/foreign-file conflicts; the whole `poimen skill add` operation fails
atomically rather than overwriting them or partially succeeding across adapters.
Unsupported surfaces are reported as unavailable, not simulated.

Project scope never edits `framework/workflows/**`, writes to
`.<namespace>/workflows/`, `.<namespace>-local/`, a registered external repository,
an installed package, dependency cache, or user home. Global scope never writes local,
project-owned, generated-runtime, or user-home state outside `POIMEN_HOME` itself.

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

Every step above is performed by `poimen skill add`/`poimen skill remove`, not by this
contract directly.

## Prohibited actions

Start a delivery lifecycle phase; modify lifecycle order or behavior; silently broaden
scope; create agent-specific policy without a neutral contract; weaken this maintenance
workflow's own explicit-only invocation; assert an unverified native invocation-mode
restriction as enforced for a skill it creates; overwrite drift; write credentials or
secrets; write local/user-home state outside `POIMEN_HOME`; modify registered external
repositories or `framework/**` source; deploy; merge.

## Required role

`senior-engineer` with engineering-governance-owner review.

## Validation

Validate canonical `skill.yaml`/`instructions.md` syntax, unique IDs and invocations,
namespace rendering, exact adapter paths, invocation-mode policy (contextual by
default; explicit-only only when requested and adapter-verified), drift behavior,
runtime inventory, focused tests, and absence of out-of-scope writes. Distinguish
specified (the plan), materialized (files actually written), and runtime-verified
(never claimed just because a file was written) evidence.

## Artifact ownership

Global owns the canonical skill under `POIMEN_HOME` and its synchronized native
materializations. Project owns the tracked canonical skill under
`.<namespace>-project/skills/<skill-id>/` and its thin native materializations; policy
remains only in the tracked project contract.

## Approval gate

Show the exact mutation plan and require explicit human approval before every write.
Use the native structured choice UI with Yes first, recommended, and selected by default;
never require a free-text yes/no response. Approval for one scope does not authorize another.

## Exit criteria

The resolved scope is reported; ownership is deterministic and non-overlapping; the
canonical skill and its native materializations agree; supported enabled adapters
materialize only their native surfaces; manual-only semantics remain; conflicts are
unresolved rather than overwritten; focused validation is honestly reported.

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
