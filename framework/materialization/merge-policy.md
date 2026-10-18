---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Poimen Materialization Merge & Removal Policy

Binding rules for the future configuration and initialization workflows (and the
not-yet-implemented materializers) when they create, update, or remove generated files
in an adopting repo. This is a specification of future behavior — nothing is
materialized at the framework-source stage.

Declarations: core outputs in `.poimen/materialization/core.yaml`; adapter-native
outputs in each `.poimen/adapters/<agent-id>/adapter.yaml`.

## Universal rules (binding on every materializer)

1. **Preview, then apply.** Every change — create, merge, section update, removal — is
   shown to the human as an exact diff before anything is written. Human rejection of a
   proposed change means **zero writes** for that change.
2. **Preserve user-owned content.** Anything outside a Poimen-managed section, or in a
   file Poimen did not declare, is user-owned and preserved verbatim. Never replace an
   entire user-owned file merely to update a Poimen-managed section.
3. **Idempotent.** Rerunning the identical configuration produces **no changes** — a
   correct existing file/section is left untouched, byte for byte.
4. **Conflicts stop.** Content Poimen would write conflicting with content a human wrote
   is reported (`report-conflict`) and requires explicit human resolution; it is never
   auto-resolved in either direction.
5. **Removal removes only Poimen-owned content.** Disabling an adapter or removing
   Poimen never deletes unrelated user configuration, and never deletes committed
   project history (standalone tracked tasks, approved knowledge) without an explicit
   human decision.
6. **No secrets.** Generated files never contain credentials, tokens, private keys, or
   secret values (PG-007); a merge that would import a secret-looking value into a
   Poimen-managed area is a reportable conflict.

## Strategy vocabulary (central, authoritative)

Every generated or managed file declares **four explicit lifecycle strategies** — no
single ambiguous `strategy` field that would apply differently on creation and rerun:

```yaml
create_strategy: ""     # behavior on FIRST materialization
reconcile_strategy: ""  # behavior on every subsequent run over correct/updatable state
conflict_strategy: ""   # behavior on detected drift or colliding human/Poimen content
removal_strategy: ""    # behavior when the owner (adapter or Poimen) is removed
```

Allowed values (only these; declared per file in `.poimen/materialization/core.yaml`
and in each adapter's `generated_files`):

| Value | Meaning |
|---|---|
| `create` | Write the whole file when absent; never overwrite an existing file at creation time |
| `managed-section` | Create the file with a Poimen-managed section, or insert the marked section into an existing file, leaving all other content untouched |
| `deep-merge` | Create the file when absent; otherwise merge only Poimen-owned keys/tables (structured formats), preserving all user keys |
| `preserve` | Leave existing content untouched (report-only reconciliation; nothing is written) |
| `replace-managed-content` | Regenerate only the Poimen-owned content (marked section, owned keys, or wholly-owned generated file body) to match the rendered contract, previewed first |
| `report-conflict` | Stop for that file, show both sides, require explicit human resolution — never auto-resolve |
| `remove-managed-section` | Remove only the Poimen-managed section/keys (with markers where applicable), leaving user content |
| `remove-owned-file` | Delete a wholly Poimen-owned generated file when unmodified; a human-modified file falls back to `explicit-human-decision` |
| `explicit-human-decision` | Take no action without an explicit human decision |

For every generated or managed file the four strategies together must make behavior
deterministic for all six lifecycle events: **first creation** (`create_strategy`),
**subsequent reconciliation** (`reconcile_strategy`), **detected drift** and
**conflict** (`conflict_strategy` — drift inside Poimen-owned content is reported with
a previewed reconciliation proposal; colliding claims always stop), **adapter removal**
(`removal_strategy`), and **human rejection** (universal rule 1 — zero writes,
recorded, re-presented on rerun; never a per-file variant).

## Managed sections (text formats)

Stable markers (declared in `core.yaml → managed_section_markers`):

```text
Markdown:      <!-- poimen:managed:start -->  …  <!-- poimen:managed:end -->
#-comment text (.gitignore):  # poimen:managed:start  …  # poimen:managed:end
```

- Exactly one Poimen-managed section per file; nested or duplicate markers are a
  reported conflict.
- Updates replace only the content between the markers.
- Markers themselves are Poimen-owned; a file whose markers were hand-edited or
  half-deleted is drifted (see below).

## Format-appropriate handling (structured formats)

Never insert Markdown or comment markers into structured configuration formats.
Ownership is tracked by **key/table inventory** derived from the source template:

| Format | Handling |
|---|---|
| JSON (e.g. `.claude/settings.json`) | Deep-merge by key. Poimen owns only the keys its source template declares; user keys are preserved. JSON accepts no comments — ownership comes from the template inventory, not markers. |
| YAML (e.g. `.poimen-project/project.yaml`) | Deep-merge by key, same inventory rule. Comments in Poimen-created YAML files are regenerated with the file; in user-owned YAML files Poimen does not rewrite unrelated content. |
| TOML (e.g. `.codex/config.toml`) | Merge by table/key. Poimen owns only the tables/keys its adapter template declares (e.g. `[agents]` baseline, `[mcp_servers.<poimen-declared>]`); all other tables are user-owned and preserved. |

A structured-format key owned by Poimen but changed by a human is **drift**; a key both
Poimen and the user want with different values is a **conflict**.

## Behavior per pre-existing file

| Existing file | Behavior |
|---|---|
| `AGENTS.md` (user-authored) | Preserve verbatim; append/update only the Poimen-managed section (Markdown markers). Never rewrite user prose. Owner: core. |
| `CLAUDE.md` (user-authored) | Owner: claude-code adapter. Preserve user content; add only the minimal Poimen-managed section that imports `@AGENTS.md`. If an equivalent import already exists, change nothing. |
| `.claude/settings.json` | JSON deep-merge; Poimen writes only the keys its adapter template declares (permission/hook entries it owns). Existing user permissions, hooks, and other keys are preserved. Divergent values on Poimen-owned keys → report-conflict. |
| `.codex/config.toml` | TOML merge; Poimen writes only its declared tables/keys (e.g. the `[agents]` safe baseline, Poimen MCP server entries). Provider/auth fields are never written (they are prohibited in project config). User tables preserved. |
| `.gitignore` | Managed section with `#` markers containing the `.poimen-local/` ignore. If the user already ignores `.poimen-local/` outside the section, report it and add nothing redundant. |
| User-owned content generally | Untouched, unmoved, unreformatted. Poimen edits nothing it does not own. |
| Existing Poimen-managed content (matches expected) | Left byte-identical (idempotency). |
| Drifted managed content (human edited inside a Poimen-owned section/key, or a wholly generated file without ledger proof — see below) | Report drift with a diff; propose the reconciled content; apply only on human approval. Never silently overwrite the human edit, never silently keep it as Poimen truth. |
| Conflicting content (user and Poimen claims collide) | `report-conflict`: stop that file, show both sides, require explicit human resolution. |

## Generated-file ledger and upgrade classification

Wholly generated files (native skills, workers, rendered policy/config/command
files) are tracked in the committed generated-file ledger
`.poimen/generated-files.yaml`: for each file, its owner, renderer, source
contract, the line-ending-normalized sha256 of what Poimen last wrote, and the
CLI version that wrote it. The ledger is provenance, not configuration; it is
rewritten only when a recorded hash changes, so reruns are byte-idempotent.

A matching CLI version is never treated as proof that generated files are
identical: every run compares content. Each existing generated file that
differs from the fresh render is classified:

| Classification | Evidence | Behavior |
|---|---|---|
| known generated change | file hash equals the ledger record | `replace-managed-content`: previewed `UPDATE` to the current render |
| local modification | ledger record exists, file hash differs | `report-conflict` with a diff; explicit per-file resolution |
| unverified provenance | no ledger record (or invalid ledger) | `report-conflict` with a diff; never assumed to be Poimen output |

Explicit per-file resolution (`poimen upgrade --workspace <path> --resolve
<file>=generated|keep`): `generated` replaces the file with the current render
after staging a verbatim backup under `.poimen-local/upgrade-backups/` in the
same atomic apply; `keep` leaves the file unchanged for that run only and keeps
its previous ledger record, so it is reported again on the next upgrade.
Neither applies to non-generated blockers (malformed markers, invalid
JSON/YAML), which require manual repair. Dry-run writes nothing, including the
ledger and backups. No migration history is inferred: a workspace created
before the ledger existed records only files that already match the current
render, and its drifted files stay `unverified provenance` until resolved.

## Adapter removal (disable an agent)

1. Preview the full removal set: every file/section the adapter's descriptor declares
   as adapter-owned, plus its Poimen-managed sections in shared files.
2. Remove **only** that content: delete adapter-owned generated files that are
   unmodified; managed sections are removed with their markers.
3. An adapter-owned file with human modifications is not deleted — it is reported and
   requires an explicit human decision.
4. Core-owned shared content (`AGENTS.md` managed section, `.gitignore` section,
   `.poimen-project/**`) is untouched by adapter removal while any agent remains
   enabled; removing the last agent proposes (never forces) core-section removal.
5. Native user configuration that predated Poimen (settings, MCP servers, hooks) is
   never deleted by adapter removal.

## Human rejection

A rejected proposal writes nothing, changes no state, and is recorded in the workflow's
report as `rejected-by-human`. Rerunning later re-presents the proposal; rejection is
not silently remembered as acceptance of drift.
