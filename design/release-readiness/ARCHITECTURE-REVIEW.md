# Architecture review

Codebase at the release candidate: ~22 k lines of TypeScript in `src/`, 224 framework assets, two
runtime dependencies, 1,103 automated tests.

## Strengths

- **Neutral core, adapter edges.** Lifecycle contracts, schemas, guardrails and workflows live in
  `framework/`; agent-specific rendering is isolated in adapters. No provider-specific logic leaked into
  the core during this program.
- **Single write path.** Almost all managed writes go through `applyStaged`/`writeContainedFile`, which
  made the security fixes local and testable.
- **Separation of state.** Tracked (`.poimen/`, `.poimen-project/`), machine-local (`.poimen-local/`)
  and agent-native files are distinct and validated against schemas.
- **Decision log.** Accepted decisions (D-0xx) made it possible to judge PR #29 objectively.

## Issues

| ID | Area | Current state | Problem | Recommendation | Priority |
|---|---|---|---|---|---|
| ARC-01 | Lifecycle enforcement | Phase order and approvals are executed by agents from Markdown; helper functions (`startPhase`, `finishPhase`, `parseRequirementsInvocation`) are used only by tests | Governance is advisory inside agent sessions | Expose a `poimen lifecycle check` used by workflows at phase start/end (deterministic gate, agent-agnostic) | P2 |
| ARC-02 | Adapter declarations | `adapter.yaml` generated-file lists drift from what is generated (fixed for Codex policy files) | Drift is silent | A test that renders every adapter and compares with its declaration | P2 |
| ARC-03 | Concurrency | Task state files are read-modify-write without locks | Rare lost updates with concurrent commands | Per-task lock file or compare-and-swap on revision | P3 |
| ARC-04 | Windows | Shim execution and containment previously failed on Windows | Absolute/metacharacter-safe launcher validation, native path reporting, case-insensitive containment, and newline-stable tests were added; Windows CI is now executing the full matrix | Closed when the final PR-head Windows run is green | P1 release gate |
| ARC-05 | Single-page docs | 700 KB `index.html` maintained by hand with a JSON data file | Hard to edit; drift risk | Generate the command reference from the CLI's command tree (the sync test is a first step) | P3 |
| ARC-06 | PR #29 Unified Routing | Stale, conflicts with D-079/D-091 | Merging would introduce a second routing policy | Port only the read-only route overview through a new decision entry | P3 |
| ARC-07 | TODO/FIXME | 1 marker in `src/` | — | None needed | — |

## Decision-log entries made in this program

- D-092 Smart Merge bulk approval (renumbered from a duplicate D-090), with review-fix addendum.
- Recommended new entries (not written, human approval needed): non-interactive `config` as the
  supported scripted setup path (UX-01); npm publication model (beta dist-tag, two-job provenance release).
