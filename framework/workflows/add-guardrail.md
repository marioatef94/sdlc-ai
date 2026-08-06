---
scope: framework
workflow: add-guardrail
kind: maintenance
status: draft
owner_role: engineering-governance-owner
version: 0.2.0
load: skill
---

# Workflow contract: add-guardrail

Neutral source contract for human-reviewed, scope-aware guardrail authoring without
starting delivery lifecycle work.

## Usage

`/<namespace>-add-guardrail [--scope global|project] <request>`

- Accepted scope values are exactly `global` and `project`.
- Omitted `--scope` resolves to `global`; explicit `--scope global` is equivalent.
- `--scope project` selects only the active configured repository.
- Reject an unknown value, a missing value, or multiple conflicting scope values before
  any write. Show this usage and the two valid values.
- Never infer project scope from wording and never fall back between scopes.
- Global means reusable Poimen universal guardrail source (`scope: universal`); it never
  means a machine-wide or user-home installation.

Examples:

`/poimen-add-guardrail "require evidence for generated migrations"`

`/poimen-add-guardrail --scope project "prohibit direct production database access"`

## Purpose

Create or revise a guardrail with deterministic global-versus-project ownership while
preserving restrictive precedence, ID integrity, enforcement honesty, validation, and
durable context.

## Invocation ownership

Explicitly human-invoked only; one maintenance workflow per invocation. It is not eligible
for implicit invocation, cannot be started by another workflow, and never starts another workflow.

## Preconditions

After parsing scope, resolve the active namespace and repository identity. Global scope
is available only in a real Poimen framework source checkout verified by
`framework/poimen.yaml`, `framework/workflows/catalog.yaml`,
`framework/guardrails/catalog.yaml`, and `package.json`. Generated runtime snapshots,
installed packages, dependency caches, local state, and user-home configuration do not
qualify. When unavailable, stop without writes, explain global's meaning, and mention
`--scope project` without choosing it.

Project scope requires a configured active repository and locked namespace. In workspace
mode it applies only where explicitly invoked; registered source repositories remain
read-only. Missing or ambiguous project identity stops without writes.

## Inputs

Human request and arguments; active namespace and repository identity; universal
guardrail catalog and category rules; project guardrail document; related contracts,
tests, public docs, and evidence records.

## Required context

Global: `guardrails/catalog.yaml`, all category IDs and rule IDs, the matching category
file, `guardrails/core.yaml`, `guardrails/core.md`, and selection/injection contracts
only when materially affected. Project: the active `.<namespace>-project/guardrails.md`,
canonical category IDs, applicable universal/profile rules, project manifest, and the
evidence model. Load project knowledge only through matching index triggers.

## Guardrail selection

No delivery-task guardrail selection is produced. The Core Guardrail Kernel
(`guardrails/core.yaml`) still binds every action.

## Allowed reads

Global may inspect authoritative framework identity, universal catalog/category files,
core/selection/injection guidance, affected neutral workflows/adapters, focused tests,
public docs, and append-only decision/audit records.

Project may inspect the active project manifest and guardrail document, canonical
categories, applicable global/profile rules, enforcement evidence, and registered
external repositories only as read-only references.

## Allowed writes

Global may update `framework/guardrails/catalog.yaml`, the appropriate
`framework/guardrails/<category>.yaml`, supporting `framework/guardrails/*.md`, and
focused related tests/docs/decision/audit content only when materially required.

Project may update only the relevant sections of
`.<namespace>-project/guardrails.md`, preserving all existing project content and the
existing evidence model.

## ID, precedence, and routing rules

Global rules use the next non-colliding `PG-###` ID and retain `scope: universal`.
Record rule, canonical category, risk, minimum enforcement, recommended enforcement,
status, and owner. Reuse an existing category unless a new one is separately justified
and approved. Kernel placement is allowed only for human authority, safety, scope,
evidence integrity, or mandatory governance. A catalog declaration never proves actual
enforcement.

Project rules use the next non-colliding `PRJ-###` ID and reference an existing canonical
category. They may tighten global or profile guardrails but never weaken, replace, bypass,
or create an exception to a stricter rule. A weakening/bypass request stops for explicit
human review and is not reframed as a guardrail. Unimplemented enforcement is honestly
`ADVISORY` or `DEFERRED`.

Project scope never edits `framework/guardrails/**`, adds rules to the universal
catalog, writes `.<namespace>-local/`, modifies a registered external repository, or
writes user-home configuration. Global scope never writes project, local, generated
runtime, dependency-cache, or user-home state.

## Required execution sequence

1. Parse the human request.
2. Parse and validate `--scope`.
3. Resolve an omitted scope to `global`.
4. Resolve the active namespace and repository identity.
5. Validate that the requested scope is available in the current repository.
6. Inspect existing assets, IDs, categories, precedence, and enforcement evidence.
7. Detect naming, ID, path, precedence, and content conflicts.
8. Build an exact bounded mutation plan.
9. Show the resolved Scope, Files to create, Files to update, Files preserved, Native
   generated surfaces (normally none), and Validation that will run.
10. Ask for explicit human approval through selectable `Yes`/`No` options, defaulting to **Yes**.
11. Apply only the approved mutation plan.
12. Run focused validation.
13. Report EXECUTED, INSPECTED, PROPOSED, and UNAVAILABLE evidence separately.
14. Stop without starting another workflow.

## Prohibited actions

Weaken or bypass a stricter rule; claim enforcement without verified evidence; create
an exception implicitly; broaden scope; overwrite unrelated project guardrail content;
write credentials, local state, user-home state, or registered external repositories;
change lifecycle behavior; deploy; merge; start another workflow.

## Required role

`senior-engineer` with engineering-governance-owner review.

## Validation

Validate unique and correctly scoped IDs, canonical category membership, kernel
eligibility, restrictive precedence, required metadata, evidence classification,
preservation of existing project content, namespace paths, focused tests, deterministic
docs when changed, and absence of out-of-scope writes.

## Artifact ownership

Global owns the approved universal catalog/category change and only materially affected
supporting content required by PG-018. Project owns only the relevant tracked project guardrail sections
and evidence entries.

## Approval gate

Show the exact mutation plan and require explicit human approval before every write.
Use the native structured choice UI with Yes first, recommended, and selected by default;
never require a free-text yes/no response. Approval for one scope does not authorize another.

## Exit criteria

The resolved scope is reported; the next valid ID is used; category and placement are
valid; project rules only tighten; enforcement claims match evidence; unrelated content
is preserved; focused validation is honestly reported.

## Completion output

Report resolved scope, repository identity, IDs/categories, files created/updated/
preserved, validation evidence by status, enforcement limitations, and confirmation that
no lifecycle phase began.

## Phase-transition output

Structured `phase_result` recommending no automatic next workflow.

## Stop condition

Stop after the maintenance completion report. Never begin or recommend an automatic
workflow transition.

## Failure behavior

Invalid or conflicting scope, unavailable repository ownership, unclear risk, ID/path
collision, weakening/bypass request, rejected approval, or failed validation stops the
workflow without unapproved writes. Never silently fall back to another scope.
