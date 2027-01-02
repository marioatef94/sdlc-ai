---
scope: framework
workflow: testing
kind: delivery
phase: 7
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workflow contract: testing (phase 7)

This is **Lifecycle Testing**, selected through `/workspace-lifecycle testing` (Codex `$workspace-lifecycle testing`) or the existing task-aware `/{{commands.skill_prefix}}-test` (Claude/Gemini) and `${{commands.skill_prefix}}-test` (Codex) entry points. It validates the current task and its acceptance criteria. Standalone `/test <type>` is a separate utility (`workflows/standalone-test.md`) and cannot complete this phase. Shared capability and evidence rules are in `governance/testing-engine.md`.

Neutral source contract for the future testing skill (Claude Code `/{{commands.skill_prefix}}-test`,
Codex `${{commands.skill_prefix}}-test`). Lifecycle authority: `{{paths.runtime}}/governance/lifecycle.md`;
evidence authority: `{{paths.runtime}}/governance/evidence-policy.md`.

## Before startup

This workflow requires an isolated Guarded launch. In a native conversation, show these steps for the human's separate terminal and stop before using tools. Never edit the checkout or run shell commands here. Hooks and Auto Mode cannot grant this permission.

1. Register locally once with `poimen setup --local`. Choose `codex`, `claude-code` or `gemini-cli`.
2. Start with `poimen iterate start --agent <id> --scope <path> --intent "<intent>"`, or use the existing session and its current generation.
3. Use `poimen launch --workflow testing --session <session> --generation <n> --agent <id> --task <task-id> --image sha256:<trusted-local-image-id> --request "<request>"`. This launch is read-only. Never pass `--edit`.

Inside the isolated worker, use only the session interface for scoped reads. Never propose changes. All subsequent instructions are subject to this limit. Report unavailable checks and missing prerequisites. Never execute project code, claim an unperformed transition or bypass a blocked action.

## Purpose

Build the complete test matrix, reconcile Plan's durable-test decisions with
Implementation's test diff, execute required durable tests through the project's native
runner, collect distinct browser/external evidence only when the matrix requires it,
diagnose executed failures, and record honest evidence with explicit gaps. Produce
curated `testing.md` plus a schema-valid normalized local result and deterministic local
HTML dashboard. Evidence breadth scales to the confirmed blast radius
(`governance/blast-radius.md`): high/critical risk requires broader cross-boundary
regression evidence, never merely the narrowest passing check.

## End of phase (required)

After persisting the phase result and transition, finalize the phase with
`poimen context phase-end --task <task-id> --phase testing --status <manifest-phase-status>`.
Follow `SHOW`: paste the Markdown summary unchanged in visible assistant text before
another tool call (between automatic phases `SHOW` may say the Poimen hook already showed it). At a stop, begin your final reply with that summary. Recover it with
`poimen task summary --last` if needed. Obey the final `NEXT` line. On `NEXT (auto)`,
load and execute the next phase contract in this same active task. Use structured
choices when the directive calls for an engineer decision.

## Invocation ownership

Manual mode is human-invoked and stops after this phase. Auto mode may enter only from
persisted task-local authorization under `governance/automatic-execution.md`.

## Preconditions

Lifecycle preflight passed · implementation phase complete on the current branch.
Works only on the current task.

## Inputs

Implemented branch · `requirements.md` (acceptance criteria) · `plan.md` (durable-test
decisions and blast radius) · `implementation.md` (test diff) ·
QA-provided cases when present.

## Execution order

1. Build the complete acceptance-criteria and blast-radius test matrix.
2. Reconcile Plan durable-test decisions with the Implementation test diff.
3. Detect missing required coverage and return it to Implementation rather than writing it.
4. Resolve each affected repository's actual native project runner.
5. Execute relevant native tests through `evidence-runner`.
6. Preserve the exact native execution status and raw-reference evidence.
7. Diagnose executed failures with `test-failure-triager` when needed, without remediation.
8. Invoke browser/external integrations only for distinct matrix evidence.
9. Reconcile every acceptance criterion and blast-radius dimension.
10. Write curated `testing.md`.
11. Write and validate `reports/testing-results.json`.
12. Generate deterministic `reports/testing-report.html` with the canonical renderer.

## Required context

Discover browser, design, cloud, or observability capabilities only when the test scope and
task signals justify their neutral operations. Resolve per active agent and freeze the result.

Role `test-engineer` · `evidence-policy.md` · `templates/testing.md` · applicable
profile testing standards · context discovery per `governance/context-discovery.md`
under the active context strategy (`project.yaml → context.mode`): mandatory set always;
testing knowledge candidates via the index chain, loaded only after selection.
Evidence the phase requires is never reduced by the cost-optimized strategy.

## Guardrail selection

Compute the Effective Guardrail Set at invocation per `guardrails/selection.md`
(kernel always; expect `testing-evidence-and-review`, plus
`integrations-and-security` when evidence runs touch cloud or browser integrations).
Record references in the task manifest `guardrails` block; runtime expansion is
machine-local per `guardrails/injection.md`.

## Allowed reads

Repo code and tests · task artifacts · test/command output · approved
integration evidence sources.

## Allowed writes

`{{paths.tasks}}/<task-id>/testing.md` (curated evidence) ·
`{{paths.local}}/tasks/<task-id>/raw/**` (raw output, never committed) ·
`{{paths.local}}/tasks/<task-id>/reports/testing-results.json` (normalized result) ·
`{{paths.local}}/tasks/<task-id>/reports/testing-report.html` (generated dashboard) ·
machine-local evidence helpers when necessary · manifest phase status. Testing does not
write durable repository test files or application code.

## Prohibited actions

Create, update, delete, weaken, or skip durable project test files; missing required
coverage returns to Implementation (`governance/automated-test-lifecycle.md`) · report
INSPECTED/PROPOSED as executed, or failed/skipped as passed (PG-004 — uses the
evidence-status vocabulary EXECUTED-PASS / EXECUTED-FAIL / INSPECTED / PROPOSED /
UNAVAILABLE, exactly) · weaken or delete tests to pass · modify application code except
returning defects to implementation · commit raw logs or secrets · start review ·
deploy · merge.

## Required role

`test-engineer` (`{{paths.runtime}}/roles/test-engineer.md`).

## Required workers

Mandatory: `evidence-runner` for bounded executable checks; await and validate its
result before consuming evidence. Conditional: `integration-agent` for one configured
cloud or browser integration per invocation, with integration ID, capability, purpose,
neutral operations, output artifact, and required wait behavior in each fresh envelope.
Conditional after an executed failure requiring diagnosis: `test-failure-triager`;
await it and keep diagnosis separate from remediation. Conditional for security-sensitive
guardrails or surfaces: `security-reviewer`; await it and never substitute parent
self-review for an unavailable isolated review.

## Required integrations

`browser-testing` on demand only when the approved matrix requires distinct browser
evidence; provider availability/configuration alone does not invoke it · `cloud`
manual-only/approval-gated reads. Unavailable →
scenario recorded UNAVAILABLE with reason, never skipped silently.

## Artifact ownership

Owns `testing.md` (curated, committed), the raw local evidence tree, the normalized local
JSON, and the generated local HTML dashboard. It does not own durable project tests.

## Approval gate

None — testing feeds review. Human-only scenarios are handed to the human as an
explicit checklist, not approvals.

## Exit criteria

Complete matrix with one classification and one status per scenario · Plan durable-test
decisions equal the Implementation test diff, or missing/unauthorized coverage is recorded
and returned to Implementation · each durable test is evidenced only by an actual native
runner · executed failures retain status while diagnosis and severity are recorded
separately · every acceptance criterion and blast-radius dimension evidenced or an honest
gap · executed commands recorded with curated output · browser/external evidence kept
separate from native-runner evidence · normalized JSON validates against
`schemas/testing-report.schema.json` before
`reporting/render-testing-report.mjs` generates the dashboard · report paths/status and
limitations stated · if `repository_knowledge_impact.required`, verify
`knowledge_reconciliation.updated_documents` matches the implemented behavior and that
`required`/`planned_documents` agree between the Plan decision and the Implementation
record — a missing required update or a mismatch is a gap, recorded honestly, not
silently passed.

## Phase-transition output

Structured result plus execution block recommending review in fresh/independent context.
Manual stops. Eligible auto persists and continues; a backward correction that changes
scope, risk, architecture, contracts, or approved assumptions pauses.

## Stop condition

Finalize with `poimen context phase-end` as described in **End of phase (required)**.
Show the Markdown phase summary verbatim in your next assistant message to the
engineer, then follow the final `NEXT` line.

## Failure behavior

Defect or missing required durable coverage → record the status/gap and return to
Implementation (then re-test); Testing does not remediate it. Environment limits →
UNAVAILABLE with reason. Renderer/schema failure is an evidence/reporting gap and never
authorizes a hand-authored canonical report. The evidence record is never
"cleaned up" to look better than reality.
