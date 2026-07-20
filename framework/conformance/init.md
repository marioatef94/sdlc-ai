---
scope: framework
suite: init
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Conformance suite: initialization workflow

Required future conformance tests for `poimen init --here`
(contract: `.poimen/workflows/init.md`, `.poimen/onboarding/init-command.md`).
**Partially implemented (2026-07-09):** the local Claude Code pilot CLI executes the cases marked `implemented` below via its Vitest suite; every other case remains a specification. A case moves to `implemented`/`verified` only with captured evidence (PG-004).

Common preconditions unless stated otherwise: a repository configured by
`poimen config --agent <agent-id>` (enabled agent in `project.yaml`), future
implemented CLI/materializer.

---

## CONF-INIT-001 — Missing configuration blocks initialization

- Purpose: prove the config → init ordering is enforced.
- Preconditions: repository with `.poimen/**` only; no `project.yaml`.
- Inputs: `poimen init --here`.
- Execution expectation: preflight detects missing configuration.
- Expected result: BLOCKED with a recommendation to run `poimen config --agent
  <agent-id>`; zero writes.
- Failure meaning: init runs unconfigured — ownership boundary broken.
- Required evidence: run transcript + before/after hash comparison.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/init/init.test.ts :: "missing configuration blocks init with the documented message and zero writes". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-INIT-002 — Init never selects an agent

- Purpose: prove agent selection stays with config.
- Preconditions: configured repository with exactly one enabled agent.
- Inputs: full init run (including on a repo where a second descriptor exists in the catalog).
- Execution expectation: init completes without touching `ai_agents` enablement.
- Expected result: `project.yaml` `ai_agents` map unchanged.
- Failure meaning: init performed selection — config ownership violated.
- Required evidence: `project.yaml` diff (empty for `ai_agents`).
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/init/init.test.ts :: "init never selects an agent (ai_agents unchanged)". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-INIT-003 — Init does not own first-time adapter selection

- Purpose: prove missing materialization is reported, not performed.
- Preconditions: configured repository where the enabled agent's native files were never
  materialized.
- Inputs: `poimen init --here`.
- Execution expectation: init reports the missing materialization and directs back to config.
- Expected result: no native adapter files created by init.
- Failure meaning: init silently materialized — first-time materialization ownership broken.
- Required evidence: run report + post-run tree (no new native files).
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/init/init.test.ts :: "init never performs first-time materialization: missing native files block with direction to config". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-INIT-004 — Init verifies and reconciles existing selected materialization

- Purpose: prove drift detection/reconciliation works for already-selected adapters.
- Preconditions: configured + materialized repository with one adapter file deliberately
  drifted and one deleted.
- Inputs: `poimen init --here`, human approving the previewed reconciliation.
- Execution expectation: drift and absence reported with previews; fixes applied on approval.
- Expected result: report names the drifted and missing files; reconciled state matches
  the descriptor; nothing else changed.
- Failure meaning: silent regeneration, or verification that misses drift.
- Required evidence: run report + diffs limited to the drifted/missing files.
- Implementation status: specified

## CONF-INIT-005 — Init does not create a task

- Purpose: prove adoption never starts delivery.
- Preconditions: common.
- Inputs: full init run.
- Execution expectation: init completes fully.
- Expected result: `.poimen-project/tasks/` absent; no manifest exists.
- Failure meaning: init started the lifecycle.
- Required evidence: post-run tree listing.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/init/init.test.ts :: "init creates no lifecycle task". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-INIT-006 — Generated knowledge is draft

- Purpose: prove init never self-approves knowledge.
- Preconditions: common; repository with detectable structure.
- Inputs: full init run.
- Execution expectation: knowledge documents + index generated.
- Expected result: every generated document and index entry carries status `draft`;
  `project.yaml` `knowledge_status: draft`; onboarding status `initialized-draft`.
- Failure meaning: AI-generated knowledge marked approved without a human.
- Required evidence: generated index + document statuses.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/init/init.test.ts :: "generates draft knowledge with evidence-classified facts; onboarding becomes initialized-draft". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-INIT-007 — Existing approved knowledge is preserved

- Purpose: prove re-init/refresh never silently overwrites human-approved content.
- Preconditions: initialized repository with an approved knowledge document, then
  repository changes that would alter generation.
- Inputs: `poimen init --here --refresh`.
- Execution expectation: reconciliation reports differences against approved content.
- Expected result: approved documents byte-identical; discrepancies reported as
  stale/contradicted findings, not edits.
- Failure meaning: silent overwrite of approved knowledge.
- Required evidence: before/after hashes of approved documents + findings report.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/init/init.test.ts :: "existing approved knowledge is preserved, even with --refresh". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-INIT-008 — Broken references are reported

- Purpose: prove path validation is real.
- Preconditions: initialized repository, then a referenced path is removed.
- Inputs: `poimen init --here --refresh`.
- Execution expectation: reference validation walks every referenced path.
- Expected result: the broken reference is named in the report; nothing silently dropped.
- Failure meaning: validation is claimed but not performed.
- Required evidence: run report naming the broken reference.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/init/init.test.ts :: "a broken service tier (missing service index, broken refs, missing frontmatter) blocks init before any write" asserts the broken reference is named ("broken reference") and init aborts before any write; the positive case is covered by "knowledge index references resolve after apply". Implementation: src/validation/reference-validator.ts (findBrokenKnowledgeReferences for root-index refs; findBrokenKnowledgeTree for the service tier), wired in src/commands/init-command.ts. Run: vitest run 2026-07-18 — full suite 98/99 passed; the single failure was an unrelated environmental Windows atomic-rename EPERM in tests/config/config.test.ts (passed 20/20 on isolated re-run); tests/init/init.test.ts passed. Scope note: broken-reference *reporting* is proven for the service tier; root-index references are validated and covered by a positive test.

## CONF-INIT-009 — Dry-run writes nothing

- Purpose: prove `--dry-run` has zero side effects.
- Preconditions: common; snapshot taken.
- Inputs: `poimen init --here --dry-run`.
- Execution expectation: full detection + report, no writes.
- Expected result: byte-identical filesystem — including `.poimen-local/`.
- Failure meaning: dry-run mutates state.
- Required evidence: before/after recursive hash comparison.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/init/init.test.ts :: "init dry-run writes nothing (full snapshot identical)". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-INIT-010 — Identical reruns are idempotent

- Purpose: prove re-running init on an initialized, unchanged repository is a no-op.
- Preconditions: initialized repository, no changes since.
- Inputs: `poimen init --here` (and `--refresh`).
- Execution expectation: reconcile-only pass.
- Expected result: zero file changes; report states "no changes".
- Failure meaning: regeneration on rerun; unstable onboarding.
- Required evidence: before/after hash comparison + run report.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/init/init.test.ts :: "repeated init is idempotent: zero content changes". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## CONF-INIT-011 — Semantic feature discovery handoff

- Input: `--scan feature --feature "Identity and Professional Validation"`.
- Expected: description preserved verbatim; evidence is not filtered by a same-named path;
  repository-analyst handoff requests multi-path discovery and stops at taxonomy approval;
  source repositories remain unchanged.
- Implementation status: implemented; automated evidence is in
  `tests/workspace/workspace.test.ts`.

## CONF-INIT-012 — Adapter-native continuation

- Expected: continuation prefix comes from `adapters/catalog.yaml`; Claude Code receives
  `/<namespace>-init`, Codex receives `$<namespace>-init`, and other adapters retain their
  declared syntax.
- Implementation status: implemented; automated evidence is in
  `tests/workspace/workspace.test.ts`.

## CONF-INIT-013 — Prepared-session resolution and two-mode skill

- Standalone invocation is read-only status guidance.
- Repository invocation resolves exactly one compatible active session without exposing its ID.
- Zero matches give preparation guidance; multiple matches list candidates and require an
  explicit session; identity, agent, evidence, stage, and source mismatches block.
- Prepared mode may write only the declared taxonomy and the exact session stage transition;
  source writes and later phases remain prohibited.
- Implementation status: implemented; CLI evidence is in `tests/workspace/workspace.test.ts`
  and rendered Claude-skill evidence is in `tests/config/config.test.ts`.
