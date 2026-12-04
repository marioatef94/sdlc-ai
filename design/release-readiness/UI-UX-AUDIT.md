# UI/UX and developer-experience audit

Method: every interactive flow was driven through a real pseudo-terminal (setup, integrations,
custom lifecycle selector, upgrade), at default and 60-column widths, with and without colour, plus
a fresh-context junior-engineer walkthrough using only the public docs, and Playwright checks of the
docs website (WCAG 2.2 AA–oriented: keyboard focus, labels, contrast-relevant structure, reflow).

## What works well

- Setup states what it will and will not do, previews every file, and writes nothing until approved.
- Every blocker names the next command; `poimen status` always ends with one next action per agent.
- Destructive choices (discard) are explicit, never preselected, and need a typed confirmation flag.
- Custom workflow preview lists selected, omitted and required approvals before anything starts.
- Human-only closure cannot be run by an agent.

## Issues and actions

| ID | Persona most affected | Issue | Action |
|---|---|---|---|
| UX-01 | Junior | Setup cannot run without a TTY; the scripted path was only in an error hint | Docs + `config --help` now present `config --agent … --yes` as the non-interactive setup (fixed) |
| UX-02 | Junior | Knowledge failed validation on first run (`owner`) | Templates and workflow fixed (E2E-03) |
| UX-03 | Daily engineer | `ERROR  Error: unknown command`, no hint | One clean error with the exact help command (fixed) |
| UX-04 | Tech lead | `repo add --path --yes` hung on duplicates | Fails fast with the flag value (fixed) |
| UX-05 | Tech lead | `--resolve` errors did not list valid repo IDs | Lists known IDs (fixed) |
| UX-06 | All | `task` group called "Read-only" but creates branches | Description corrected (fixed) |
| UX-07 | Junior | Setup files left uncommitted make the first task ask a dirty-tree question | Docs: commit setup first (fixed) |
| UX-08 | All | Long prose lines not wrapped at narrow widths | Open (P3) |
| UX-09 | All | Custom selector forgets picks after a validation error; key hint differs from other menus | Open (P3) |
| UX-10 | All | Integration search filters only after Enter (not live) | Open (P3) |
| UX-11 | All | `FORCE_COLOR` ignored when piped | Open (P3) |
| UX-12 | Junior | Unexplained terms (namespace, trust, scan scope vs context strategy vs execution mode) | Partly covered by "Vocabulary and statuses"; glossary link from Get Started recommended (P3) |
| UX-13 | Docs site | Console error on every load; horizontal drift | Fixed (Playwright verified, sticky navigation preserved) |

## Docs website checks (Playwright Chromium, 375 / 768 / 1440 px)

Zero console errors, no horizontal scrolling, one `h1`, `lang="en"`, no duplicate IDs, no broken
in-page anchors, all images with `alt`, keyboard focus visible on every focus target checked (25 tabs),
search dialog labelled, sticky header and side navigation working after the overflow fix.
