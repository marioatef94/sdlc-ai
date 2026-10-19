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

## Generated-file ledger, Smart Merge, and durable upgrades

Wholly generated files (native skills, workers, rendered policy/config/command
files) are tracked in the committed generated-file ledger
`.poimen/generated-files.yaml` (schema v2, D-089; v1 ledgers from D-088 are
read and rewritten as v2). For each file it records the owner, renderer,
source contract, CLI version, and two line-ending-normalized hashes:

- `baseline_sha256` — the pure render Poimen last delivered; the verified
  merge base for the next upgrade;
- `written_sha256` — the content written; it differs from the baseline only
  after an approved merge (`provenance: merge`) or a human-adopted legacy file
  (`provenance: adopted`).

When `written_sha256` differs from `baseline_sha256`, the baseline content is
kept in the committed content-addressed store
`.poimen/generated-baselines/<sha256>.baseline`. Unreferenced baselines are
pruned only after their content is verified against their name. The ledger
and store are rewritten only when a record changes, so reruns are
byte-idempotent, and they are written in the same atomic apply as the files
they describe, never on a failed or dry run.

Framework sources are normalized to LF when read, and every comparison of an
existing file with a render ignores line endings, so an autocrlf checkout is
never reported as drift.

A matching CLI version is never treated as proof that generated files are
identical: every run compares content. Each existing generated file that
differs from the fresh render is classified:

| Classification | Evidence | Behavior |
|---|---|---|
| known generated change | file hash equals `written_sha256` and the file was the pure render | `replace-managed-content`: previewed `UPDATE` to the current render |
| local customization, no Poimen update | current render equals `baseline_sha256` | preserved; nothing to deliver, upgrade is not blocked |
| local modification | ledger record exists, file has local changes, render changed | `report-conflict` with a Smart Merge proposal |
| unverified provenance | no ledger record (or invalid ledger) | `report-conflict` with a conservative proposal; never assumed to be Poimen output |

### Smart Merge

For each conflict Smart Merge looks for a **verified** baseline: the baseline
store, then git history (index, `HEAD`, and recent commits of that path), each
accepted only when its hash equals `baseline_sha256`. Baselines are never
reconstructed or inferred.

- With a verified baseline it runs a deterministic three-way merge: a
  conservative line-level merge first (regions that intersect or touch are an
  overlap), then format-aware reconciliation — Markdown frontmatter and YAML
  merged key by key. Overlaps are never resolved automatically; same-point
  insertions on both sides get a Poimen-first proposal for individual
  approval.
- Every candidate is syntax-checked (YAML, Markdown frontmatter). TOML cannot be
  parsed by the CLI, so TOML merges always need an individual decision.
- Guardrail invariants: a proposal must keep every Poimen-owned frontmatter
  key equal to the current render (for example `name` and
  `disable-model-invocation: true`), the `poimen:generated` marker, every
  approval/guardrail/pause line of the render, and Poimen-owned policy keys in
  YAML and TOML. A violation removes the file from group approval.
- Without provenance (or when the baseline is unavailable) Smart Merge compares
  two ways only: "Poimen additions only" proposes the render, "local additions
  only" proposes keeping the local file and recording the current render as
  its baseline (`provenance: adopted`), and anything else has no proposal.
  These are always individual decisions.

Only clean merges with a verified baseline, a validated format, and no
invariant violation are group-safe (`--strategy smart`). The interactive
**Accept All Safe Merges** option (D-090) covers those plus one legacy shape:
a non-empty local file that only lacks lines the current render adds, so the
proposal is the render itself and no local line is dropped. Interactively the
CLI first prints a consolidated summary per workspace (safely merged,
unresolved conflicts, special review, unchanged) and then offers Accept All
Safe Merges (default), Review & Accept One by One, Review Only Unresolved
Conflicts (safe merges are left unchanged for that run), and Cancel. Bulk
approval never covers overlaps, heuristic proposals, adoptions, unvalidated
formats, malformed files, guardrail findings, or AI proposals, and every path
still ends with the normal preview, backup, and confirmation. Everything else
is decided per file: accept the proposal
(`--resolve <file>=merge`), use the Poimen version (`=generated`), or keep the
local file for that run only (`=keep`, which keeps the previous ledger record
so the file is reported again). Non-generated blockers (malformed markers,
invalid JSON/YAML in merged config) still require manual repair.

### Durable apply and recovery

Before any workspace file changes, the original of every file the upgrade will
update or delete is copied to `.poimen-local/upgrade-backups/<timestamp>/files/`
and `journal.json` records each file's before/after hash with status
`in-progress`. The apply itself stays atomic with in-process rollback (the
journal is then `rolled-back`); success marks it `complete`. An `in-progress`
journal (an interrupted process) blocks further upgrades until
`poimen upgrade --workspace <path> --recover`, which restores originals and
removes files the upgrade created only when every file is in a recognized
before/after state; if any file was edited since, recovery changes nothing and
reports it. Dry-run writes nothing — no journal, backups, ledger, or baselines.

### AI-assisted merge proposals (interface only; not implemented)

The CLI never starts a coding agent and never applies agent output without
review. A later phase may export an overlap as a merge-request bundle under
`.poimen-local/` for the human to run through their agent's native workflow;
the CLI would then import the proposal only if its recorded inputs (local,
baseline, and render hashes) are unchanged, it passes the syntax checks and
guardrail invariants above, and the human approves it individually after
reviewing the diff. AI proposals are never group-approved or treated as
verified.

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
