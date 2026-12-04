---
scope: framework
adapter: claude-code
renders: settings
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Rendering contract: Claude Code root and settings files

Deterministic rules for the two Claude-native non-skill outputs. A materializer must
not invent native structure beyond these rules.

## CLAUDE.md (repo root)

Source template: `.poimen/adapters/claude-code/templates/CLAUDE.md`.

- Rendered content is exactly the template's managed section: the Markdown markers
  around a single `@AGENTS.md` import line. Nothing else is generated.
- Absent file → create it with only that content (`create_strategy: managed-section`).
- Existing user CLAUDE.md → insert the managed section, preserving all user content
  byte-for-byte; if an equivalent `@AGENTS.md` import already exists anywhere in the
  file, **emit nothing** and report "already imported".
- Managed content identification: the `poimen:managed` Markdown markers.
- Reconciliation: `replace-managed-content` inside the markers only; drift/conflict →
  `report-conflict`; removal → `remove-managed-section`.

## .claude/settings.json

Source template: `.poimen/adapters/claude-code/templates/settings.json`.

- JSON carries no markers: **ownership is the key inventory declared by the template**
  (currently `permissions.deny` and one `hooks.PostToolUse` entry). The renderer emits only template-declared keys.
- Absent file → create with exactly the template keys; existing file → deep-merge:
  Poimen-owned keys written, all user keys (permissions, hooks, and anything else)
  preserved unchanged.
- A Poimen-owned key whose value a human changed is drift → `report-conflict`; user
  keys are never reported as drift.
- The `hooks.PostToolUse` entry runs `poimen context summary-hook`, which shows the
  engineer each ended phase's summary. It is appended beside user hooks, never twice.
  A deleted entry is restored by the next materialization; to switch the hook off, set
  `"env": { "POIMEN_SUMMARY_HOOK": "off" }` in `.claude/settings.json` or
  `.claude/settings.local.json`.
- Never rendered here: credentials, machine-local state, model ids, or any other hook
  (those need verified syntax and explicit human approval).
- Removal: `remove-managed-section` semantics = remove only Poimen-owned keys; the
  file itself and user keys remain.
