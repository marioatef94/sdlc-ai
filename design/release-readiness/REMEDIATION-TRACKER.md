# Remediation tracker (canonical)

Release candidate: `release/readiness-20261129` (PR #50), executable head `b6b8386` (plus report commits).
One row per finding. Other reports refer to these IDs. Priorities: P0 critical/data loss/unusable,
P1 release-blocking, P2 important, P3 polish. "Verified" = an independent reviewer that did not
author the fix inspected it, or a regression test that fails on the old code passes on the new.

## Full regression remediation on 2026-12-02

| ID | Priority | Finding | Fix / outcome |
|---|---|---|---|
| REG-01 | P2 | Routine Auto Mode boundaries asked for human input or displayed that they were waiting | `db331bf`, `4bd66b2` |
| REG-02 | P3 | Esc restored a boolean as the namespace label | `db331bf`, `4bd66b2` |
| REG-03 | P3 | Docs progress example omitted Readiness validation and Tasks | Docs `94acdda` |
| REG-04 | P2 | Phase review flagged expected guardrails, worker envelopes and routing evidence | `60032b9`, `b6b8386` |
| REG-05 | P2 | A skipped Tasks phase still appeared as the next action | `60032b9` |
| REG-06 | P2 | Completed and abandoned runs offered invalid actions, and blocked final review could hide Abandon | `60032b9`, `b6b8386` |
| REG-07 | P2 | Cancelled, returned and retest states advertised the wrong action | `60032b9`, `b6b8386` |
| REG-08 | P2 | Tracked task history hid machine-local testing evidence in both task views | `60032b9` |
| REG-09 | P3 | Test harness assumed prompts, statuses and an active fixture phase | Corrected in the machine-local harness |
| REG-10 | P1 evidence | Native Claude Code E2E interrupted by account usage ceiling | Open release gate |
| REG-11 | P3 environment | Nested Codex CLI and macOS Chromium could not initialize under the enclosing sandbox | Read-only fresh-context Codex review and Docker Chromium completed |
| REG-12 | P3 run integrity | Overlapping backend fallback introduced test-local attribution flags | Original Codex run completed, the audit history retains the flags, and subsequent checks used copies |

Each CLI and docs product correction has a regression that reproduced the prior failure. The final
independent review found no remaining critical or high code issue. See the machine-local
`~/poimen-e2e/reg/FINDINGS.md` for reproductions and logs.

## Security (audit by Codex gpt-6.2-sol medium; fixes by Claude Opus 5.5 unless noted)

| ID | Sev | Finding | Fix commit | Regression test | Status |
|---|---|---|---|---|---|
| SEC-01 | High | Managed writes escaped through a symlinked ancestor above a not-yet-created directory | 094e9dc, e9cae6e | tests/utils/filesystem-containment.test.ts | Fixed, verified (fails on old code) |
| SEC-02 | High | `skill remove` accepted traversal IDs into recursive deletion | 4f48c4c, 2bc28f0 (R04) | tests/skills/skill-commands.test.ts | Fixed, verified |
| SEC-03 | High | Manifest `identity.repo.id` used unchecked as a refresh baseline filename | a2919b0, c0ebe50 (R05) | tests/knowledge/target-resolution.test.ts | Fixed, verified (fails on old code) |
| SEC-04 | Medium | approve/context/discard writes bypassed containment | d265ea1 | filesystem-containment tests | Fixed |
| SEC-05 | Medium | Upgrade journal temp files/backups not exclusive or private | aac2726, c0ebe50 (R05) | tests/upgrade/journal-security.test.ts | Fixed |
| SEC-06 | Medium | Knowledge could assert its own approval and gain selection priority | 922c464, 45e05d7 (R09), 30ed169 (F04), d28599f (N02/N03) | knowledge/context tests | Fixed |
| SEC-07 | Medium | Skill preview printed full support files; terminal controls; credential URLs | 1421d4d, 6e65a4a (R10), d20f83f (F11) | skill-commands tests | Fixed |
| SEC-08 | Medium | Config/setup apply could overwrite edits made during confirmation | 7e38590, b74b950/54669c4 (R03) | tests/config/config.test.ts | Fixed, verified (fails on old code) |
| SEC-09 | Medium | Discard backup lost staged-only changes (data loss) | bfe8f4c, 94eb816, f8edd5d (F06), 9963eb4 (F02) | tests/lifecycle/audit-p1-regressions.test.ts | Fixed, verified (fails on old code) |
| SEC-10 | Medium | Phase change review authorized only a rename's destination | d265ea1 | tests/lifecycle/phase-change-review.test.ts | Fixed |
| SEC-11 | Low | Unbounded reads of repository-controlled YAML | 517007a, d268326/e1e00a4 (R11) | filesystem-containment tests (incl. FIFO) | Fixed |
| SEC-12 | Medium | Windows runtime probe handed discovered `.cmd` shim paths to `cmd.exe` without sufficiently strict path validation | b972d26 | process-detection and config Windows regressions; Windows CI | Closed; final executable-candidate Windows lane passed |
| SEC-13 | Info | npm package shipped development records with machine paths | df5d090 | scripts/package-smoke.mjs (forbidden files + machine-path scan) | Fixed |

### Independent release review of this branch (Codex, round 1: REQUEST-CHANGES)

| ID | Sev | Finding | Fix | Status |
|---|---|---|---|---|
| R07 | High | Release dry run held publish-capable OIDC token | 42ca3fa | Fixed |
| R03 | High | Stale-plan fingerprint taken too late; setup path unguarded | b74b950, 54669c4 | Fixed |
| R05 | High | Upgrade recovery wrote through an unchecked backup directory | c0ebe50 | Fixed |
| R04 | Medium | Skill removal trusted a redirected project store; ran after native cleanup | 2bc28f0 | Fixed |
| R10 | Medium | Unescaped preview filenames; query-string credentials | 6e65a4a | Fixed |
| R11 | Medium | Size check not bound to the actual read | d268326, e1e00a4 | Fixed |
| R12 | Medium | Replacement changed file modes | 2efe2b3, 2511160 (F09) | Fixed |
| R13 | Low | `engines.node` below locked dependency requirement | cc48e1f (now `>=22.13`) | Fixed |
| R06/R08/R09 | Medium | Codex policy for custom skills; phase review path/exec-bit; approval trust | e85e68e, a600dc7, 45e05d7 | Fixed |
| (rollback) | High | Rollback could follow a swapped parent; reported success when incomplete | e9cae6e | Fixed |
| F02–F11, N01–N05, P-08 | Mixed | Second and third review rounds (discard edge cases, Git env, setup top level, skill policy restore, sticky bit, URL provenance, option validation) | see `git log` | Fixed |

### Final independent review of e9cae6e (Codex, REQUEST-CHANGES) — fixed in a8fc910 and 5ac011a

| ID | Sev | Finding | Fix | Status |
|---|---|---|---|---|
| FR-H1 | High | Write-through of in-repo leaf symlinks (introduced by e9cae6e) could send managed content into e.g. `.git/config`; two planned writes to one file collapsed | Leaf links are replaced, never followed; conflicting duplicate writes refused, identical ones written once | Fixed (tests) |
| FR-H2 | High | Indexed knowledge symlink to an unhashed file could carry edited content as approved; validator `invalid` ignored | Symlinked or non-Markdown knowledge documents are blocked; invalid knowledge never counts as approved | Fixed (tests) |
| FR-H3 | High | Second discard could truncate the first recovery backup | Unique backup names, exclusive no-follow writes | Fixed (test) |
| FR-M1 | Medium | No containment re-check on rename retries / temp cleanup | Re-check before every attempt and before cleanup | Fixed (test) |
| FR-M2 | Medium | Journal marked `rolled-back` even when rollback was incomplete | Marked only when every file is verifiably restored; otherwise stays recoverable | Fixed (inspected; no dedicated test) |
| FR-M3 | Medium | Recovery recreated deleted private files with wider modes | Journal records original modes; recovery restores them | Fixed (inspected; no dedicated test) |
| FR-M4 | Medium | `https:host/?token=` bypassed credential checks | Any scheme-prefixed value is parsed as a URL | Fixed (test) |
| FR-M5 | Medium | Member approval drift read from the member checkout | Uses the control repo registry record | Fixed (test) |

### Re-review rounds 2–4 (Codex) — converged on symlink, Git-metadata and permission edge cases

| Round | Result | Fixed in | Resolution |
|---|---|---|---|
| 2 (of a8fc910/5ac011a) | 2 new highs from my own changes (short `writeSync` in backups; link replacement exposing a 0600 referent as 0644) + parent-alias duplicates, case-insensitive `.MD`, URL tab bypass, untrusted journal mode, stale-after-journal | 2c2eae8 | All fixed with tests |
| 3 (of 2c2eae8) | Writes into `.git` via in-repo parent alias; failed upgrade could turn a symlink into a regular file | 8b4da1f | **Policy:** Poimen never writes into Git metadata and refuses to manage symlinked files |
| 4 (of 8b4da1f) | Nested-repo `.git`; symlink *deletes*; same-content recovery could widen modes; refusal happened after journal creation | 82637d0 | Refusal moved to plan validation (before any backup/journal); any `.git` segment refused; symlink deletes refused; recovery only narrows modes |

Round 5 found two highs (foreign same-ID skill policy mutation and recursive submodule switching), two mediums
(late recovery reporting and parent-symlink freshness), and one low test weakness. Commit b972d26 fixed all five.
The fresh independent review approved those fixes and found two non-blocking follow-ups; commit 99e2aac added
non-recursive rollback switching and unambiguous identity serialization. No critical/high finding remains.
The final Windows matrix exposed equivalent native/8.3 path spellings in one assertion and standalone knowledge
routing. Repository routing now uses one native realpath form with Windows-aware comparisons; all 1,103 local tests
and the final Windows CI lane pass.

## Functional / E2E findings (found by real runs in this program)

| ID | Pri | Finding | Fix | Status |
|---|---|---|---|---|
| E2E-01 | P0 | `dev` CI broken: `knowledge/` ignore rule silently dropped new source files | #47 + 20c9532 | Fixed |
| E2E-02 | P1 | `poimen repo add --path … --yes` looped forever at 100 % CPU on an already-registered or missing path | dd97cfc | Fixed (subprocess regression test) |
| E2E-03 | P1 | Knowledge templates shipped `owner: ""`, which the validator rejects; first-run knowledge failed on the Vite/Redux fixture and blocked onboarding (also hit by the junior walkthrough) | e2e4517 | Fixed; re-run passed validation |
| E2E-04 | P1 | Human-only `poimen-approve` / knowledge-approve skills lacked Codex explicit-only invocation policy | 3376a5d, e85e68e, ae009af | Fixed |
| E2E-05 | P2 | Approved knowledge edited by Implementation still read as approved | 922c464, 45e05d7 | Fixed |
| E2E-06 | P2 | Docs: CSP `frame-ancestors` in a meta tag logged a console error on every page load | docs c226008 | Fixed (Playwright) |
| E2E-07 | P2 | Docs: 7–21 px horizontal page drift at mobile and desktop widths | docs c226008 | Fixed (Playwright, sticky nav preserved) |
| E2E-08 | P2 | Docs: scan-mode default contradicted itself; no prerequisites; non-interactive path undocumented; commit-setup and task-location guidance missing | docs 764da4f + PR #15 | Fixed |
| E2E-09 | P2 | Codex `workspace-write` sandbox keeps `.git` read-only, so headless `codex exec` cannot create the task branch | Documented (sandbox note); Poimen stops cleanly with no partial artifacts | Documented limitation |
| E2E-10 | P3 | Usage errors printed `ERROR  Error: unknown command`; retired `<namespace>-init` in banner; doubled period | 3376a5d, 416c36c, 04d9eb6 | Fixed |
| E2E-11 | P3 | Generated AGENTS.md said task artifacts are "tracked" while pointing at a gitignored path | e9cae6e | Fixed |
| E2E-12 | P3 | PR #42 reused decision ID D-090 | renumbered D-092 | Fixed |
| E2E-13 | P3 | Custom phase re-prompt clears previous selection; lifecycle selector key hint differs from other menus | — | Open (P3) |
| E2E-14 | P3 | Long help sentences are not wrapped at narrow terminal widths; `FORCE_COLOR` ignored in pipes | — | Open (P3) |
| E2E-15 | P3 | Profile catalog has a single draft profile; no recommendation for React or Spring repos | — | Open (roadmap) |

## Pull requests

| PR | Outcome |
|---|---|
| #47, #48, #27, #11, #21, #3 (TS 7, fixed), #49 (inquirer 8, fixed), #26 + #28 (CodeQL v4, combined), #13, #42 (rebased, review fixes) | Merged into `dev` |
| #29 Unified Routing | **Held, human decision.** Independent analysis: conflicts with accepted D-079 and D-091 (cross-agent fallback, project-only routing store); recommends porting only the read-only route overview |
| #50 (this branch), docs #15 | Open, awaiting final PR-head CI and human review |
