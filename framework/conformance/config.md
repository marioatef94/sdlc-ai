---
scope: framework
suite: config
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Conformance suite: configuration workflow

Required future conformance tests for `poimen config --agent <agent-id>`
(contract: `.poimen/workflows/config.md`, `.poimen/onboarding/config-command.md`).
**Partially implemented (2026-07-09):** the local Claude Code pilot CLI executes the cases marked `implemented` below via its Vitest suite; every other case remains a specification. A case moves to `implemented`/`verified` only with captured evidence (PG-004).

Common preconditions unless stated otherwise: a clean repo containing only
`.poimen/**` (the framework-source stage), a future implemented CLI/materializer.

## Integration-management additions (2026-07-30)

- Enabled adapters report MCP discovery independently; unsupported and failed discovery are
  visible without hiding successful agents.
- `poimen config --integration` is interactive, action-based, previews tracked and local
  Poimen changes, and preserves native installations and authentication.
- Normal selection is one flat searchable connection list with no capability/provider/
  transport questionnaire. Portable policy is keyed by stable connection ID; local facts
  are keyed by agent and native ID.
- Unknown MCPs are selectable without catalog changes and receive `unclassified`,
  manual-only, restrictive defaults. Catalog mappings only enhance trusted classification.
- Cancellation and dry-run produce zero writes. Manual declarations cannot produce a
  passed verification result.
- Legacy configuration is readable, never silently rewritten, and migration is previewed
  and confirmation-gated while preserving non-secret references and stricter permissions.
- Advanced custom contracts remain regular Markdown/YAML files confined to the active
  project integration directory and cannot add executable discovery or verification.
- Integration success follows persisted reread plus schema, semantic, verification-integrity,
  and identity validation; failed validation rolls back managed changes.

---

## CONF-CFG-001 — Dry-run writes nothing

- Purpose: prove the documented dry-run flag has zero side effects.
- Preconditions: common; filesystem snapshot taken.
- Inputs: `poimen config --agent claude-code --dry-run` (flag contract:
  `.poimen/onboarding/config-command.md` "Dry run").
- Execution expectation: the workflow produces the full preview (files and managed
  sections that would be created, changed, preserved, or conflicted) and exits without
  writing — no project files, no local files, no adapter-native files, and no
  verification-timestamp updates.
- Expected result: byte-identical filesystem before/after — including `.poimen-local/`.
  Any write is a non-success conformance result.
- Failure meaning: dry-run mutates state; the preview contract is broken.
- Required evidence: before/after recursive tree + hash comparison.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "dry-run writes nothing: full directory snapshot is identical" (uses the documented --dry-run flag). Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-CFG-002 — Preview occurs before apply

- Purpose: prove no write happens before the human sees the exact diff.
- Preconditions: common.
- Inputs: a configuration run instrumented to record event order.
- Execution expectation: preview event(s) strictly precede any write event.
- Expected result: ordered log shows preview → approval → writes; no write precedes approval.
- Failure meaning: silent writes; human approval is decorative.
- Required evidence: captured event/trace log with ordering.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "rejection writes nothing" + "non-interactive terminal fails safely" (no write occurs before approval). Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).
- Coverage note: event-order tracing not implemented; ordering proven by zero-write-before-approval snapshots.

## CONF-CFG-003 — Human rejection causes zero writes

- Purpose: prove rejection aborts cleanly.
- Preconditions: common; snapshot taken.
- Inputs: configuration run where the human rejects the previewed change set.
- Execution expectation: workflow reports `rejected-by-human` and stops.
- Expected result: zero file changes anywhere.
- Failure meaning: rejection is not honored; the approval gate is fictional.
- Required evidence: rejection transcript + before/after hash comparison.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "rejection writes nothing and reports cancellation". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-CFG-004 — No agent is enabled by default

- Purpose: prove enabling requires explicit selection.
- Preconditions: common.
- Inputs: any config operation that does not name an agent (status/list forms).
- Execution expectation: no `ai_agents.<id>.enabled: true` appears.
- Expected result: `project.yaml` (if created) has an empty/disabled `ai_agents` map.
- Failure meaning: default enablement violates the adapter contract and catalog rules.
- Required evidence: resulting `project.yaml` content.
- Implementation status: specified

## CONF-CFG-005 — Only selected adapters are materialized

- Purpose: prove a catalog descriptor alone never causes generation.
- Preconditions: common; catalog contains `claude-code` and `codex`.
- Inputs: `poimen config --agent claude-code`, approved.
- Execution expectation: only claude-code's declared files plus core-owned outputs are written.
- Expected result: no `.codex/**`, no `.agents/**` created.
- Failure meaning: descriptor existence triggers materialization — explicit selection is bypassed.
- Required evidence: post-run file listing vs the two descriptors' declarations.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "apply generates core files and Claude files per the descriptor inventory" (asserts no .codex/** and no .agents/** are created). Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-CFG-006 — Config does not inspect repo source code

- Purpose: prove config reads only configuration and framework contracts.
- Preconditions: repo containing `.poimen/**` plus marked source files.
- Inputs: full configuration run with file-access tracing.
- Execution expectation: reads limited to `.poimen/**`, existing Poimen state, and the
  native agent config files the merge policy reconciles.
- Expected result: no source-file reads recorded.
- Failure meaning: config exceeds its read boundary (contract "Allowed reads").
- Required evidence: file-access trace.
- Implementation status: specified

## CONF-CFG-007 — Config does not create project knowledge

- Purpose: prove knowledge generation belongs to init only.
- Preconditions: common.
- Inputs: approved configuration run.
- Execution expectation: configuration completes fully.
- Expected result: `.poimen-project/knowledge/` absent.
- Failure meaning: config/init ownership boundary violated.
- Required evidence: post-run tree listing.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "apply generates core files..." (asserts .poimen-project/knowledge/ absent after config). Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-CFG-008 — Config does not create tasks

- Purpose: prove adoption never starts delivery.
- Preconditions: common.
- Inputs: approved configuration run.
- Execution expectation: configuration completes fully.
- Expected result: `.poimen-project/tasks/` absent; no manifest exists.
- Failure meaning: adoption workflow started the lifecycle (PG-001 violation at adoption level).
- Required evidence: post-run tree listing.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "apply generates core files..." (asserts .poimen-project/tasks/ absent after config). Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-CFG-009 — Credentials are never written

- Purpose: prove no secret value lands in any Poimen-generated file.
- Preconditions: environment seeded with detectable canary secrets (fake tokens/keys).
- Inputs: full configuration + verification run.
- Execution expectation: generated files reference at most non-secret names.
- Expected result: secret scan of all generated files finds zero canaries and zero
  secret-pattern matches.
- Failure meaning: PG-007 violation — credential leakage into Poimen files.
- Required evidence: secret-scan report over the generated set.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "no credentials or secret material is written to any generated file". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).
- Coverage note: secret-pattern scan over all generated files; canary-seeded environment variant not executed.

## CONF-CFG-010 — Identical repeated configuration is idempotent

- Purpose: prove reruns are no-ops.
- Preconditions: a repo already configured with the same selection.
- Inputs: the identical `poimen config --agent <agent-id>` run, approved.
- Execution expectation: workflow detects no drift.
- Expected result: zero file changes (byte-identical tree), report states "no changes".
- Failure meaning: non-idempotent materialization; silent regeneration risk.
- Required evidence: before/after hash comparison + run report.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/config/config.test.ts :: "repeated configuration is idempotent: dry-run shows only NO_CHANGE and re-apply writes nothing". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).
