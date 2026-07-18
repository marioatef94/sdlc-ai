---
scope: framework
adapter: claude-code
renders: workflow
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Rendering contract: neutral workflow → Claude Code skill

Deterministic rules for materializing one neutral workflow contract
(`.poimen/workflows/<workflow>.md`) into one Claude-native skill:

```text
.claude/skills/<skill-name>/SKILL.md
```

`<skill-name>` comes from `.poimen/workflows/catalog.yaml → workflows.<id>.claude_invocation`
with the leading `/` removed (e.g. `/poimen-plan` → `poimen-plan`). A materializer must
not invent native structure beyond these rules.

## Required frontmatter (exact)

```yaml
name: "<skill-name>"                # e.g. poimen-plan
description: ""                     # derivation below
disable-model-invocation: true      # mandatory, literal — manual-only contract
```

- `description` = the first sentence of the contract's **Purpose** section, prefixed
  with the neutral phase label when the workflow is a delivery phase (e.g.
  "Poimen phase 4 (plan): …"). One sentence; no invented text.
- No `allowed-tools` grant is emitted by default (it grants without approval; it does
  not restrict). Restrictions, when required, come from settings rendering.

## Body structure (fixed section order)

| Skill section | Source in the neutral contract | Verbatim or summarized |
|---|---|---|
| Provenance header | generated comment (see "Managed content") | generated |
| Purpose | Purpose | verbatim |
| Preconditions | Preconditions (incl. the lifecycle preflight reference) | verbatim |
| Required context | Required context — rendered as a load list of framework file **paths** (loaded on invocation; never inlined/copied into the skill) | path list, verbatim paths |
| Allowed actions | Allowed reads + Allowed writes | verbatim |
| Prohibited actions | Prohibited actions | verbatim — never softened or abbreviated |
| Procedure | Purpose + Exit criteria, ordered as steps | summarized (only section where summarizing is allowed) |
| Output artifact | Artifact ownership + Allowed writes artifact path | verbatim path, one-line description |
| Approval gate | Approval gate | verbatim |
| Phase transition | the `phase_result` block schema from `.poimen/governance/lifecycle.md` | verbatim block, included literally |
| Stop condition | Stop condition — rendered as the skill's final, imperative instruction ("Stop here. Do not begin <next phase>.") | verbatim + fixed closing sentence |
| Failure behavior | Failure behavior | verbatim |

Rules:

- Everything except **Procedure** is generated verbatim from the contract; the
  procedure summary must not introduce steps absent from the contract.
- Codex-native syntax (`$poimen-*`, `allow_implicit_invocation`) never appears.
- Invocation is documented as `/<skill-name>`.

## Managed content identification

The entire SKILL.md is Poimen-owned generated content. Line 1 after frontmatter is the
provenance marker:

```markdown
<!-- poimen:generated source=.poimen/workflows/<workflow>.md renderer=claude-code/workflow-rendering -->
```

Reconciliation compares against a fresh render; any difference is drift
(`conflict_strategy: report-conflict`); unmodified files are regenerated only when the
source contract changed (`reconcile_strategy: replace-managed-content`, previewed).
