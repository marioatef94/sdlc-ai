---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Guardrail Selection — the Effective Guardrail Set

Every explicit lifecycle execution produces an **Effective Guardrail Set**: the resolved
set of guardrail rules in force for that execution. Selection is computed at explicit
phase invocation and is never recomputed inside a running phase — a change to the
catalog, project rules, profiles, or context strategy affects the **next** explicit
lifecycle execution, never one already running.

## Selection inputs

Selection considers all of the following — never phase alone:

| Input | Source |
|---|---|
| phase | the invoked workflow contract |
| task state | `{{paths.tasks}}/<id>/manifest.yaml` (lifecycle, phases, approvals) |
| risk | `manifest.yaml → risk.classification` and per-rule `risk` |
| operation | the operations the phase will actually perform (reads, writes, external calls, evidence runs) |
| profile | `project.yaml → profiles.enabled[]` → each profile's `guardrails.md` |
| integrations | `project.yaml → capabilities` (enabled capabilities and their permission policy) |
| environment | `project.yaml → environment_policy` |
| project rules | `{{paths.project}}/guardrails.md` |

## Selection procedure

1. **Start from the Core Guardrail Kernel** (`guardrails/core.yaml`). The kernel is
   included in every Effective Guardrail Set, unconditionally. No context strategy
   (including cost-optimized), no phase, no risk level, and no selection decision may
   exclude a kernel rule.
2. **Select applicable categories** from the catalog index (`guardrails/catalog.yaml`)
   by concern, using the selection inputs. Categories are reusable concerns, not
   lifecycle phases: a category applies whenever its concern is touched by the
   execution (e.g. `integrations-and-security` applies to any execution that may
   contact an external system, regardless of phase).
3. **Filter rules** within selected categories by the selection inputs (e.g. a rule
   whose concern cannot arise in this execution may be filtered out — kernel rules are
   never filtered).
4. **Merge project rules** from `{{paths.project}}/guardrails.md`.
5. **Merge profile rules** from each enabled profile's `guardrails.md`.
6. **Validate the kernel**: confirm every kernel rule is present in the resulting set.
7. **Record the selection** in the task manifest as references (see
   "Persistence" below) — never as copied rule bodies.

Precedence within the merged set follows `core.md`: the most restrictive applicable
guardrail wins; project and profile rules may tighten canonical rules, never weaken
them; conflicts are reported to the human, never resolved silently.

## Persistence — references, never bodies

Canonical guardrail bodies live only in the category files, profile guardrail files,
and the project guardrails file. The task records **references**:

- `guardrails.catalog_version` and `guardrails.catalog_hash` — the exact catalog the
  selection was made from (the hash is computed by tooling over the catalog index plus
  every category file, in index order). `poimen context resolve` prints both values;
  copy them, never compute or invent them.
- `guardrails.selected_categories[]` — selected category ids.
- `guardrails.selected_rules[]` — selected rule ids (canonical, profile, and project).
- `guardrails.selection_reasons[]` — why each non-obvious selection or filter decision
  was made.
- `guardrails.conflicts[]` — detected conflicts between layers; resolution is always
  `reported`, never silent.
- `guardrails.exceptions[]` — human-granted exceptions (grantor is never an AI;
  scope and expiry recorded; kernel-protected concerns are never exception-eligible —
  see `core.md → Exceptions`).

Runtime expansion of references into full rule text is machine-local and task-scoped
(see `injection.md`); expanded guardrail files are never committed and never duplicated
into project or task artifacts.

## Context-mode interaction

Under the `cost-optimized` context strategy, optional context may be reduced — but guardrail
selection is **not optional context**. Both modes produce a complete Effective
Guardrail Set; the kernel guarantees that human authority, safety, scope, evidence,
and mandatory governance survive every mode and every selection.
