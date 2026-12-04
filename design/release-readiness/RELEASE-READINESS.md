# Release readiness

**Verdict: GO WITH CONDITIONS as of 2026-12-03** for the public npm beta. On `3e0d50a` a native Claude Code run reached final human review and the new `PostToolUse` hook showed 9 of 9 phase summaries (verified in headless output; the interactive display was not visually checked). An earlier run on `20a8cf7`, without the hook, showed only 2 of 8. 1,143 tests on macOS, package smoke, 156 command checks and CI passed. Codex was last run on `e8abe29`. Conditions are the owner actions below.

A hands-on run in the Claude desktop app (2026-12-03) recorded a hook summary for every phase end and was approved by the owner. It showed Auto Mode phases headed "waiting for your approval" while continuing; that is fixed afterwards, with 1,146 tests passing on macOS. Whether the hook messages were visible on screen awaits the owner's confirmation.

Candidate `d35b566` passed 1,137 tests on each of macOS, Linux Node 22.13.0 and Linux Node 24, package smoke, and 156 installed command checks. Docs candidate `56cff41` passed 24 tests with CLI sync enabled. CLI PR #50 passed all seven checks and docs PR #15 passed its check. The replayed tarball SHA-256 is `b21048844d095b2fd07c3df0efe38be50bfc57ca119f2af88862c00e855112d0`.

REPLAY-03 resumed the interrupted native Claude Code run (REPLAY-02) and passed: it reached final human review, all 11 phase summaries appeared unchanged in the agent's own text, no phase review found unexpected changes, the fixture passed `npm test` (17), oxlint, tsc and build, and a synthetic approval on a copy recorded `channel: agent-session`. The two human gates it stopped at were real decisions; one was answered with a labelled synthetic reply.

Known limits: replies at paused gates print the file-change table before the summary; the agent-written resume record did not note that the reply was synthetic; the browser check and the Abandon flow were not repeated on this RC (both passed on an earlier one). The AI review of the fixture change ended in WARN with open findings about that test product.

### Re-review fixes on `46cee61` (2026-12-04)

An independent re-review of PR #51 confirmed each earlier fix and found four issues, now fixed: the full summary is pasted at every stop even with the hook on (the hook may not have run); workflow instructions match; the review verdict comes from the latest round and tolerates Markdown emphasis; `review.md` severity counts are labelled separately. On `46cee61`: 1,161 / 1,161 tests on macOS (with and without a Claude Code session environment), Linux Node 22.13.0 and 24; package smoke; 156 / 156 command checks. Windows, GitHub CI and a live Claude Code session remain unverified.

### Multi-perspective review fixes on `655a770` (2026-12-04)

A review of every change since `e8abe29` (bugs, security, audit, UX, performance) found 3 medium and 6 low issues and one low pre-existing gap; all are addressed. `poimen approve` now refuses when `review.md` says BLOCKED or UNAVAILABLE; `context resolve` keeps recording audit fields; Claude Code no longer shows each summary twice when the hook is on; the hook costs about 0.09 s per Bash call instead of 0.15 s.

On `655a770`: 1,159 / 1,159 tests on macOS (with and without a Claude Code session environment), Linux Node 22.13.0 and Linux Node 24; package smoke; 156 / 156 installed command checks. Windows, GitHub CI, an interactive Claude session and new agent lifecycle runs remain unverified. Six configuration tests fail when Git's global default branch is `main`; that test dependency predates these changes.

### Independent review fixes on `9a2ce64` (2026-12-04)

A fresh Claude Opus reviewer examined the merge of PR #50 and reported one high, one medium and three low defects: a review verdict written in the template's position was missed; Auto Mode rejected names in non-Latin scripts; `context resolve` mixed line endings on CRLF manifests; `review.md` was read without limits; a removed summary hook returned with no opt-out. All five are addressed (the hook is still restored, and can now be switched off).

On `9a2ce64`: 1,154 / 1,154 tests on macOS, Linux Node 22.13.0 and Linux Node 24; package smoke; 156 / 156 installed command checks. These fixes have not been re-reviewed. Windows, GitHub CI and new agent lifecycle runs remain unverified. The reviewer did not examine branch provisioning or most materialization code in depth.

### Try-out fixes on `9872f82` (2026-12-04)

Fixed after the hands-on run: review warnings missing from the summary, a misleading approval headline in Auto Mode, context selection erased and manifest reformatted by `context resolve`, a completed auto run unable to record a conditional AI review, the requirement ID format, the dirty-tree wording during delivery, and no printed guardrail hash.

On `9872f82`: 1,150 / 1,150 tests on macOS, Linux Node 22.13.0 and Linux Node 24 (Docker); package smoke; 156 / 156 installed command checks; docs CLI sync 8 / 8.

**Not verified:** Windows, and any GitHub CI run since `3e0d50a` (jobs do not start because of an account billing or spending limit). Claude and Codex lifecycle runs were not repeated. Merging to `dev` before a green CI run was the owner's decision. Run CI, including Windows, before publishing.

Unchanged by design: lifecycle commands remain human-invoked, and review subagents remain read-only.

### Rechecks on `e8abe29` (2026-12-03)

Two defects were fixed after REPLAY-03: an agent-written resume can now record that it came from chat and quote the reply, and Auto Mode no longer stops after a persisted Tasks skip. On `e8abe29`: 1,139 tests on macOS, package smoke and 156 command checks passed. A Codex backend lifecycle reached final human review with 8 of 8 phase summaries unchanged; the built app passed its Maven tests and HTTP checks. The frontend browser check passed, and the Claude abandon flow passed on `8a2cc32`. The full Claude lifecycle was not repeated after these fixes. During one Codex pause the manifest was not marked paused.

## Historical acceptance criteria from 2026-12-01

| Criterion | Status | Evidence |
|---|---|---|
| No unresolved P0/P1 implementation defect | Met | REMEDIATION-TRACKER.md |
| No unresolved critical/high security issue | Met; fresh independent review returned APPROVE | SECURITY-AUDIT.md, EVIDENCE-REGISTER.md |
| Every command has a recorded outcome | Met: 59 / 59 command nodes | COMMAND-COVERAGE-MATRIX.md |
| CLI automated suite | Met locally: 1,103 / 1,103 | TEST-AND-CI-RESULTS.md |
| Package install/smoke | Met | TEST-AND-CI-RESULTS.md |
| Codex native lifecycle | Met; full backend lifecycle reached human review | E2E-TEST-RESULTS.md |
| Claude Code native lifecycle | Met; frontend Reset lifecycle reached human review | E2E-TEST-RESULTS.md |
| Frontend implementation and browser validation | Met: 15 unit tests; lint/type/build; 2 browser viewports | E2E-TEST-RESULTS.md |
| Windows defects from prior CI | Met; final Windows lane passed | SECURITY-AUDIT.md |
| Final executable-candidate CI | Met on `a7d8b22`: all required checks passed | TEST-AND-CI-RESULTS.md |
| Final human approval | Pending by design | Human release checklist below |

## Closed blockers

- Repeated identical skill installation can no longer mutate a foreign same-ID Codex policy.
- Discard, forward switch, and rollback do not recurse into dirty submodules.
- Upgrade recovery no longer counts a skipped symlink deletion as removed or closes an incomplete journal.
- Upgrade freshness fingerprints parent symlink identity and uses unambiguous serialization.
- Windows containment, native root-path reporting, newline-sensitive tests, and `.cmd`/`.bat` runtime probing are hardened.
- The final-review test no longer swallows configuration failure.
- CI shared runners use a realistic per-file timeout without weakening local feedback.

## Remaining conditions

1. A human must review and approve the lifecycle outcome and decide whether to merge PR #50 and docs PR #15.
2. Repository visibility/rename, docs deployment, npm account/2FA, and publication remain owner actions.

S-46, one coordinated cross-repository API+UI feature run, remains proposed confidence work. It is documented rather than misrepresented as executed and is not an identified implementation or security blocker.

## Human release checklist

- [x] Confirm the executable PR #50 candidate is green on every required platform (`a7d8b22`)
- [ ] Review the Claude frontend Reset change and provide the required lifecycle approval/disposition
- [ ] Decide PR #29 (hold, close, or port only the read-only overview)
- [ ] Merge PR #50 into `dev` and docs PR #15 into `main` if approved
- [ ] Complete repository visibility/rename and docs deployment decisions
- [ ] Configure npm 2FA/trusted publishing or use the documented maintainer-machine flow
- [ ] Inspect the release dry run, publish to the `beta` dist-tag, and verify `npx poimen@beta --version`
