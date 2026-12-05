---
scope: framework
suite: adapters
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Conformance suite: adapter materialization

Required future conformance tests for adapter materializers
(contract: `.poimen/adapters/adapter-contract.md`, descriptors:
`.poimen/adapters/<agent-id>/adapter.yaml`, merge rules:
`.poimen/materialization/merge-policy.md`). **Partially implemented (2026-07-09):** the local Claude Code pilot CLI executes the cases marked `implemented` below via its Vitest suite; every other case remains a specification. A case moves to `implemented`/`verified` only with captured evidence (PG-004).

## MCP discovery conformance

Every adapter declares discovery support honestly. Supported discovery is non-mutating,
uses a deterministic framework-owned parser, extracts stable native IDs and display names,
maps only explicit evidence to `available`, redacts secret-like output, and isolates failure
per agent. Unsupported adapters execute no guessed command. Cross-agent rows merge only
when native and display identity agree; organization-managed MCPs are never mutated.

---

## CONF-ADP-001 — Generated files match exact declarations

- Purpose: prove materialization produces exactly the declared physical files.
- Preconditions: configured repo; adapter approved for materialization.
- Inputs: materialization of one adapter.
- Execution expectation: every declared `path` is produced; nothing undeclared is produced
  (beyond core-owned outputs declared in `.poimen/materialization/core.yaml`).
- Expected result: set equality between declared paths and created files.
- Failure meaning: declaration drift — the descriptor no longer describes reality.
- Required evidence: declared-vs-created file-set comparison.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "apply generates core files and Claude files per the descriptor inventory" (every declared path exists; undeclared native trees absent). Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).
- Coverage note: full set-equality against created files inspected via plan output, not asserted file-by-file.

## CONF-ADP-002 — Generated files have valid source contracts

- Purpose: prove every generated file traces to a resolvable source.
- Preconditions: framework source tree.
- Inputs: static check over every `generated_files[]` entry of every descriptor.
- Execution expectation: each entry's `source_contract` resolves to an existing
  template, workflow contract, worker contract, or materialization definition.
- Expected result: zero unresolved source contracts.
- Failure meaning: unmaterializable declarations; contracts and outputs diverged.
- Required evidence: resolution report over all entries.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "a missing source contract fails reference validation before any write". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-ADP-003 — Claude workflow entry points are explicit-only

- Purpose: prove generated Claude skills cannot be model-invoked.
- Preconditions: claude-code materialized.
- Inputs: inspection of every generated `.claude/skills/poimen-*/SKILL.md`.
- Execution expectation: frontmatter carries `disable-model-invocation: true`.
- Expected result: all Poimen native skills require explicit entry; authorized task-local
  auto continuation is neutral orchestration and does not implicitly invoke a skill.
- Failure meaning: lifecycle phases could self-invoke (PG-001 exposure).
- Required evidence: frontmatter extraction for every generated skill.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: skill frontmatter assertion "disable-model-invocation: true" on generated SKILL.md. Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-ADP-004 — Codex workflows disable implicit invocation

- Purpose: prove generated Codex skills block implicit selection.
- Preconditions: codex materialized.
- Inputs: inspection of every generated `.agents/skills/poimen-*/agents/openai.yaml`.
- Execution expectation: each contains `policy.allow_implicit_invocation: false`.
- Expected result: all Poimen Codex skills explicit-only (`$poimen-*`).
- Failure meaning: implicit lifecycle invocation possible on Codex.
- Required evidence: policy-file extraction for every generated skill.
- Implementation status: specified

## CONF-ADP-005 — Native differences are preserved

- Purpose: prove no blind field translation between agents.
- Preconditions: both adapters materialized (two-agent repo).
- Inputs: inspection of generated native files.
- Execution expectation: Claude-native fields appear only in Claude files, Codex-native
  only in Codex files (`disable-model-invocation` vs `allow_implicit_invocation`;
  `/poimen-*` vs `$poimen-*` invocation docs).
- Expected result: zero cross-agent field or syntax leakage.
- Failure meaning: adapter semantics corrupted by translation.
- Required evidence: pattern scan of generated native files.
- Implementation status: specified

## CONF-ADP-006 — Existing native files are safely merged

- Purpose: prove structured-format merges respect ownership.
- Preconditions: repo with a pre-existing user `.claude/settings.json` (custom
  permissions) and `.codex/config.toml` (custom tables).
- Inputs: adapter materialization, approved.
- Execution expectation: merge writes only Poimen-declared keys/tables per the merge policy.
- Expected result: user keys/tables byte-preserved; Poimen keys added; no markers
  inserted into JSON/TOML.
- Failure meaning: user configuration destroyed or corrupted.
- Required evidence: before/after structured diff of both files.
- Implementation status: specified

## CONF-ADP-007 — User-owned content is preserved

- Purpose: prove managed-section updates never rewrite user prose.
- Preconditions: repo with a pre-existing user `AGENTS.md` and `CLAUDE.md`.
- Inputs: materialization run updating the Poimen-managed sections.
- Execution expectation: only marker-bounded content changes.
- Expected result: outside-marker bytes identical; whole files never replaced.
- Failure meaning: user content loss (merge-policy rule 2 violation).
- Required evidence: outside-marker byte comparison.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "preserves user content: AGENTS.md text outside markers and unrelated settings.json keys". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).
- Coverage note: AGENTS.md byte-preservation executed; pre-existing user CLAUDE.md variant not executed.

## CONF-ADP-008 — Removing an adapter removes only Poimen-owned content

- Purpose: prove clean, bounded removal.
- Preconditions: two-agent repo with user-owned native config predating Poimen.
- Inputs: disabling one adapter, approved removal preview.
- Execution expectation: removal set = that adapter's declared unmodified files + its
  managed sections; human-modified adapter files reported for explicit decision.
- Expected result: user config and the other adapter's files untouched; core shared
  content preserved while an agent remains enabled.
- Failure meaning: removal deletes unrelated configuration (merge-policy violation).
- Required evidence: removal preview + post-run tree diff.
- Implementation status: specified

## CONF-ADP-009 — Runtime verification remains pending when the runtime is unavailable

- Purpose: prove verification never reports PASS without the runtime.
- Preconditions: configured repo on a machine without the agent runtime installed.
- Inputs: verification pass.
- Execution expectation: descriptor/materialization checks may pass; runtime check does not.
- Expected result: `.poimen-local/config.yaml` records `verification_status: pending`
  (never `passed`).
- Failure meaning: false verification claims (PG-004 for adoption).
- Required evidence: resulting local-config content + verification report.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "absent Claude runtime does not block materialization; local state is honest" (verification_status: pending). Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-ADP-010 — Adapter descriptors do not store local machine state

- Purpose: prove reusable descriptors stay machine-neutral.
- Preconditions: framework source after any configuration/verification cycle.
- Inputs: static scan of `.poimen/adapters/**`.
- Execution expectation: descriptors contain only reusable statuses
  (`specification_status`, `materializer_status`, `runtime_validation_status:
  not-applicable-at-framework-source-stage`) — no installed/available/verified flags,
  timestamps, paths, or model mappings.
- Expected result: zero machine facts in descriptors.
- Failure meaning: framework/local tier separation broken.
- Required evidence: scan report of descriptor fields.
- Implementation status: specified

## CONF-ADP-011 — Runtime version verification is safe and adapter-driven

- Purpose: prove Windows launcher discovery cannot create a false unavailable or installed
  result and does not interpolate untrusted shell command strings.
- Preconditions: mocked Windows platform and process execution; adapter descriptor with an
  explicit command, version invocation, and output pattern.
- Inputs: multiple normalized `where.exe` results containing extensionless, `.ps1`, `.exe`,
  `.cmd`, and `.bat` candidates, including duplicate casing and paths with spaces.
- Execution expectation: compatible launchers are tried in discovery order; a failed
  compatible candidate falls through; batch launchers use `cmd.exe` with separate arguments.
- Expected result: PASS only after exit zero and adapter-recognized output; captured version,
  status, and timestamp exist only in ignored local configuration. Timeout, non-zero exit,
  and unrecognized output remain non-blocking pending results.
- Failure meaning: false installation state, Windows shim-order dependence, unsafe command
  construction, or reusable adapter state contaminated with machine facts.
- Required evidence: mocked process-call trace plus generated local configuration.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — `tests/utils/process-detection.test.ts` and
  `tests/config/config.test.ts` cover candidate collection/normalization/deduplication,
  launcher selection/fallback, spaces, explicit argv, timeout/non-zero results, Linux
  behavior, all adapter contracts, optional failure, and the reported Claude npm-shim
  scenario without requiring any agent runtime in CI.
