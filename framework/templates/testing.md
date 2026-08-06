# Testing & Evidence: <task-id>

<!-- Phase 6 artifact. Role: test-engineer. Evidence rules:
     {{paths.runtime}}/governance/evidence-policy.md. Raw output →
     {{paths.local}}/tasks/<task-id>/raw/. Mandatory sections marked (M). -->

## Test matrix (M)

| # | Scenario | Traces to (Rn) | Classification | Status | Evidence |
|---|---|---|---|---|---|

<!-- Classification: AUTOMATABLE_NOW | AUTOMATABLE_WITH_SETUP | PARTIALLY_AUTOMATABLE |
     HUMAN_ONLY | NOT_APPLICABLE
     Status: EXECUTED-PASS | EXECUTED-FAIL | INSPECTED | PROPOSED | UNAVAILABLE
     Never report INSPECTED/PROPOSED work as executed (PG-004). -->

## Executed commands (M — may be empty only if nothing was executable)

| Command | Result | Key output (curated) | Raw log |
|---|---|---|---|

## QA-provided test cases (if any)

<!-- Normalized: scenario / preconditions / steps / expected → classified in the matrix. -->

## Cloud / browser / design evidence (if capabilities enabled and approved)

<!-- Curated evidence from configured integration evidence workers. -->

## Coverage of acceptance criteria (M)

<!-- Every requirement: evidenced, or an honest gap with classification. -->

## Knowledge reconciliation check (M when repository_knowledge_impact.required)

<!-- Verify implementation.md's knowledge_reconciliation: required documents updated,
     updated content matches implemented behavior, planned vs. actual agree, no
     task-specific or speculative content leaked into stable knowledge. A missing
     required update is an honest gap here, not a silent pass. -->

## Human-only validation required (M — may be "none")

<!-- Explicit checklist for the human reviewer, with instructions. -->

## Limitations (M — may be "none")

<!-- What could not be validated and why (no credentials, env-only behavior, etc.). -->

## Phase transition (M)

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md. Next phase: review. -->
