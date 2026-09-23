# Poimen CLI Experience Redesign — Proposal

> Approved implementation update (2026-07-31): structured collections now use shared
> tables, centralized headings/status symbols, and a sub-64-column vertical fallback.
> Integration onboarding is provider-centric and intent-first; it neither discovers nor
> recommends native MCPs, and native configuration and verification belong to each
> enabled AI coding agent. The separate lifecycle visualization proposal remains out of
> scope and unimplemented.

**Status:** Option A approved 2026-07-27 and implemented (decision D-018); Option B items remain unapproved future decisions
**Date:** 2026-07-27
**Supersedes on approval:** parts of `design/CLI_DESIGN_SYSTEM.md` (2026-07-24), which this
proposal reconciles with the implemented CLI and extends
**Evidence base:** direct source inspection of this repository plus executed transcripts of
`dist/cli.js` (2026-07-27, Windows 11, Node 22). Every claim is tagged
`FACT` (verified in source or by execution), `INFERENCE`, `RECOMMENDATION`, or `UNKNOWN`.

## Implemented wizard navigation correction

The interactive setup, repo, integration, and model journeys expose one-step Back:
`Esc back · Ctrl+C cancel`. The command orchestrator owns history and dependency
invalidation; prompt UI emits navigation outcomes; deterministic composition/validation
remain outside the UI; executors still run only after final approval. Back from preview
returns to the last configurable step and performs no writes.

---

## 1. Executive summary

Poimen's CLI is deliberately small — `poimen setup` and `poimen config` — and its bones
are good: collect → validate → preview → confirm → apply → post-validate, default-Yes
confirmations, zero writes on cancel, honest "Setup will not:" disclosures, and an
agent-native handoff instead of a fake lifecycle runner. Those semantics must not change.

The audit found that the experience breaks down in four places:

1. **The approval gate is unreadable.** The single most important moment — reviewing the
   mutation plan before approving it — prints a flat table of 132 rows of internal
   renderer jargon (`render .poimen/adapters/codex/templates/skill-policy-openai.yaml via
   policy-rendering`). A no-op rerun prints the same 132 rows as `UNCHANGED`. (FACT,
   executed transcript §17.1.)
2. **The design system is honored inconsistently.** Hardcoded `✓`, `OK`, `↑/↓`, and `•`
   bypass the Unicode/ASCII fallback layer; error, cancellation, and "not configured"
   messages exist in two or three competing formats; the approved design doc itself
   disagrees with the implementation on step names and table schemas. (FACT, §6.)
3. **Status is honest in the engine but blurred in presentation.** Compound cells like
   `Enabled, Pending binding`, a handoff table that always claims model mappings are
   `Unavailable` even when verified mappings exist, self-attested "Verified" model
   mappings, and apply-stage lines that don't correspond to independently executed stages.
   (FACT/INFERENCE, §6.)
4. **A few flows over-ask.** Custom capability authoring is a ~15-question free-text
   interview; integration status merges seven internal states into one column; the
   dashboard's `Manage:` footer names areas but not the commands that manage them. (FACT, §6.)

Two redesign directions are proposed. **Option A — Aligned Evolution** (recommended)
changes no public command surface: it builds a small shared terminal-view layer, makes
the preview progressive, unifies status vocabulary, errors, and symbols, and corrects the
stale design doc. **Option B — Control-Plane Surface** adds surface: `--json`, unified
management flags, a distinct cancellation exit code. Option B items are each valuable but
each requires its own compatibility decision; none should block Option A.

**Implementation is gated.** Nothing in this proposal has been implemented. Section 25
lists the explicit approvals required.

---

## 2. Product understanding

FACT (from `docs/03-08_PRODUCT_POSITIONING.md`, `docs/04-09_DECISION_LOG.md`, `README.md`,
`AGENTS.md`):

- Poimen is an open-source, agent/model/provider/technology-agnostic **AI-assisted
  engineering delivery governance framework**. The CLI performs *deterministic
  configuration only*; all semantic repo knowledge and lifecycle work happens inside an
  enabled AI coding agent via generated native skills (D-009).
- Lifecycle (D-003): `config/setup → init → requirements → analysis → clarification →
  plan → implementation → testing → independent AI review → human review`. Every phase is
  explicitly invoked; a phase may recommend but never start the next; human approval is
  final (PG-001, PG-005).
- Three state boundaries (D-005, materialized as namespace-derived dirs): framework
  runtime contracts (`.{ns}/`), committed project state (`.{ns}-project/`), gitignored
  machine-local state (`.{ns}-local/`). Credentials are never stored (PG-007, D-012).
- `poimen` is the engine identity and the default namespace (D-002). The
  **namespace** is the user-selected framework brand: it renames generated directories,
  skill prefixes (`/acme-init`), and managed markers, while the executable stays `poimen`
  (FACT, `src/framework/namespace.ts`).
- GitHub Spec Kit is the accepted interaction-pattern baseline (D-011), semantics excluded.

Implication for this redesign: the CLI's job is to be a trustworthy **control plane for
configuration and verification**, and to end every journey with an honest recommendation
of the next agent-native action. It is not, and must not pretend to be, the lifecycle.

---

## 3. Sources inspected

All paths repo-relative. Inspection was behavior-driven (grep for prompts, symbols,
error strings, `✓`, `[y/N]`, `NO_COLOR`, exit paths), not filename-driven.

**CLI and commands:** `src/cli.ts`, `src/commands/setup-command.ts`,
`src/commands/config-command.ts`, `src/types/index.ts`.
**UI layer:** `src/ui/terminal.ts`, `prompt-theme.ts`, `confirmation.ts`,
`setup-prompts.ts`, `repo-prompts.ts`, `model-prompts.ts`, `integration-prompts.ts`,
`agent-status.ts`, `progress.ts`, `preview.ts`, `data-table.ts`, `native-handoff.ts`.
**Domain:** `src/framework/namespace.ts`, `namespace-discovery.ts`, `src/config/scope.ts`,
`src/workspace/repo-registration.ts`, `src/integrations/{configuration,verification,project-catalog,custom-authoring}.ts`,
`src/models/configuration.ts`, `src/recommendations/{next-step,mcp-readiness}.ts`,
`src/materialization/{planner,executor,runtime-snapshot}.ts`, `src/utils/process-detection.ts`.
**Framework assets:** `framework/adapters/*/adapter.yaml` (5 adapters),
`framework/integrations/*`, `framework/workflows`, `framework/schemas`.
**Governance/docs:** `design/CLI_DESIGN_SYSTEM.md`, `docs/04-09_DECISION_LOG.md` (D-001…D-017),
`docs/03-08_PRODUCT_POSITIONING.md`, `docs/08-03_ONBOARDING_AND_ADAPTERS.md` (skimmed),
`README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`.
**Tests:** `tests/cli.test.ts`, `tests/ui/design-system.test.ts`, `tests/ui/prompt-theme.test.ts`,
`tests/setup/*`, `tests/integrations/*`, `tests/workspace/*`, `tests/validation/*`.
**Packaging/CI:** `package.json` (Node >= 22, deps: commander 13, @inquirer/prompts 7,
yaml, ajv), `.github/workflows/ci.yml` (matrix: ubuntu-latest + windows-latest; **no macOS**),
`scripts/package-smoke.mjs`.
**Executed transcripts (2026-07-27):** `--help`, bare `poimen` (non-TTY), `setup` (non-TTY),
`config` unconfigured, `config --agent claude-code --agent codex --dry-run`, the same with
`--yes` (blocked on medium-confidence identity), with `--repo-id demo --yes` (132-file
apply), configured dashboard, and a no-op rerun. Interactive prompt flows were read from
source, not executed; transcripts of those are labeled *reconstructed*.

---

## 4. Current CLI inventory

All FACT unless noted.

### Commands and flags

| Surface | Behavior |
|---|---|
| `poimen` (bare, TTY) | Plain-text banner (`POIMEN` / tagline) + commander help, exit 0 |
| `poimen` (bare, non-TTY) | Help only, no banner, exit 0 |
| `poimen --help`, `--version` / `-V` | Commander defaults; version `0.1.0` |
| `poimen setup [--dry-run]` | Interactive 6-step wizard; refuses non-TTY with a pointer to `config --agent … --yes`; exit 1 |
| `poimen config` (no flags) | Read-only dashboard of current state; exit 1 + `ERROR Poimen is not configured` when unconfigured |
| `poimen config --agent <id>…` (repeatable) `[--namespace --mode --workspace-role --repo-id --workspace-id --dry-run --yes]` | Deterministic (scriptable) configuration; the only documented automation path |
| `poimen config --manage-repos [--dry-run --yes]` | Interactive workspace repo registration loop |
| `poimen config --integration [--dry-run --yes]` | Interactive 8-action integration management menu |
| `poimen config --manage-models [--dry-run --yes]` | Interactive machine-local model-mapping loop |

Removed/blocked routes (tested): `init`, `repo`, `workspace`, `connect`,
`--manage-integrations` (deliberately removed in favor of `--integration`), agent ids
`openai` (→ `codex`) and `antigravity` (→ explicit `gemini-cli` / `antigravity-cli`).

### Supported AI coding agents (adapter catalog)

| Adapter id | Product | Detection probe |
|---|---|---|
| `claude-code` | Claude | `claude --version` (via descriptor runtime) |
| `codex` | OpenAI Codex | `codex --version` |
| `gemini-cli` | Gemini CLI | `gemini --version` |
| `antigravity-cli` | Antigravity CLI (experimental) | `agy --version` |
| `github-copilot` | GitHub Copilot | `copilot --version` |

Detection = version-probe regex match; `available`/`installed`/`verificationStatus` are
recorded per machine in local state. The decision log's D-004 ("initial scope: Claude,
Codex") is superseded in practice by the five-adapter catalog (conflict recorded in §7).

### Integration capabilities (framework catalog)

`browser-testing`, `cloud`, `design`, `issue-tracker`, `source-control` — plus
project-scoped declarative custom capabilities/providers (YAML/Markdown only, no
executable verifiers). Poimen owns policy, non-secret references, and verification
evidence; native agents own installation/authentication/credentials (D-012).

### Output/automation behavior

- Colors: ANSI SGR only when TTY && no `NO_COLOR` && no `CI` && `TERM != dumb`.
- Unicode symbols: TTY && not `POIMEN_PLAIN=1`; on Windows only under Windows Terminal /
  a declaring terminal (`WT_SESSION`/`TERM_PROGRAM`); fallback set `OK WARN ERROR PENDING ...`.
- Tables: shared `renderDataTable` with vertical key/value fallback below 64 columns.
- Exit codes: `0` success and no-op; `1` everything else (error, blocked, cancelled).
  `CliError.exitCode` exists but is always 1 in practice.
- No `--json`, `--quiet`, `--verbose`, or `--no-color` flags. Dry-run on all mutating flows.
- Confirmations always default Yes; `--yes` is the documented automation approval;
  non-interactive `--yes` refuses medium-confidence inferred identity (executed FACT).

### Current dependencies

`commander` 13 (parsing), `@inquirer/prompts` 7 (input/select/checkbox/confirm with a
theme that strips the default `?` prefix), `yaml`, `ajv(+formats)`. No chalk/ora/rich
equivalents — styling is a ~35-line in-house module (`src/ui/terminal.ts`). INFERENCE:
this is a deliberate low-dependency stance worth preserving.

### Current tests touching UX

`tests/ui/design-system.test.ts` (canonical headers, acronym preservation, narrow
fallback, native handoff commands, dashboard), `tests/ui/prompt-theme.test.ts`,
`tests/setup/progress.test.ts` (color gating), `tests/setup/setup.test.ts` (six-step copy,
no-agents error, cancellation, non-interaction), `tests/cli.test.ts` (help surface, ANSI
absence, removed routes). No golden-file snapshots of full sessions; assertions are
substring-based. No macOS CI leg.

---

## 5. Current user journeys

FACT (source-traced), condensed:

1. **First run:** `poimen` → banner + help. No guidance differentiating a first-time user
   (run `setup`) from a returning one (run `config`); the banner tagline ("Set up a
   workspace and its repos.") is the only nudge.
2. **Setup:** `[1/6] Namespace` → `[2/6] Workspace` (mode, repo ID, optional workspace
   role/ID with inference) → `[3/6] AI coding agents` (probe, list detected only, count
   undetected, checkbox) → `[4/6] Repos` (workspace-root only, add loop) → `[5/6]
   Integrations` (opt-in, default Yes) → `[6/6] Review and apply` (review sections +
   132-row file table → default-Yes confirm → staged apply lines → completion + handoff
   tables).
3. **Deterministic config:** `config --agent … [--yes]` → identity-evidence preview →
   full plan table → confirm/`--yes` → apply → completion handoff. This is also the CI path.
4. **Dashboard:** `config` → workspace/agents/repos/integrations/models tables →
   `Manage:` footer listing area names only.
5. **Repo management:** `config --manage-repos` → add-repo loop (path → validate-probe →
   ID → display name → type → placement → enabled) → per-repo summary + plan → confirm →
   apply → next step.
6. **Integrations:** `config --integration` → current-state table → 8-way action select
   (`configure / custom-provider / custom-capability / edit-policy / bind / verify /
   disable / remove`) → action-specific prompts → preview → confirm → apply → "complete
   native auth then rerun verification" next step.
7. **Model mappings:** `config --manage-models` → current table → loop (agent → capability
   profile → free-text model ID → self-attested "verified?" ) → preview → confirm → apply.
8. **Handoff (lifecycle entry):** every completion renders the model-recommendation table
   and per-agent native workspace-knowledge commands (`/poimen-workspace-knowledge repo --id <repo-id> --scan full`,
   `$poimen-workspace-knowledge …`). The lifecycle itself is agent-native by design (D-009) — the CLI's
   duty ends at an honest, correct recommendation.

---

## 6. Confirmed UX findings

Severity: **Critical** (undermines the approval gate, honesty, or accessibility),
**High** (breaks consistency/recovery in common paths), **Medium** (friction), **Low** (polish).

### Critical

**C1 — The mutation preview is a wall.** FACT (executed). First configuration prints 132
flat rows; `REASON` values are renderer internals (`render .poimen/adapters/codex/…​ via
policy-rendering`); `SCOPE` is the internal owner id (`core`, `codex`). The one moment
that most needs progressive disclosure has none. Affected: `src/ui/preview.ts`, both
commands. *Correction:* boundary-grouped summary first, file detail on demand (§14, §15).

**C2 — No-op reruns print the full ledger.** FACT (executed). Idempotent rerun prints all
132 `UNCHANGED` rows before "Configuration is already up to date." *Correction:* no-op
state collapses to a one-paragraph summary.

**C3 — Hardcoded glyphs bypass the ASCII fallback.** FACT. `✓ Poimen setup completed`
(setup-command.ts:518/524/532; config-command.ts:494/519), literal `OK ` stage lines
(setup-command.ts:332–336), checkbox instructions `↑/↓ Move  •  Space Select  •  Enter
Continue` (setup-prompts.ts:21, integration-prompts.ts:83). On legacy Windows consoles the
symbol layer correctly selects ASCII — and these strings ignore it. *Correction:* all
glyphs route through `terminal.symbol()`; instructions get an ASCII variant.

**C4 — Apply-stage lines are theater.** INFERENCE (from source order). The five staged
`OK …` lines are printed as a block around one `applyPlan()` call; "OK Validate
configuration" prints before anything runs in that closure. They describe an intended
pipeline, not independently completed stages — an honest-status violation in spirit.
*Correction:* either instrument real stages or collapse to one truthful line pair.

**C5 — The setup/config completion handoff always claims models are `Unavailable`.** FACT.
`renderSetupHandoff`/`renderCompletionHandoff` hardcode `model: "Unavailable"` instead of
calling `recommendInitialization()`, so verified mappings are ignored at the exact moment
they should pay off. Affected: setup-command.ts:557–567, config-command.ts:677–687.
*Correction:* one shared next-step view fed by real local state.

### High

**H1 — Three formats for the same "not configured" state.** FACT.
`config` and `--manage-repos` print the structured `ERROR … / Next:` block;
`--integration` and `--manage-models` throw `CliError("Poimen is not configured. Run
poimen setup.")` → single-line `ERROR  …`. *Correction:* one error presenter.

**H2 — Two cancellation voices.** FACT. Setup: `Setup cancelled. / No files were
changed.`; any prompt cancellation reaching `cli.ts`: `Cancelled. / No files were
changed.`; config flows: `Configuration cancelled.` *Correction:* one component,
one wording rule (`<Command> cancelled. No files were changed.`).

**H3 — "No files were changed." lives inside some error messages and outside others.**
FACT (nine `CliError` messages embed it; other paths print it separately).
*Correction:* the state line is emitted by the presenter, never embedded in message text.

**H4 — Compound status cells.** FACT. `Enabled, Verified`, `Enabled, Pending binding`,
`Disabled, pending` (case drifts too). Two orthogonal facts share one cell, and the
seven-state internal model leaks. *Correction:* status vocabulary §15; policy and
connection get separate columns.

**H5 — Design doc and implementation disagree.** FACT — recorded as conflicts in §7
(step model, table schemas, repo types, in-place progress, mutation grouping). The doc is
"Approved implementation specification" yet three of its schemas are contradicted by
passing tests. *Correction:* this proposal reconciles them; the doc gets updated once.

**H6 — Recognition failures at decision points.** FACT.
- Dashboard `Manage:` footer lists areas (`Workspace | AI coding agents | …`) but not the
  commands that open them.
- `--manage-models` asks for a free-text "Concrete locally available model ID?" with no
  recall aid, then a self-attested `verified` bit that later renders as bare `Verified`
  (honesty risk: user attestation displayed like machine evidence).
- Unverified mappings render the model as `-`, hiding what the user configured.
*Correction:* dashboard footer becomes a command list; attested state labels as
`Verified (attested)` until an evidence-based probe exists; configured-but-unverified
values remain visible.

**H7 — Custom capability authoring is a ~15-question free-text interview.** FACT
(integration-prompts.ts:173–221: id, purpose, 4 comma-separated lists, per-operation
permissions, fallback type+description, evidence fields, context policy, security
behavior, provider loop…). This is the prompt-fatigue worst case, and the output is
"YAML/Markdown requiring manual review" anyway. *Correction:* generate a commented
starter YAML from 3 questions; the user edits the file; `--integration` validates it.

### Medium

**M1 — Question grammar drift.** FACT. The `question()`/`selection()` helpers enforce
terminal punctuation but not shape: `Repo ID — stable ID for this repo (lower-case
kebab-case)?` (description inside the question), `Which enabled AI coding agents may use
this capability:` (a question rendered as a selection), `Has this exact model mapping
been verified locally?` (good), `Non-secret native connection reference (optional)?`
(label+parenthetical). The goal's example pair (`? Repo ID` / `Repo ID ?`) does not
appear verbatim; the real defect is inconsistent shape. *Correction:* grammar in §16.
Note: the goal's preferred `Repository ID?` conflicts with accepted D-008 (`repo`
everywhere); this proposal keeps `Repo ID?`.

**M2 — `[y/N]` literals in code are dead text.** FACT. Every confirm message carries
`[y/N]`, which `interactiveConfirm` strips and inquirer re-renders as `(y/N)`. Harmless
today, drift-prone tomorrow. *Correction:* callers stop embedding it.

**M3 — Pluralization drift.** FACT. `Applied 132 file change(s).` vs. correct
`1 repo/2 repos` elsewhere. *Correction:* one `count()` helper.

**M4 — `Summary: CREATE=132` is machine-speak at a human gate.** FACT. *Correction:*
sentence-form totals (`132 files to create, 0 to update.`).

**M5 — Empty dashboard states are bare headers.** FACT (executed): empty repo and
capability tables render headers + `0 repos` / nothing. Standalone mode shows
`WORKSPACE ID —`. *Correction:* explicit empty states with the command that fills them;
standalone dashboards drop workspace-only columns.

**M6 — Plan heading uses adapter ids, not product names.** FACT (executed):
`…plan for agents "claude-code, codex"`. *Correction:* product names, ids in parentheses
only where disambiguation matters.

**M7 — Duplicated view logic.** FACT. `renderIntegrationTable`, repo tables, and the
handoff block are duplicated between setup-command.ts and config-command.ts (already
divergent: `pending` vs `Pending`). *Correction:* shared `src/ui/views/` module.

**M8 — Progress lines don't update in place.** FACT (progress.ts prints two lines; the
approved doc §6 requires in-place TTY update). Cosmetic in current sync flows.
*Correction:* optional TTY rewrite in the StatusLine primitive; Option A keeps two-line
behavior as acceptable, doc corrected to match.

### Low

**L1** Bare-`poimen` banner is unstyled while setup's wordmark is styled (cli.ts:78 vs
terminal.wordmark). **L2** Banner tagline and commander description say different things.
**L3** `displayRepoType`/`display()` re-derive labels word-by-word instead of using the
declared choice labels (`Other/unspecified` becomes `Other`; acronym special-cases live
in two places). **L4** `requireSelection` validation message says "AI coding agent" even
when validating transports. **L5** Integration action labels mix verb styles
(`Configure a built-in integration` vs `Bind or unbind an AI coding agent`).

### Things that are right and must be preserved

Default-Yes confirms; zero-write cancellation; dry-run everywhere; the medium-confidence
identity refusal under non-interactive `--yes` (executed FACT — excellent safety
behavior); the "Setup will not:" disclosure; detected-agents-only selection with the
undetected count (already matches the brief's requirement); namespace immutability with
explicit migration refusal; the legacy-`antigravity` disambiguation error; evidence-based
identity inference display (`Evidence: repo directory name / Confidence: medium`).

---

## 7. Unknowns and conflicts

Conflicts (recorded, not silently resolved; smallest correction recommended):

| # | Sources | Conflict | Newer/authoritative | Smallest correction |
|---|---|---|---|---|
| K1 | `CLI_DESIGN_SYSTEM.md` §6 vs D-017 + implementation | Doc step model: Framework/Workspace/Agents/Repos/Review/Apply (no Integrations); implemented: Namespace/Workspace/Agents/Repos/Integrations/Review-and-apply | D-017 (accepted, tested) | Update doc §6 |
| K2 | Doc §9 vs `TABLE_HEADERS` + tests | Doc: agents `ENABLED/AVAILABILITY/VERIFICATION`, workspace `CONTROL REPO/STATUS`, integrations `STATE/VERIFICATION`, models `MODEL/SOURCE`; impl: merged `STATUS` columns, `NAMESPACE`, `AGENTS/STATUS`, `RESOLVED MODEL/REASON` | Tests pin impl, but doc's split columns are better UX | Adopt doc-style split columns (§15), update tests + doc together |
| K3 | Repo-type vocabulary drift | Resolved: implementation and the design-system table include desktop applications and retain `unspecified` as the compatible fallback | Implementation | Keep the shared choice list authoritative |
| K4 | Doc §6 "update line in place" vs `progress.ts` | Not implemented | Implementation works; doc overpromises | Doc notes two-line mode as the accepted baseline (Option B restores in-place) |
| K5 | Doc §10 "Tracked/Local-only" grouped preview vs flat single table | Doc | Doc is right; implement grouping (C1) |
| K6 | D-004 (agents: Claude, Codex) vs 5-adapter catalog | Catalog | Log a superseding decision line in D-004 or new D-entry |
| K7 | goal.md `Repository ID?` vs D-008 (`repo` everywhere) | D-008 accepted | Keep `Repo ID?` |
| K8 | `showConfiguration` computes `controlRepo`/`status` but renders neither | — | Dead fields; either render (per K2) or delete |

UNKNOWN:

- **macOS behavior.** CI covers ubuntu + windows only. No claim of macOS validation is
  made anywhere in this proposal.
- **Why `--integration` is singular** while siblings are `--manage-repos`/`--manage-models`
  (`--manage-integrations` was deliberately removed per test). Rationale not recorded in
  the decision log. This proposal does not rename it (Option B proposes aliases only).
- **Structured output demand.** No decision approves `--json`; doc §14 forbids inventing
  it casually. Option B carries it as a separate decision.
- **Real-terminal screen-reader behavior** of @inquirer prompts: not assessed here.

---

## 8. User and task model

| User | Description | Dominant needs |
|---|---|---|
| **U1 Senior engineer / tech lead (primary)** | Sets up Poimen for a team repo or workspace; multi-agent; brownfield | Fast setup, trustworthy preview, honest status, exact next command |
| **U2 Governance/platform engineer** | Defines integration policy, permissions, guardrails org-wide | Policy editing without connection noise, verification evidence, diff-able tracked state |
| **U3 Solo developer (secondary)** | One repo, one agent, wants discipline | Minimal-question setup, defaults that just work |
| **U4 Automation / CI** | Non-interactive reconfiguration and drift checks | `config --agent … --yes`, stable exit codes, no ANSI, idempotency |
| **U5 First-time evaluator** | Ran `npx`/installed, typing `poimen` cold | What is this, what's the 3-step path, what will/won't it touch |

Task classes: **first-time** (setup, first handoff), **recurring** (dashboard, add repo,
verify integrations, rerun config after upgrade), **advanced** (policy edits, custom
capabilities, model mappings, namespace-branded deployments), **high-risk** (anything at
the apply gate; identity changes — correctly refused today), **automation** (U4 paths).
The design rule that follows: *every screen must serve U1's speed and U5's comprehension
simultaneously* — context lines are one sentence, details are on demand, and the next
command is always printed, never implied.

---

## 9. Design principles

1. **The gate is the product.** Preview → approve is Poimen's brand moment. Group by
   ownership boundary, summarize counts, disclose file detail on request, never bury the
   question under 132 rows.
2. **One fact per cell; one vocabulary for states.** Enabled/Disabled · Available/Not
   detected · Verified/Pending/Failed · Not configured · Blocked. Compound states are two
   columns, not a comma.
3. **Evidence-backed words only.** "Verified" requires a recorded probe; user attestation
   is labeled as attested; stage lines print only when the stage actually ran.
4. **Recognition over recall.** Valid choices are listed; commands are printed in full;
   internal ids appear only beside their display names.
5. **Progressive disclosure, both directions.** New users get one context sentence per
   step; experts get `--dry-run`, `--yes`, and on-demand detail. Neither waits on the other.
6. **Accessible by construction.** Every glyph passes through the symbol layer; color
   never carries meaning alone; every table has a vertical narrow mode; output pasted
   into a ticket reads correctly.
7. **Same words everywhere.** One grammar for questions, one error shape, one
   cancellation voice, one pluralizer, one next-step block.
8. **Don't grow the surface to fix the paint.** Two commands stay two commands (D-009);
   new flags/codes are separate decisions.

---

## 10. Option A — Aligned Evolution (recommended)

**Scope:** no new commands, no new flags, no removed flags, no exit-code changes.
Everything is presentation, copy, shared componentry, and honesty fixes.

Contents: shared `src/ui/views/` layer (kills M7); grouped progressive preview (C1/C2/K5);
symbol-layer enforcement (C3); truthful apply reporting (C4); real next-step
recommendations (C5); unified error/cancel/state presenters (H1–H3); split status
columns + vocabulary (H4/K2); dashboard empty states and command footer (M5/H6);
prompt-grammar pass (M1/M2); pluralizer (M3/M4); doc reconciliation (H5/K1–K6);
starter-file flow for custom capabilities (H7); label fixes (L1–L5).

- **Benefits:** fixes every Critical and High finding; zero compatibility risk for
  scripts (`--yes`, exit codes, flags unchanged); shrinks code (deduped views); restores
  doc↔code↔test agreement.
- **Risks:** copy changes break substring assertions (planned test updates, §22); grouped
  preview must not hide information (mitigated: full detail always available and always
  printed in `--dry-run`/non-interactive).
- **Cost:** ~1.5–2 focused weeks. Touches ~14 src files + ~8 test files + 2 docs (§20).
- **Compatibility:** output text changes only. Documented in release notes; no automation
  contract changes.
- **Testing impact:** replace substring asserts with session-level golden snapshots
  (TTY/non-TTY × unicode/ASCII × wide/narrow).
- **Open-source maintenance:** the views module plus the writing guide (§16) become the
  contribution standard; PR review gains a checklist instead of taste debates.

## 11. Option B — Control-Plane Surface

Everything in A, plus surface growth (each item its own decision):

1. `--json` on `poimen config` (dashboard) and `--dry-run` plans — stable, versioned
   schema; data to stdout, prose to stderr.
2. Unified management aliases: `--manage-integrations`/`--manage repos|integrations|models`
   — **conflicts with the recorded removal of `--manage-integrations`**; requires
   reversing that decision explicitly.
3. Distinct exit code for user cancellation (e.g. 2 or 130) so CI can distinguish
   "declined" from "failed".
4. In-place TTY progress updates (restores doc §6 promise).
5. First-run detector: bare `poimen` in a configured repo shows a two-line status digest
   instead of generic help.

- **Benefits:** real automation wins (1, 3), flag symmetry (2), livelier TTY feel (4, 5).
- **Risks/costs:** JSON schema is a forever contract; exit-code changes can break
  existing scripts that treat non-zero uniformly; alias work contradicts a deliberate
  prior removal; in-place updates need careful CI/screen-reader gating. ~+2–3 weeks.
- **Compatibility:** items 2 and 3 are breaking-adjacent; must ship behind a minor
  version with migration notes.
- **Testing:** JSON contract tests, exit-code matrix, TTY emulation for in-place updates.
- **Maintenance:** every new surface item is a permanent public API for an open-source
  project still at 0.1.0.

## 12. Recommended direction

**RECOMMENDATION: Option A now; Option B items as individually proposed follow-up
decisions (B1 and B3 first, in that order, once A has landed).**

Reasoning: the audit shows Poimen's problems are consistency, disclosure, and honesty —
not information architecture. D-017 already redesigned the IA eight days ago; the
implementation simply hasn't been held to one presentation standard. Option A fixes 100%
of Critical/High findings without spending any compatibility budget, which matters for a
pre-1.0 open-source project whose automation contract (`config --agent … --yes`) is its
most valuable stable asset. Option B's best items (JSON, cancellation exit code) deserve
their own decision-log entries with schema/versioning commitments, not a ride-along.

---

## 13. Proposed command architecture

**No command or flag is added, renamed, or removed.** (FACT-preserving; D-009 stands.)

| Current form | Proposed form | Reason | Compatibility |
|---|---|---|---|
| `poimen setup [--dry-run]` | unchanged | IA sound (D-017) | none |
| `poimen config` + all flags | unchanged | automation contract | none |
| `--integration` (singular) | unchanged; asymmetry documented in help text order | rename would break the recorded removal decision | none |
| exit codes 0/1 | unchanged | Option B3 decides otherwise, later | none |

Help ordering changes only (copy): group `config` flags in help as *View* (none), *Edit*
(`--agent`, identity flags), *Manage* (`--manage-repos`, `--integration`,
`--manage-models`), *Control* (`--dry-run`, `--yes`) via commander option ordering and an
`addHelpText` example block (two examples per doc §13 — FACT: currently absent).

---

## 14. Redesigned user journeys

### First run

```mermaid
flowchart TD
    A[poimen] -->|not configured, TTY| B[Banner + what/where/next<br/>3-line path: setup -> agent init -> lifecycle]
    A -->|configured, TTY| C[Banner + help<br/>hint: poimen config shows current state]
    A -->|non-TTY| D[help only, no banner]
    B --> E[poimen setup]
```

The bare-command screen distinguishes first-time vs returning by whether namespace
discovery finds a configured project — read-only check that already exists
(`discoverNamespace`). No new command.

### Setup (semantic flow unchanged; presentation redesigned)

```mermaid
flowchart TD
    S0[Banner + boundary promise<br/>nothing written until approval] --> S1[1/6 Namespace]
    S1 --> S2[2/6 Workspace identity<br/>inference shown with evidence]
    S2 --> S3[3/6 AI coding agents<br/>detect -> select detected only<br/>undetected count + view-diagnostics hint]
    S3 --> S4[4/6 Repos - workspace root only]
    S4 --> S5[5/6 Integrations - opt-in, default Yes]
    S5 --> S6[6/6 Review and apply]
    S6 --> P{Grouped preview<br/>file detail on request}
    P -->|Apply? default Yes| W[Staged apply - truthful lines]
    P -->|No / Ctrl+C| X[Setup cancelled. No files were changed.]
    W --> Z[Completion + real model recommendation + native handoff commands + explicit stop]
```

### Integration configuration (progressive disclosure)

Setup asks exactly one question (`Configure optional integrations now?` default Yes —
already true; kept). The full flow moves order from provider-first to capability-first
and defers policy detail:

1. Select capabilities (multi-select of the five + custom).
2. Per selected capability: select provider (only compatible providers listed).
3. `Map an existing native connection now?` default Yes → per-agent non-secret reference
   only if yes.
4. Permissions/activation/classification: defaults applied silently; edited later via
   `--integration → Edit policy` (unchanged mechanism, better labels).
5. Verification is always a separate explicit action with recorded evidence.

Custom capability/provider authoring becomes: 3 prompts (id, purpose, providers) →
CLI writes a fully commented starter YAML into the project integration directory →
prints the path → user edits → `poimen config --integration` → `Validate custom
definitions` action re-validates. (Replaces the 15-question interview; keeps the
"declarative only, manual review" boundary.)

### Status, verification, error recovery

- Dashboard (§17.6) gains section headings, empty states with fill-commands, split
  status columns, and a `Next` block chosen by precedence: blocked > unverified required
  integration > no repos (workspace root) > knowledge not initialized > all-clear.
- Every error uses the presenter (§15): what / why / state / next. Partial-write cases
  (post-apply validation failure) must state which boundary was written and that rerun
  reconciles (idempotent).

---

## 15. CLI visual design system

One shared layer, `src/ui/views/` + existing primitives. Color roles, symbol fallbacks,
`NO_COLOR`/`POIMEN_PLAIN`/CI gating are unchanged from `terminal.ts` (FACT: adequate).
Color assignments stay semantic: cyan=brand/active, green=success, yellow=warning,
red=error, dim=muted — never sole carrier of meaning.

Component inventory (purpose · use/not · symbol · ASCII fallback):

| Component | Purpose / rules | Example (unicode) | ASCII |
|---|---|---|---|
| **Product header** | Identity at entry points only (bare TTY, setup start). Never in help/errors/pipes. Wordmark styled via theme in both places (fixes L1). | `POIMEN` + muted tagline | same |
| **Command title** | First line of every interactive flow: `Poimen setup`, `Poimen configuration`. Sentence case. | — | — |
| **Context paragraph** | ≤ 2 muted sentences under a title/step. States boundary facts ("No source code is analyzed."). Not for marketing. | — | — |
| **Step indicator** | `[3/6] AI coding agents` — keep bracket form (log-safe, tested). One per step, blank line above. | `[3/6]` | same |
| **Progress line** | `… label` while running → replaced/followed by `✓ label` / `✕ label failed` / `◌ label cancelled`. Only for real work ≥ ~200 ms. Never decorative. | `✓ Detection completed` | `OK Detection completed` |
| **Prompt (input)** | `<Noun phrase>?` ≤ 5 words; context lives on preceding muted line(s). | `Repo ID?` | same |
| **Single-select** | Imperative sentence, period, no colon: `Select the repo mode.` Pointer via theme. | `❯` | `>` |
| **Multi-select** | Same grammar + instruction line from symbol layer. | `Space select · Enter continue` | `Space select - Enter continue` |
| **Confirmation** | Full question naming the consequence; default Yes always; suffix rendered by the prompt as `(Y/n)`. | `Apply this setup?` | same |
| **Info notice** | Plain line, no symbol. Not for risks. | — | — |
| **Warning** | `! <fact>` + optional next line. Non-blocking only. | `! 2 supported agents were not detected.` | `WARN …` |
| **Blocking error** | Presenter: `ERROR  <what>` / blank / `<why>` / `State:` files-changed fact / `Next:` exact command. Stack traces only in debug. | §17.8 | same |
| **Success result** | `✓ <command> completed` + key-value summary. No celebration copy. | `✓ Poimen setup completed` | `OK Poimen setup completed` |
| **Status badge** | Single-word vocabulary: `Enabled Disabled Available Not detected Verified Pending Failed Not configured Blocked` (+ `Verified (attested)` for user attestation). Never comma-compounds. | — | — |
| **Key-value summary** | Two-space-gap aligned pairs for ≤ 7 facts; tables for collections. | `Namespace   poimen` | same |
| **Data table** | Existing `renderDataTable`; UPPERCASE headers; `—` for empty (ASCII `-`); count line after collections; vertical below 64 cols. | — | — |
| **File-change preview** | Grouped by boundary (Tracked framework / Tracked project / Local / Agent materializations / Managed sections), per-group action counts; per-file rows on demand ("Review the full file list?"), always in dry-run + non-interactive. Actions: `CREATE UPDATE REMOVE UNCHANGED SKIPPED BLOCKED` (BLOCKED replaces raw `CONFLICT`/`NOT_IMPLEMENTED` labels at the human layer, detail in reason). | §17.2 | same |
| **Collapsible detail** | Interactive: default-Yes confirm to expand. Non-interactive: expanded. Never hides *counts*. | — | — |
| **Empty state** | What's empty + the command that fills it. Replaces bare headers. | `No repos registered. Add repos: poimen config --manage-repos` | same |
| **No-op state** | One sentence + count; no ledger dump. | `All 132 managed files already match. No changes required.` | same |
| **Recovery instructions** | The `Next:` block of the error presenter; also used after warnings. | — | — |
| **Recommended next action** | `Next` section: one recommendation + exact command(s); table only when >1 agent. Ends with the explicit stop sentence (lifecycle gate). | §17.5 | same |
| **Command example** | Indented two spaces, own line, never inline in prose. | `  poimen setup` | same |
| **Completion footer** | Success result + boundary summary + next action + stop. The *only* permitted ending for a mutating flow. | — | — |

Text hierarchy: UPPERCASE = table headers and the `ERROR`/`WARN` tags only; sentence case
everywhere else; muted for context/meta; brand color for wordmark + current step + the
selected value echo. Indentation: 2 spaces per nesting level, one blank line between
sections, none between a prompt and its choices.

Accessibility behavior per component: all symbols via `symbol()`; instructions and
pointer glyphs have ASCII variants; tables collapse vertically; nothing meaningful is
color-only; output remains sensible when pasted into a ticket (verified by the
snapshot matrix, §22).

---

## 16. CLI content style guide

**Terminology (binding):** `repo` (never repository — D-008) · `AI coding agent`
(`agent` only in tight tables) · `workspace` / `control repo` / `workspace member` ·
`namespace` (the framework brand; explain as "used for generated directories, skills,
and framework-facing names" once per flow, not in the question) · `capability` /
`provider` / `binding` / `verification` · `model mapping` · `knowledge` ·
product names exactly as adapters declare (`Claude`, `OpenAI Codex`, `Gemini CLI`,
`Antigravity CLI`, `GitHub Copilot`); adapter ids only in commands and beside names.

**Question grammar:**

| Kind | Shape | Example |
|---|---|---|
| Input | `<Noun phrase>?` (≤ 5 words) | `Repo ID?` · `Workspace ID?` |
| Select | Imperative sentence + `.` | `Select the AI coding agents to configure.` |
| Confirm | Full yes/no question + `?`, names the consequence | `Apply this setup?` · `Register another repo?` |
| Context | Muted line(s) before the prompt; never inside it | `Stable lower-case kebab-case ID for this repo.` |

Never: colon+question mixes, descriptions embedded in questions, "Please", two decisions
in one prompt, `[y/N]` in message strings.

**Capitalization/punctuation:** sentence case for everything except table headers and
severity tags; commands and paths verbatim, never quoted with smart quotes; one space
after sentence punctuation; em dash only in prose, `-` in ASCII mode.

**Statuses:** only the §15 vocabulary; never claim configured/connected/authenticated/
verified/executed/enforced without recorded evidence; user attestation is
`Verified (attested)`.

**Errors:** what happened → why (when known) → state (files changed or not, exactly) →
next (a runnable command). No internal exception text unless debug. No apology theater;
no vagueness.

**Warnings:** a fact plus, when actionable, one next step. Not used for normal states.

**Success:** `✓ <command> completed` + facts. No exclamation marks.

**Counts:** one pluralizer: `1 repo`, `2 repos`, `132 files to create`. Never `(s)`.

**Next steps:** always a heading `Next`, always executable text, always end lifecycle
handoffs with the stop sentence: `Poimen does not start this step automatically.`

**Abbreviations:** preserve saved acronyms (`API`, `FE`, `UI`, `CLI`, `SDK`); expand
first use of uncommon ones; `MCP` is allowed unexpanded in integration contexts (audience
fit).

Preferred/avoid examples (from the brief, confirmed compatible with this guide):
`Select the AI coding agents to configure.` ✓ · `No supported AI coding agents were
detected.` + install/rerun next step ✓ (already implemented nearly verbatim — keep).

---

## 17. Complete terminal mockups

All mockups ≤ 72 columns. `$` lines are typed input. Unicode variant shown; ASCII
substitutions per §15. **17.1 is a real executed transcript; the rest are proposed
renderings (reconstructed flows, not yet implemented).**

### 17.1 Current state — the approval gate today (executed, abridged)

```text
$ poimen config --agent claude-code --agent codex --repo-id demo --yes
Operating identity preview:
  Repo ID: demo
  Evidence: explicit --repo-id
  Confidence: high
Poimen configuration plan for agents "claude-code, codex" (framework 0.1.0, namespace "poimen"):

ACTION    SCOPE          PATH                                                   REASON
CREATE    codex          .agents/skills/poimen-add-guardrail/agents/openai.yaml render .poimen/adapters/codex/templates/skill-policy-openai.yaml via policy-rendering
CREATE    core           .agents/skills/poimen-add-guardrail/SKILL.md           render .poimen/workflows/add-guardrail.md via portable-skill-rendering
   … 128 more rows …
CREATE    claude-code    CLAUDE.md                                              thin CLAUDE.md managed section importing @AGENTS.md

Summary: CREATE=132

Confirmation skipped via --yes (documented automation flag).
Post-apply validation: project and local configuration match their schemas.

Applied 132 file change(s).
```

### 17.2 Redesigned — setup happy path (complete session, standalone repo)

```text
$ poimen setup
POIMEN
AI-assisted engineering delivery

Configure the namespace, workspace, AI coding agents, repos, and
optional integrations. No source code is analyzed during setup.
Nothing is written until you approve the reviewed plan.

[1/6] Namespace
Used for generated directories, skills, and framework-facing names.
Namespace? (poimen) ▌

[2/6] Workspace
Repo and workspace identity for this repo.
Select the repo mode.
❯ Standalone repo
  Workspace control repo
Repo ID? (billing-api) ▌
  Detected from the repo directory name. Edit to override.

[3/6] AI coding agents
Select which locally detected agents Poimen should configure.
… Detecting supported AI coding agents
✓ AI coding-agent detection completed
✓ Claude 2.1.14 detected
✓ OpenAI Codex 1.8.0 detected
! 3 supported agents were not detected.
  Run poimen config to see detection diagnostics later.

Select the AI coding agents to configure.
  Space select · Enter continue
❯ [x] Claude 2.1.14 detected
  [x] OpenAI Codex 1.8.0 detected

[4/6] Repos
Review or register repos. No source is inspected.
Repo registration is managed by a workspace control repo.

[5/6] Integrations
Optional capabilities. Credentials remain in your agents' native
secure storage; Poimen never installs or authenticates anything.
Configure optional integrations now? (y/N) n
Skipped. Configure later:
  poimen config --integration

[6/6] Review and apply

Framework
  Namespace   poimen

AI CODING AGENT    ENABLED    AVAILABILITY    VERIFICATION
Claude             Yes        Available       Verified
OpenAI Codex       Yes        Available       Verified

Operating identity
  Mode      Standalone
  Repo ID   billing-api

Planned changes
  Tracked framework contracts   .poimen/           96 to create
  Tracked project state         .poimen-project/    2 to create
  Local bindings                .poimen-local/      2 to create
  Agent materializations        .claude/ .codex/ .agents/
                                                   30 to create
  Managed instruction sections  AGENTS.md CLAUDE.md 2 to create

  132 files to create, 0 to update, 0 to remove.

Review the full file list? (y/N) n

Setup will not:
  - Analyze source code
  - Generate business or technical knowledge
  - Start a lifecycle phase
  - Store credentials
  - Install, authenticate, enable, or disable native integrations

Apply this setup? (y/N) y

… Applying and validating setup changes
✓ 132 files written and validated against their schemas

✓ Poimen setup completed

  Namespace   poimen
  Mode        Standalone repo (billing-api)
  AI agents   Claude, OpenAI Codex

Repo knowledge has not been initialized.

Next
Initialize repo knowledge from an enabled AI coding agent:

AI CODING AGENT    COMMAND                        MODEL
Claude             /poimen-workspace-knowledge --here --scan full    claude-opus-5 (Verified)
OpenAI Codex       $poimen-workspace-knowledge --here --scan full    Pending mapping

Poimen does not start this step automatically.
```

(Model column shows real `recommendInitialization()` output — verified mapping for
Claude, honest `Pending mapping` for Codex — fixing C5. If no mapping exists at all:
`Not configured — map models: poimen config --manage-models`.)

### 17.3 Redesigned — no agents detected (error path, complete)

```text
$ poimen setup
POIMEN
AI-assisted engineering delivery
…
[3/6] AI coding agents
… Detecting supported AI coding agents
✓ AI coding-agent detection completed

ERROR  No supported AI coding agents were detected

Poimen probes each supported agent CLI with its version command;
none responded on this machine.

State:
  No files were changed.

Next:
  Install at least one supported AI coding agent
  (Claude, OpenAI Codex, Gemini CLI, Antigravity CLI,
  GitHub Copilot), then rerun:

    poimen setup
```

### 17.4 Redesigned — cancellation (complete)

```text
$ poimen setup
…
[2/6] Workspace
Repo ID? ^C

Setup cancelled. No files were changed.
$ echo $?
1
```

(One voice everywhere: `<Command> cancelled. No files were changed.` — config flows say
`Configuration cancelled. …`.)

### 17.5 Redesigned — no-op rerun (complete)

```text
$ poimen config --agent claude-code --agent codex --yes
Operating identity
  Repo ID     billing-api  (recorded)

Planned changes
  All 132 managed files already match. No changes required.

✓ Configuration is up to date

Repo knowledge has not been initialized.

Next
  /poimen-workspace-knowledge --here --scan full        (Claude)
  $poimen-workspace-knowledge --here --scan full        (OpenAI Codex)

Poimen does not start this step automatically.
```

### 17.6 Redesigned — configuration dashboard (complete)

```text
$ poimen config
Poimen configuration

Identity
  Mode        Standalone
  Repo ID     billing-api
  Namespace   poimen

AI CODING AGENT    ENABLED    AVAILABILITY    VERIFICATION
Claude             Yes        Available       Verified
OpenAI Codex       Yes        Available       Pending

Repos
  No repos registered. A standalone repo manages only itself.

Integrations
  No integrations configured.
  Add integrations:  poimen config --integration

MODEL MAPPINGS     CAPABILITY               MODEL            STATUS
Claude             frontier-long-horizon    claude-opus-5    Verified (attested)
OpenAI Codex       —                        —                Not configured

Next
  Verify OpenAI Codex, then initialize repo knowledge.

Manage
  poimen config --manage-repos      Register or edit workspace repos
  poimen config --integration       Add, edit, verify integrations
  poimen config --manage-models     Configure model mappings
```

### 17.7 Redesigned — integration verification (warning path, complete)

```text
$ poimen config --integration
Poimen configuration — integrations

CAPABILITY       PROVIDER    AGENT     POLICY     CONNECTION
issue-tracker    atlassian   Claude    Enabled    Pending
source-control   github      Claude    Enabled    Verified

Select an action.
❯ Verify a connection
  Add an integration
  Edit policy
  Bind or unbind an agent
  Disable an integration
  Remove Poimen configuration for an integration
  Author a custom provider or capability

Select the verification scope.
❯ All configured bindings
  One capability
  One capability and agent

… Verifying 2 bindings
✓ Verification completed

CAPABILITY       AGENT     RESULT     EVIDENCE
issue-tracker    Claude    Failed     Native MCP not authenticated
source-control   Claude    Verified   Probe recorded 2026-07-27

! 1 of 2 bindings failed verification.

Planned changes
  Local verification evidence   .poimen-local/   1 to update

Save these configuration changes? (y/N) y
✓ 1 file written

Next:
  Authenticate the Atlassian connection inside Claude, then rerun:

    poimen config --integration
```

### 17.8 Redesigned — blocking error with partial-state honesty

```text
$ poimen config --agent claude-code --yes
…
ERROR  Post-apply validation failed for project.yaml

The written project configuration does not match
project.schema.json (missing key: ai_agents).

State:
  Tracked files were written; local bindings were not.
  Rerunning reconciles managed files idempotently.

Next:
  poimen config --agent claude-code --dry-run
```

### 17.9 Redesigned — non-interactive without approval (complete)

```text
$ poimen config --agent claude-code < /dev/null
Planned changes
  Tracked framework contracts   .poimen/          96 to create
  …
  132 files to create, 0 to update, 0 to remove.

ACTION    BOUNDARY     PATH                              REASON
CREATE    Framework    .poimen/governance/lifecycle.md   Framework contract
…full detail always printed when non-interactive…

ERROR  This terminal is not interactive; approval cannot be assumed

State:
  No files were changed.

Next:
  Rerun in an interactive terminal, or approve explicitly:

    poimen config --agent claude-code --yes
```

### 17.10 Redesigned — narrow terminal (< 64 columns, dashboard excerpt)

```text
Poimen configuration

Identity
  Mode       Standalone
  Repo ID    billing-api
  Namespace  poimen

AI CODING AGENT  Claude
ENABLED          Yes
AVAILABILITY     Available
VERIFICATION     Verified

AI CODING AGENT  OpenAI Codex
ENABLED          Yes
AVAILABILITY     Available
VERIFICATION     Pending
```

### 17.11 First run, unconfigured repo (bare command, TTY, complete)

```text
$ poimen
POIMEN
AI-assisted engineering delivery

Poimen configures your AI coding agents and runs every change
through a traceable, evidence-driven engineering lifecycle.
This repo is not configured yet.

Get started
  1. poimen setup                 Configure agents and identity
  2. <agent>: /poimen-workspace-knowledge …      Establish repo knowledge
  3. <agent>: /poimen-requirements …   Begin the lifecycle

Usage: poimen [options] [command]

Commands:
  setup [options]   Configure Poimen, a workspace, AI coding agents, and repos
  config [options]  View or change Poimen configuration
```

---

## 18. Accessibility and terminal compatibility

- **No color:** all mockups above are fully meaningful uncolored; `NO_COLOR`, `CI`,
  `TERM=dumb` gates already exist (FACT) and stay.
- **No Unicode:** every glyph in §15 has an ASCII fallback; Option A's acceptance
  criterion is *zero* raw `✓ ✕ ❯ ↑ ↓ … ◌ •` literals outside `terminal.ts` (grep-enforced
  test).
- **Narrow terminals:** existing 64-column vertical fallback retained and extended to the
  grouped preview (group summaries wrap; key-value pairs already narrow-safe).
- **Copy-paste/logs:** two-line progress output remains the non-TTY behavior; no control
  sequences off-TTY (already tested — kept).
- **Windows:** symbol gating by `WT_SESSION`/`TERM_PROGRAM` retained; C3 fixes are the
  actual Windows bug. CI already runs windows-latest; add the ASCII-mode snapshot leg.
- **Screen readers:** avoid in-place rewrites in Option A (K4 resolution); instruction
  lines are words, not glyph-only.
- **macOS:** UNKNOWN — no CI leg; no validation claim is made (§22 proposes adding the leg).

## 19. Implementation architecture

Small, dependency-free, testable:

```text
src/ui/
  terminal.ts        (exists) tones, symbols, gating — unchanged API + pointer glyph
  data-table.ts      (exists) unchanged
  prompt-theme.ts    grammar helpers: question(), select(), confirmMsg(), count()
  presenters/
    error.ts         renderError({what, why?, state, next[]})   ← H1–H3
    cancel.ts        renderCancelled(command)                    ← H2
    result.ts        renderSuccess(), renderNoOp()               ← M3/M4/C2
  views/
    preview.ts       grouped boundary preview + on-demand detail ← C1/K5
    agents.ts        agents table (4-col)                        ← H4/K2
    integrations.ts  policy/connection tables                    ← M7
    repos.ts         repo table + empty state                    ← M5
    models.ts        mapping table (attested labels)             ← H6
    next-step.ts     single handoff renderer over
                     recommendInitialization()                   ← C5
    dashboard.ts     section composition + Next selector
```

Commands hand structured view-models to views; no `deps.out(...)` string-building in
command files beyond flow control. Business logic, plan semantics, schemas, prompts'
*order*, and `Deps` stay untouched. Boundary classification for preview groups derives
from existing path knowledge (`ns.runtimeDir`, `ns.projectDir`, `ns.localDir`, adapter
owner ids, managed-section paths) — no new metadata needed (INFERENCE from
`framework/paths.ts` + plan owners; to be confirmed in implementation).

## 20. Affected files and modules

**New:** `src/ui/presenters/{error,cancel,result}.ts`, `src/ui/views/{preview,agents,integrations,repos,models,next-step,dashboard}.ts`.
**Modified:** `src/cli.ts` (banner/first-run/help text, error routing),
`src/commands/setup-command.ts` (remove inline rendering, hardcoded glyphs, stage
theater; call views), `src/commands/config-command.ts` (same + dashboard + not-configured
error), `src/ui/{prompt-theme,setup-prompts,repo-prompts,model-prompts,integration-prompts}.ts`
(grammar + instruction fallback + custom-authoring starter-file flow),
`src/ui/{preview,progress}.ts` (fold into views/keep API), `src/integrations/custom-authoring.ts`
(starter template emission).
**Docs:** `design/CLI_DESIGN_SYSTEM.md` (reconcile K1–K6; §15/§16 of this proposal merge
in), `README.md` (transcript examples), `docs/04-09_DECISION_LOG.md` (D-018, §24).
**Tests:** `tests/ui/*`, `tests/setup/*`, `tests/cli.test.ts` updated; new
`tests/ui/golden/` session snapshots.
**Untouched:** all of `src/materialization`, `src/validation`, `src/config`,
`src/workspace` (except none), `framework/**` semantic content, schemas.

## 21. Backward-compatibility and migration

- Command surface, flags, prompt order, answer semantics, file outputs, exit codes:
  **unchanged** (Option A).
- Changed: human-readable strings, table columns (agents 3→4 cols; integrations STATUS →
  POLICY + CONNECTION), preview shape (grouped by default; full detail on demand
  interactively and always non-interactively — scripts that grep `ACTION` rows keep
  working in non-interactive mode, where full detail still prints).
- Anything that parses interactive stdout was never a supported contract; release notes
  state this explicitly.
- Rollback: presentation layer only → single revert; no state migration in either
  direction.

## 22. Validation and testing plan

1. **Golden session snapshots** (new): setup happy path (injected prompts), no-agents,
   cancellation, dry-run, no-op rerun, dashboard (empty + populated), integration verify
   failure, not-configured error — each in the matrix {TTY, non-TTY} × {unicode, ASCII}
   × {80 col, 48 col} × {color, NO_COLOR}. Snapshots are committed and reviewed like code.
2. **Glyph-leak test:** grep-based unit test asserting no raw symbol literals outside
   `terminal.ts`.
3. **Vocabulary test:** status badge values restricted to the §15 set.
4. **Grammar test:** every registered prompt message passes shape rules (ends `?`/`.`,
   ≤ 5 words before `?` for inputs, no embedded `[y/N]`).
5. **Existing behavior tests** (cancellation writes nothing, default Yes, idempotency,
   non-interactive refusal, ANSI absence in pipes) — kept, expectations re-pointed.
6. **Cross-platform:** existing ubuntu+windows CI matrix runs the full snapshot suite;
   **RECOMMENDATION:** add `macos-latest` leg (cheap; removes the standing UNKNOWN).
7. **Honesty checks:** apply-stage lines assert 1:1 with executed stages; handoff model
   column sourced from `recommendInitialization()` fixtures (verified/pending/absent).
8. No claim of manual terminal testing (Windows Terminal, conhost, iTerm) will be made
   unless actually performed and recorded in the PR description.

## 23. Public-repository impact

- The reconciled `CLI_DESIGN_SYSTEM.md` + writing guide become contributor-facing
  standards; PR template gains a "used the views layer / no raw glyphs / grammar rules"
  checklist.
- README gets one real, current transcript (help + dashboard) — first-impression surface
  for evaluators.
- Namespace branding (open-source adopters renaming the framework) is unaffected: all
  copy uses `ns.displayName`/derived tokens where it already does; no new hardcoded
  "Poimen" strings inside namespace-sensitive output (the wordmark and package identity
  legitimately stay `POIMEN`/`poimen` — FACT: engine identity never changes).
- No new dependencies; install size unchanged.

## 24. Proposed decision-log entry

```markdown
### D-018 — CLI presentation system: aligned evolution

**Date:** 2026-07-27
**Status:** Proposed

**Context:** The implemented CLI honors D-017's information architecture but
renders it inconsistently: a flat 132-row approval preview, hardcoded glyphs
bypassing the ASCII fallback, three error formats, compound status cells, a
handoff that ignores verified model mappings, and a design document that
disagrees with the implementation it approved.

**Decision:** Adopt the Aligned Evolution redesign (CLI_UX_REDESIGN_PROPOSAL.md):
a shared presenter/view layer; boundary-grouped progressive mutation preview
(full detail on demand interactively, always in non-interactive output); one
status vocabulary with single-fact columns; one error/cancellation/result
grammar with an explicit files-changed state line; evidence-honest labels
(attested vs verified, truthful apply stages, real model recommendations);
dashboard empty states and command footer; starter-file authoring for custom
integrations; prompt grammar (inputs "<Noun>?", selects imperative + ".",
confirms consequence-naming, default Yes). Command surface, flags, exit codes,
prompt order, file outputs, and lifecycle gates are explicitly unchanged.
CLI_DESIGN_SYSTEM.md is reconciled (step model, table schemas, repo types,
progress mode, grouped preview) rather than left contradicting tests.

**Compatibility policy:** human-readable output may change between minor
versions; `config --agent … --yes`, exit codes, and file outputs are the
stable automation contract. `--json`, management-flag aliases, and a distinct
cancellation exit code are separate future decisions (not approved here).

**Accessibility policy:** every glyph routes through the symbol layer with an
ASCII fallback; color never carries meaning alone; 64-column vertical table
fallback; no in-place rewrites; snapshot matrix covers TTY/non-TTY × unicode/
ASCII × wide/narrow × color/NO_COLOR on ubuntu and windows CI legs.

**Implementation scope:** src/ui presenters+views, both command files' output
paths, prompt modules, custom-authoring starter flow, docs, tests. No changes
to materialization, validation, schemas, framework assets, or governance.
```

## 25. Approval required

Implementation has **not** begun. The following decisions are requested:

1. **Approve/reject Option A** (Aligned Evolution) as scoped in §10, §19–§22 — including
   the two test-visible schema changes (agents table 3→4 columns; integrations STATUS →
   POLICY + CONNECTION) and the custom-authoring starter-file flow (H7).
2. **Approve D-018** for the decision log (§24), or amend.
3. **Defer or take up Option B items** — each separately: B1 `--json`, B2 flag aliases
   (requires reversing a recorded removal), B3 cancellation exit code, B4 in-place
   progress, B5 first-run status digest. Recommendation: defer all; revisit B1/B3 after A.
4. **Optional:** add the `macos-latest` CI leg (§22.6).

On approval, implementation proceeds in this sequence: presenters → views → setup
command → config command → prompts/grammar → docs/tests — with focused commits and no
unrelated refactoring.
