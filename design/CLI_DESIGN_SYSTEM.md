# Poimen CLI Design System

**Status:** Approved implementation specification  
**Date:** 2026-07-24 (reconciled 2026-07-27 with the implemented CLI under D-018)  
**Primary reference:** GitHub Spec Kit  
**Applies to:** `poimen setup`, `poimen config`, help, errors, and agent-native handoff

## Interactive navigation

Interactive setup and configuration journeys use one shared navigation contract:

```text
↑↓ navigate · Enter select · Esc back · Ctrl+C cancel
Space select · Enter continue · Esc back · Ctrl+C cancel
```

ASCII terminals render `Up/Down`, `-`, `Esc back`, and `Ctrl+C cancel`. `Esc` returns one
logical editable step and never writes. At the first step it asks whether to cancel the
whole journey. `Ctrl+C` cancels the command. Returning preserves reusable answers as
defaults; changing an upstream answer invalidates dependent downstream answers. Apply is
available only after the reviewed plan, so Back before apply is always zero-write.

## 1. Design intent

Poimen should feel focused, calm, and trustworthy:

- Guide first-time users through one clear journey.
- Show just enough context for the current decision.
- Make every mutation and boundary visible before approval.
- Keep success output short and end with the exact next action.
- Preserve clean output for scripts, pipes, CI, and non-interactive terminals.

The design adapts these observed Spec Kit patterns:

- A restrained product banner at a top-level entry point.
- Grouped interactive choices with keyboard navigation.
- Step-based progress for multi-stage setup.
- Rich tables and panels for structured summaries.
- Clear success, warning, and next-step messages.
- A CLI-to-agent-native handoff after deterministic setup.
- UTF-8 output that degrades safely on Windows and redirected streams.

Poimen does not copy Spec Kit branding, lifecycle semantics, or source code.

## 2. Public command surface

```text
poimen setup
poimen config
```

Do not expose repo scanning, repo initialization, lifecycle execution, or semantic
analysis as CLI commands. After setup, the CLI hands the user to the Poimen workspace-knowledge skill
inside an enabled AI coding agent.

## 3. Voice and terminology

- Use sentence case for titles and prompts.
- Use imperative verbs for actions: `Select`, `Review`, `Apply`, `Open`, `Run`.
- Use `repo` everywhere.
- Say `AI coding agent` in user-facing text; use `agent` only where space is constrained.
- Say `enabled`, `available`, `unavailable`, `not configured`, or `verification pending`
  only when evidence supports that state.
- Never use `selection precedence`, `implicit agent`, or equivalent wording.
- Never claim that setup analyzed source code or generated knowledge.
- Avoid celebratory or marketing-heavy copy in operational output.

## 4. Visual tokens

### Color roles

Use terminal theme-aware semantic roles, not hard-coded background colors.

| Role | ANSI intent | Use |
|---|---|---|
| Accent | Cyan/blue | Product name, active step, selected value |
| Success | Green | Completed and validated |
| Warning | Yellow | Non-blocking risk or pending verification |
| Error | Red | Failure or blocked operation |
| Muted | Dim/default | Hints, paths, secondary metadata |
| Normal | Terminal default | Body text and table values |

Rules:

- Color must never be the only carrier of meaning.
- Disable ANSI when `NO_COLOR` is present, output is redirected, or color is explicitly
  disabled.
- Do not color full paragraphs or full table rows.

### Symbols

Preferred interactive symbols:

| Meaning | UTF-8 TTY | Plain fallback |
|---|---:|---:|
| Selected item | `❯` | `>` |
| Success | `✓` | `OK` |
| Warning | `!` | `WARN` |
| Error | `✗` | `ERROR` |
| Pending | `○` | `PENDING` |
| Active progress | spinner | `...` |

Never depend on emoji. Detect encoding capability and fall back without failing.

### Spacing

- One blank line between major sections.
- No blank line between a prompt label and its choices.
- Indent choice details by two spaces.
- Keep labels aligned within a summary/table.
- Avoid boxes around every section; reserve a panel for the initial welcome or final
  review when it improves grouping.

## 5. Banner

The banner is a manually designed, terminal-native interpretation of the lowercase
Poimen product identity. It is independent of the configured framework namespace and
loads its version dynamically from package metadata. Never use FIGlet, terminal image
protocols, raster/vector conversion, dense Unicode pixels, or large ASCII/block-letter
art for the product wordmark.

Select one variant from actual output capabilities:

| Variant | Selection | Lockup |
|---|---|---|
| Full | Interactive Unicode-safe TTY, at least 52 columns, and every line fits | Four-line mark, lowercase `poimen`, version, and tagline |
| Compact | Interactive Unicode-safe TTY below 52 columns when the lockup fits | `●  poimen v<version>` |
| Plain | Unsafe Unicode, `NO_COLOR`, `POIMEN_PLAIN=1`, `TERM=dumb`, or insufficient width | ASCII-only product/version; tagline omitted before wrapping |
| Hidden | Non-TTY, redirected output, CI, or a code path that does not own the banner | No output |

Full form:

```text
╷╭───╮
├╯   ●  poimen
●        v<version>
         AI-assisted engineering delivery
```

Plain form:

```text
poimen v<version>
AI-assisted engineering delivery
```

The main mark and product name use the terminal default foreground. Color-capable
variants use one restrained amber accent dot and muted version/tagline text; color is
never required for meaning. Windows Terminal (`WT_SESSION`), known terminals
(`TERM_PROGRAM`), and Git Bash/MSYS (`MSYSTEM`) are Unicode-safe. Legacy Windows falls
back to Plain. Every visible line must fit the detected width; never crop, wrap, or emit
leading/trailing blank lines.

Show the banner only for bare interactive `poimen` and at the beginning of interactive
`poimen setup`. Keep `--help`, `--version`, errors, configuration/resource commands,
structured output, pipes, redirected output, and CI banner-free.

## 6. Setup journey

### Step model

```text
1/6 Namespace
2/6 Workspace
3/6 AI coding agents
4/6 Repos
5/6 Integrations
6/6 Review and apply
```

Rules:

- Show the current step and total.
- Present one decision group at a time.
- Pre-fill only safe, deterministic values derived from the current location.
- Explain any detected value and allow editing.
- Allow Back and Cancel before apply.
- Do not write incrementally. Collect, validate, review, then apply once.
- On cancellation, write nothing.

### Step 1 — Namespace

Collect:

- Namespace/brand identity, defaulting to `poimen`.
- Confirm that namespace customization is allowed only before any Poimen state exists.

### Step 2 — Workspace

Collect:

- Workspace ID.
- Workspace role.
- Control repo ID and display name.

Show portable values separately from local paths.

### Step 3 — AI coding agents

Use a multi-select list:

```text
Select AI coding agents

[x] Claude Code      Available
[x] OpenAI Codex     Available
[ ] Gemini CLI       Not configured

Space select  Enter continue  Esc cancel
```

The catalog may show supported agents, but only selected agents become enabled.
Availability is informational and must come from an actual verification check.
Do not ask for or store agent-selection precedence.

### Step 4 — Repos

For each repo collect:

- Repo ID
- Display name
- Type
- Local path binding
- Knowledge placement policy only when needed by the architecture

Initial repo type choices:

| Machine value | Label |
|---|---|
| `service` | Backend service |
| `api-gateway` | API gateway |
| `web-application` | Web application |
| `mobile-application` | Mobile application |
| `desktop-application` | Desktop application |
| `cli-tooling` | CLI/tooling |
| `library` | Library/package |
| `infrastructure` | Infrastructure |
| `design-system` | Design system |
| `documentation` | Documentation |
| `monolith` | Monolith |
| `unspecified` | Other/unspecified |

Do not infer architecture style from the repo type. A monolith can still contain a web
application; capture architecture separately only if Poimen has an approved field for
it.

### Step 5 — Integrations

One opt-in question (default Yes). Selected capabilities collect only the
provider and optional non-secret binding references; policy detail is
deferred to `poimen config --integration`.

### Step 6 — Review and apply

Use compact sections in this order:

1. Framework
2. Workspace
3. Enabled AI coding agents
4. Registered repos
5. Tracked changes
6. Local-only changes
7. Explicit non-actions

Required non-actions:

```text
Setup will not:
  - Analyze source code
  - Generate business or technical knowledge
  - Start a lifecycle phase
  - Store credentials
```

Final prompt:

```text
Apply this setup? [y/N]
```

Default must be No.

### Apply reporting

Apply is reported as one truthful progress pair (start line, completed line)
around the actual apply-and-validate operation; per-stage lines are printed
only for stages that independently executed. The two-line (start/finish)
presentation is the accepted baseline for both TTY and redirected output;
in-place updates are a possible future decision.

```text
… Applying and validating Poimen setup changes
✓ Setup changes applied and validated
```

Never report success before post-write validation completes.

## 7. Completion and agent-native handoff

Successful setup output:

```text
✓ Poimen setup completed

Workspace     third-party-vendors
Control repo  example-control-repo
AI agents     Claude Code, OpenAI Codex
Repos         2 registered, 2 locally available

Repo knowledge has not been initialized.

Next, open an enabled AI coding agent in this workspace and run:
  <native Poimen workspace-knowledge skill> repo --id apollo-external-api

To initialize the current repo instead:
  <native Poimen workspace-knowledge skill> --here
```

If several agents are enabled, show a small native-command table:

```text
AGENT          INIT A REGISTERED REPO
Claude Code    /poimen-workspace-knowledge repo --id <repo-id>
OpenAI Codex   $poimen-workspace-knowledge repo --id <repo-id>
```

The adapter owns exact syntax. Do not manufacture a command for an unverified adapter.

## 8. `poimen config` journey

With no arguments, show current state as a dashboard, not an edit wizard:

```text
Poimen configuration

WORKSPACE ID           ROLE           CONTROL REPO          STATUS
third-party-vendors    Control        example-control-repo  Valid

AI CODING AGENT    ENABLED    AVAILABILITY    VERIFICATION
Claude Code        Yes        Available       Verified
OpenAI Codex       Yes        Available       Verified

REPO ID                 NAME                   TYPE               BINDING
apollo-external-api     Apollo External API    Backend service    Available
partner-portal-fe       Partner Portal FE      Web application    Available

2 repos
```

Edits use the same collect → validate → review → apply flow as setup. Do not re-run
first-time explanations unless the user requests help.

## 9. Canonical table headers

All human-readable tables must include headers.

| Table | Required headers |
|---|---|
| Registered repos | `REPO ID`, `NAME`, `TYPE`, `BINDING` |
| AI coding agents | `AI CODING AGENT`, `ENABLED`, `AVAILABILITY`, `VERIFICATION` |
| Integrations | `CAPABILITY`, `PROVIDER`, `AGENT`, `POLICY`, `CONNECTION` |
| Model mappings | `AI CODING AGENT`, `CAPABILITY`, `MODEL`, `STATUS` |
| Planned file mutations | `ACTION`, `SCOPE`, `PATH`, `REASON` |
| Validation | `CHECK`, `STATUS`, `DETAIL` |
| Native handoff | `AI CODING AGENT`, `COMMAND`, `MODEL` |

Identity is presented as an aligned key-value block (Mode, Repo ID,
Workspace ID, Role, Namespace), not a table. Status cells carry one fact
each from the canonical vocabulary: `Enabled`/`Disabled`,
`Available`/`Not detected`, `Verified`/`Pending`/`Failed`, `Not bound`,
`Not configured`, `Verified (attested)` for user-attested model mappings,
and `BLOCKED` for unappliable plan entries. Compound cells such as
"Enabled, Pending binding" are not allowed.

Header rules:

- Uppercase headers.
- Stable ordering.
- Left-align text.
- Use `—` for an intentionally empty human-readable value; never use it in JSON/YAML.
- Preserve saved display names and acronyms (`API`, `FE`, `UI`, `CLI`, `SDK`).
- Add a short count after collection tables: `2 repos`.
- Do not silently hide columns because values are unknown; show an honest state.

## 10. Mutation preview

The default human view is a grouped summary by state boundary with
sentence-form totals; the flat file-level table is available on demand
("Review the full file list?"), and is always printed for dry-run and
non-interactive output. Blocked entries are always listed in full. No-op
plans collapse to totals plus one sentence; the unchanged ledger is never
dumped.

```text
Planned changes
  Tracked framework contracts   .poimen/            96 to create
  Tracked project state         .poimen-project/     2 to create
  Local bindings                .poimen-local/       1 to create
  Agent materializations        .claude/ .codex/    30 to create
  Managed root files            AGENTS.md CLAUDE.md  2 to create

  132 files to create, 0 to update.
```

File-level detail groups by ownership boundary:

```text
Tracked changes

ACTION    SCOPE       PATH                                  REASON
CREATE    Workspace   .example-project/workspace.yaml       Workspace configuration
UPDATE    Framework   .example/adapters/catalog.yaml        Enable selected adapters

Local-only changes

ACTION    SCOPE       PATH                                  REASON
CREATE    Local       .example-local/config.yaml            Local bindings
```

Allowed actions: `CREATE`, `UPDATE`, `REMOVE`, `UNCHANGED`, `BLOCKED`
(the human rendering of internal `CONFLICT`/`NOT_IMPLEMENTED` states).

If removal is possible, list every affected path and require explicit confirmation.

### Phase Change Review

Agent-executed lifecycle phases use the same calm, review-first grammar for actual
mutations. The semantic source is the neutral lifecycle contract, not an adapter:

```text
Human Review — File Changes

Phase: Implementation
Changed: 2 files — 1 added · 1 modified

CHANGE    FILE                         REVIEW FOCUS
MODIFIED  src/services/orders.ts       Business behavior
ADDED     tests/orders.test.ts          Test scenarios
```

Always render the section, including `No files were changed by this phase.` Semantic
meaning never depends on color. Unexpected mutations retain a literal warning label and
their path. Normal output lists paths and concise rationale, never full diffs, raw
evidence, file contents, secrets, absolute machine paths, or `.git/**`. Multi-repo output
prefixes paths with stable repo IDs. Narrow/plain output may switch from a table to
aligned lines but must not omit any entry or classification.

## 11. Prompts and confirmations

Use:

```text
Apply this setup? [y/N]
```

```text
Save these configuration changes? [y/N]
```

Rules:

- Destructive or broad writes default to Yes after the exact plan is shown.
- Never combine permission to inspect with permission to write.
- Never treat Enter as Yes when the displayed default is No.
- In non-interactive mode, fail with an actionable message unless the command provides
  an explicit, documented approval flag.
- Secret values must never appear in prompts, previews, history, or files.

## 12. Errors

Structure:

```text
ERROR  <short problem>

<one-sentence cause when known>

State:
  <files-changed fact, e.g. "No files were changed.">

Next:
  <exact corrective command or action>
```

The State block is emitted by the shared error presenter and never embedded
in message text. Cancellation always reads
`<Command> cancelled. No files were changed.`

Example:

```text
ERROR  Repo path is unavailable

The local binding for apollo-external-api does not resolve on this machine.

State:
  No files were changed.

Next:
  poimen config --manage-repos
```

Do not print a stack trace unless debug mode is explicitly enabled.

## 13. Help

Top-level help order:

1. One-sentence purpose
2. Usage
3. Commands
4. Global options
5. Two common examples
6. Documentation link

```text
Usage: poimen [OPTIONS] COMMAND

Commands:
  setup    Configure Poimen, a workspace, AI coding agents, and repos
  config   View or change Poimen configuration
```

Help must not advertise removed or internal commands.

## 14. Structured and non-interactive output

If structured output is supported, use:

```text
--format table|json|yaml
```

`table` is the interactive default. JSON/YAML must:

- write data only to stdout;
- write warnings/errors to stderr;
- exclude banners, spinners, ANSI sequences, and prose;
- use stable field names and documented versioning;
- return non-zero exit codes on failure.

If structured output is not currently approved for a command, do not invent it merely
to satisfy this document; record it as a follow-up decision.

## 15. Accessibility and platform behavior

- Support keyboard-only navigation.
- Never rely on color, animation, or symbols alone.
- Honor narrow terminals; switch tables to vertical key/value blocks below a tested
  width.
- Force safe UTF-8 handling on Windows and replace unsupported glyphs instead of
  crashing.
- Avoid rapid spinner updates in screen readers or redirected output.
- Respect `NO_COLOR`.
- Keep all essential output understandable as plain text.

## 16. Implementation architecture

Use the shared presentation modules under `src/ui/`:

- `terminal.ts` (tones, symbols, capability gating)
- `prompt-theme.ts` (prompt grammar, count(), checkbox instructions)
- `presenters/` (`error`, `cancel`, `result`)
- `views/` (`preview`, `agents`, `integrations`, `repos`, `models`,
  `next-step`, `dashboard`)
- `data-table.ts` (canonical tables and the narrow vertical fallback)

Commands provide structured view models; renderers own styling. Business logic must not
emit ad-hoc ANSI strings.

Use one canonical status vocabulary and one table schema per collection. Interactive,
plain-text, and structured renderers must consume the same data.

## 17. Validation checklist

- Golden/snapshot tests for help, setup review, config dashboard, errors, and completion.
- A glyph-leak test: no raw status glyph literal outside `src/ui/terminal.ts`
  (input-parsing code is explicitly exempt).
- TTY and non-TTY tests.
- `NO_COLOR` test.
- Windows UTF-8/fallback test.
- Narrow-terminal test.
- Cancellation writes nothing.
- Apply defaults to Yes.
- Post-write validation gates success.
- All repo tables contain the required headers.
- Saved acronyms remain unchanged.
- No selection-precedence field, prompt, output, fixture, or migration remains.
- No removed command appears in help, docs, completion, tests, or examples.
- Agent-native commands are rendered only from adapter descriptors.

## 18. Reference evidence and intentional differences

Verified from the official GitHub Spec Kit source and README on 2026-07-24:

- Its CLI uses Rich panels, alignment, tables, a banner group, step tracking, and
  keyboard selection.
- It suppresses the banner for help and shows a concise usage hint when invoked without
  a command.
- It handles Windows output encoding defensively.
- Its getting-started journey initializes through the CLI and then moves users into
  agent-native commands/skills.

Poimen intentionally differs by keeping its CLI limited to setup/config and placing
semantic repo knowledge initialization entirely in the enabled agent's native skill.
## Intent-first integration and repo command additions

`poimen integration list|add|remove|status` and `poimen repo list|add` are public command
groups. Integration selection is one flat searchable multi-select catalog followed by a
deterministic restrictive-policy summary. Pending native setup is presented separately
from workspace selection. The retained config aliases route to the same implementations.

Structured collections use the shared `DataTable` family and centralized heading and
status palettes. At 64 columns the compact table remains active; below that boundary rows
become vertical labeled records. Plain, redirected, CI, dumb-terminal, and limited
Windows-Unicode output always retains textual status meaning.
