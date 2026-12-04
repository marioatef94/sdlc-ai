# Evidence register

Raw evidence is machine-local (not committed): `~/poimen-e2e/` on the maintainer's machine.

| Ref | What | Location (machine-local) |
|---|---|---|
| EV-01 | Baseline build/test logs, pack listing | `evidence/baseline/` |
| EV-02 | Independent security audit (Codex) | `evidence/audits/codex-security.md` |
| EV-03 | Command inventory and 62 `--help` outputs | `evidence/audits/inventory.md`, `tmp/inv.*/help/` |
| EV-04 | PR #29 analysis; PR #42 review and fix reports | `evidence/audits/codex-pr29.md`, `codex-pr42-review.md`, `codex-pr42-fix.md` |
| EV-05 | Independent release reviews (round 1, final) | `evidence/audits/codex-release-review.md`, `codex-final-review.md` |
| EV-06 | Competitive research (sources cited inline) | `evidence/audits/competitive.md` |
| EV-07 | PTY transcripts: setup, narrow terminal, custom lifecycle, upgrade | `evidence/e2e/*.txt` |
| EV-08 | Native Codex sessions (JSONL + last messages): knowledge, auto lifecycle, frontend manual flow | `evidence/e2e/native/` |
| EV-09 | Backend task artifacts (requirements … review, testing report HTML) | `fixtures/backend/.poimen-local/tasks/local-validate-person-names/` |
| EV-10 | Backend independent test run and HTTP verification | `evidence/e2e/backend-verify-test.log`, `backend-run.log` |
| EV-11 | Benchmarks (baseline, final, interleaved A/B), CPU profiles | `evidence/perf/`, `tmp/prof2/` |
| EV-12 | Linux container test logs | `evidence/linux-node*.log` |
| EV-13 | npm audit, gitleaks reports | `evidence/security/` |
| EV-14 | Docs and frontend Playwright specs/screenshots | `pw/*.spec.mjs`, `evidence/docs/*.png`, `evidence/reset-*.png` |
| EV-15 | Junior walkthrough report and logs | `junior1/REPORT.md`, `junior1/*.log` |
| EV-16 | Fixture repositories at pinned SHAs | `upstream/`, `fixtures/` |

## Delegation log (actual executions)

| # | Agent / model / effort | Task | Result |
|---|---|---|---|
| 1 | Codex `gpt-6.2-sol` medium, read-only | Security audit | 13 findings (3 high) |
| 2 | Claude Sonnet 5.5 (subagent) | Command/feature inventory | 59 nodes, 173 flag declarations, top-10 gaps |
| 3 | Codex, read-only | PR #29 analysis | Partial port; do not merge as-is |
| 4 | Codex, read-only | PR #42 review | REQUEST-CHANGES (2 high) |
| 5 | Codex, workspace-write | PR #42 fixes | 5 fixes, 970 tests (committed by orchestrator after review) |
| 6 | Claude Sonnet 5.5, low | TypeScript 7 upgrade (#3) | Fixed (`types: ["node"]`) |
| 7 | Claude Sonnet 5.5, low | @inquirer/prompts 8 upgrade (#49) | Fixed (theme key-help migration) |
| 8 | Claude Sonnet 5.5 | Junior-engineer docs walkthrough | 5/5 goals, 20 friction points |
| 9 | Claude Sonnet 5.5 | Competitive research | 8 prioritized gaps |
| 10 | Codex, read-only | Independent release review, round 1 | REQUEST-CHANGES (5 high, 6 medium, 1 low) |
| 11 | Codex, read-only | Final independent review of e9cae6e | REQUEST-CHANGES (3 high, 5 medium) → fixed |
| 11b | Codex, read-only | Re-review of a8fc910 + 5ac011a | See RELEASE-READINESS.md |
| 12 | Codex, workspace-write (+ `.git` root) | Native Poimen E2E sessions (knowledge ×2 repos, auto lifecycle, manual Requirements) | See E2E-TEST-RESULTS.md |
| — | Claude Opus 5.5 (orchestrator) | Planning, security and E2E fixes, PTY/browser testing, merges, reports | — |
| — | Parallel Claude session (fork) | Review rounds F/N/R fixes and docs PR #15 (42 commits) | Synced; later final candidate verified at 1,103 tests |
| 13 | Claude Code CLI 2.1.332 | Native frontend Reset lifecycle | Reached final human review; implementation verified by 15 unit tests and 2 browser viewports |
| 14 | Codex `gpt-6.2-sol`, fresh context, read-only | Independent review of b972d26 | APPROVE; no critical/high, two non-blocking follow-ups fixed in 99e2aac |
