# End-to-end test results

## Native and product regression on 2026-12-02

| Scenario | Outcome |
|---|---|
| Packed CLI interactive setup | Full apply, Ctrl+C, default and custom namespace Esc, and the custom lifecycle selector exercised through a PTY |
| Codex backend Auto Mode | Original run reached final human review with all eight phase summaries in the transcript. Testing, independent AI review and the final human-review stop were recorded |
| Spring Boot backend | 13 / 13 Maven tests passed. 12 / 12 curl assertions passed with live HTTP, covering partial and mixed-case search, no matches, blank/missing names and CRUD |
| Claude Code frontend Auto Mode | Reached Implementation and hit the account usage ceiling. The native run did not reach Testing, independent review or final human review |
| React quotes fixture | 19 / 19 tests, lint, types and build passed independently. Chromium exercised loading, error, keyboard Retry and empty results |
| Synthetic closure | Separate backend copies recorded Approve and Abandon through `--agent-session`. A frontend copy rejected early Approve and a second copy recorded Abandon. Branches, source state and other task artifacts were preserved |

The backend's native review accounted for earlier task-local attribution flags and a required
knowledge-index status update omitted from the phase's initial authorization list. The original
fixture remains at final review with its pending human decision. Synthetic decisions were confined
to disposable copies. The frontend fixture remains resumable. Machine-local logs are under
`~/poimen-e2e/reg/logs/`.

## Historical E2E evidence

Vocabulary: EXECUTED-PASS, EXECUTED-FAIL, INSPECTED, PROPOSED, UNAVAILABLE. Raw logs, PTY transcripts
and screenshots are machine-local under `~/poimen-e2e/evidence/` and are not part of this repository.

## Environment

- macOS 15.6 / Darwin, Node 26.13.1, npm 11.20; Linux via Docker `node:22.13.0-bookworm` and `node:24-bookworm`.
- Poimen release candidate installed from `npm pack` of this branch into an isolated npm prefix (not `npm link`).
- Coding agents: OpenAI Codex CLI 0.172.0, model `gpt-6.2-sol`, reasoning effort medium (ChatGPT sign-in);
  Claude Code CLI 2.1.332, authenticated and exercised natively. Gemini CLI not installed.
- Interactive menus driven through a real pseudo-terminal (`ptydrive.py`), not mocks.
- Human approvals in agent sessions were **synthetic fixtures**, labelled as such in the answer text.

## Fixture repositories (disposable copies; upstream never modified)

| Fixture | Upstream | Commit | License | Baseline before Poimen |
|---|---|---|---|---|
| backend | spring-guides/gs-accessing-data-rest `complete/` | d318b316b5682f94a2c59476475c64a3fbff5519 | Apache-2.0 (code), CC BY-ND 3.0 (text) | `./mvnw test` 7/7 pass |
| frontend | reduxjs/redux-templates `packages/vite-template-redux` | 37f05cfd6e9ec235c202e816e083aeee578135bb | MIT | type-check ok, vitest 9/9, build ok |
| workspace | control repo + both fixtures, path contains spaces | local | — | — |

Install scripts, hooks and AI instruction files were inspected before execution; the Maven and
Gradle wrappers are the standard upstream ones and the template has no lifecycle scripts.

## Scenarios

| ID | Area | Agent / model | Command and options | Expected | Actual | Status | Finding |
|---|---|---|---|---|---|---|---|
| S-01 | Install | — | `npm pack` → `npm install -g --prefix` | `poimen --version` works | 0.1.0-beta.1 | EXECUTED-PASS | — |
| S-02 | Setup non-TTY | — | `poimen setup --dry-run </dev/null` | Refuse with next step, exit 1 | Refused, suggests `config --agent … --yes`, exit 1 | EXECUTED-PASS | docs E2E-08 |
| S-03 | Setup interactive dry run | — | PTY: namespace, standalone, repo ID, both agents, no integrations | Full plan, no writes | ~231 planned files, "no files were changed" | EXECUTED-PASS | — |
| S-04 | Setup apply (backend) | — | PTY, approve | Files written and schema-validated | 231 files, post-apply validation passed, next action shown | EXECUTED-PASS | — |
| S-05 | Setup apply (frontend) | — | PTY, approve | Same | 231 files | EXECUTED-PASS | — |
| S-06 | Integration search and pagination | — | PTY: Search integrations, page 1/3 | Paginated catalog | Works; search applies only after Enter | EXECUTED-PASS | P3 note |
| S-07 | Narrow terminal (60 cols) | — | PTY `COLUMNS=60` | Readable | Readable; long sentences soft-wrap | EXECUTED-PASS | E2E-14 |
| S-08 | Knowledge, standalone backend | Codex gpt-6.2-sol | `$poimen-knowledge --here` + two gates | Evidence-based draft, valid | 7 documents, business honestly "unknown", `knowledge validate` VALID | EXECUTED-PASS | — |
| S-09 | Knowledge, frontend (before fix) | Codex | same | Valid draft | 8 docs with empty `owner`; validation, approval and Requirements correctly blocked | EXECUTED-FAIL → fixed | E2E-03 |
| S-10 | Knowledge, frontend (after fix, via upgrade) | Codex | `poimen upgrade --yes`, then knowledge | Valid draft and approval | Approved; Requirements proceeds | EXECUTED-PASS | — |
| S-11 | Knowledge approval | Codex | synthetic "1" | Recorded human approval | `initialized-approved`, revision recorded | EXECUTED-PASS | — |
| S-12 | Requirements before knowledge | Codex | `$poimen-requirements --mode manual …` | Block, write nothing | Blocked, nothing created | EXECUTED-PASS | — |
| S-13 | Requirements with read-only `.git` | Codex `workspace-write` | auto mode | Stop cleanly | Paused at branch provisioning, nothing half-created | EXECUTED-PASS (limitation) | E2E-09 |
| S-14 | **Auto mode, full lifecycle, backend** | Codex, `.git` writable root only | `$poimen-requirements --mode auto "Person name validation…"` | Requirements → … → AI review, stop at human review | All 9 phases; native Codex reviewer subagents; stopped at final human review | EXECUTED-PASS | — |
| S-15 | Backend change works in the app | — | `./mvnw test`; `spring-boot:run` + curl | Valid 201, invalid 400 with fields, PUT invalid keeps data, PATCH partial, 404 | 30/30 tests (independent run); all HTTP checks as expected | EXECUTED-PASS | — |
| S-16 | **Manual mode, frontend** | Codex | `$poimen-requirements --mode manual "Reset button…"` | Stop at Requirements approval, recommend Analysis | Branch created, requirements drafted, stopped; Phase Change Review lists 1 unexpected local file | EXECUTED-PASS (to gate) | — |
| S-17 | Custom workflow, invalid sets | — | PTY: Requirements+Implementation; then without reviews | Reject with reason | "Implementation requires Plan…"; "code change requires AI review and human review" | EXECUTED-PASS | E2E-13 |
| S-18 | Custom workflow, valid set | — | PTY: req, plan, impl, testing, ai_review, human_review | Preview with required approvals, Confirm/Edit/Cancel | As expected | EXECUTED-PASS | — |
| S-19 | Custom workflow non-TTY | — | `lifecycle select --phase custom </dev/null` | Refuse, no task | Refused | EXECUTED-PASS | — |
| S-20 | Full workflow selection | — | `lifecycle select --phase full --mode auto` | 9 phases JSON | As expected | EXECUTED-PASS | — |
| S-21 | Human-only closure | (inside Claude Code) | `poimen approve --task … --approve …` | Refuse inside an agent session | Refused (`CLAUDECODE` marker) | EXECUTED-PASS | — |
| S-22–S-30 | Dirty branch | — | `poimen task branch` with clean, dirty (wait, exit 2), carry, stage-and-carry, discard without/with confirm, isolated worktree, manual-clean, collision, detached HEAD, `-evil`, `bad..name` | Spec behavior | All as specified; discard keeps untracked files and saves combined + staged + unstaged patches | EXECUTED-PASS (×13) | SEC-09 |
| S-31 | Discard with external diff driver | — | `diff.external=true` | Real patch saved | Real patch saved | EXECUTED-PASS (regression test) | F06 |
| S-32 | Workspace setup in path with spaces | — | `config --mode workspace --workspace-role root …` | Configured | Configured | EXECUTED-PASS | — |
| S-33 | Repo register ×2, list, status | — | `repo add --path … --yes` | Registered; member repos untouched | Both registered, members byte-clean | EXECUTED-PASS | — |
| S-34 | Duplicate / missing registration | — | `repo add` same path; missing path | Fail fast | **Hung at 100 % CPU** → fixed → fails fast | EXECUTED-FAIL → fixed | E2E-02 |
| S-35 | Repo disable/enable/update/remove/re-add | — | each with `--yes` / `--dry-run` | Correct state | All correct, idempotent update | EXECUTED-PASS (×8) | — |
| S-36 | Upgrade | — | `upgrade --workspace . --dry-run`, `--yes`, rerun | Preview, backups, idempotent | 11 files, backups, rerun 0 changes | EXECUTED-PASS | — |
| S-37 | Knowledge status drift | — | `knowledge status` after Implementation edited approved knowledge | Flag re-review | Flagged; original approved state not flagged | EXECUTED-PASS | E2E-05 |
| S-38 | Usage errors | — | unknown command / option / missing required option | One clean error with help command | As expected | EXECUTED-PASS | E2E-10 |
| S-39 | Package install smoke | — | `npm run test:package` | Clean install from tarball | Pass (macOS, Linux 22.13, Linux 24) | EXECUTED-PASS | — |
| S-40 | Docs site | Playwright Chromium | 375/768/1440 px, keyboard, console | No errors, no overflow, visible focus, sticky nav | Pass after fixes | EXECUTED-PASS | E2E-06/07 |
| S-41 | Docs vs CLI sync | — | `POIMEN_CLI_ROOT=… node --test tests/cli-sync.test.mjs` | 8/8 | 8/8 | EXECUTED-PASS | — |
| S-42 | Junior engineer docs walkthrough | Claude Sonnet 5.5 + Codex | docs text only | Install → configure → knowledge → first task | All 5 goals reached; 20 friction points (docs fixed) | EXECUTED-PASS (with friction) | E2E-03, E2E-08 |
| S-43 | Claude Code native lifecycle | Claude Code CLI 2.1.332 | frontend Reset task in auto mode | Reach final human review without bypassing the gate | Requirements through AI review executed; implementation committed locally; stopped for human review. Process deviations are retained in the raw session evidence | **EXECUTED-PASS** | — |
| S-44 | Gemini CLI adapter runtime | — | — | — | Gemini CLI not installed | **UNAVAILABLE** | — |
| S-45 | Windows | — | GitHub Actions `windows-latest`, Node 22 | Full build, test, package smoke | Final source candidate `a7d8b22` passed the full suite and packed-package smoke in run `46632559882` | **EXECUTED-PASS** | SEC-12 |
| S-46 | Cross-repository coordinated API + UI change | Codex | workspace `$poimen-requirements` across both repos | — | Not executed (time and agent budget) | **PROPOSED** | roadmap |
| S-47 | Frontend Playwright E2E of the Reset feature | Chromium / Playwright | increment, reset, accessible name, disabled-at-zero at 320 px and desktop | Reset works and remains usable at narrow width | 2/2 browser checks passed; screenshots recorded | **EXECUTED-PASS** | — |

## Totals

EXECUTED-PASS: 55 scenario checks (the 13 dirty-branch, 8 repo-lifecycle, and 2 S-47 viewport checks counted individually).
EXECUTED-FAIL then fixed and re-run to pass: 3 (S-09 → S-10, S-34, and the docs console error and overflow inside S-40).
UNAVAILABLE: 1 (Gemini). IN PROGRESS: 0. PROPOSED: 1 (S-46).

## D-093 engineer-experience scenarios (2026-12-02)

| ID | Agent / model | Scenario | Result | Status |
|---|---|---|---|---|
| S-50 | — | `poimen task summary` on the real Claude task (markdown, text in a PTY, json) | Sections, severity markers, files grouped by repo and classified; 78 ANSI colour codes in a TTY, none when piped | EXECUTED-PASS |
| S-51 | Claude Code 2.1.332, Sonnet 5.5 | New request while a task is unfinished (manual) | Four choices offered, nothing preselected, nothing changed before the answer | EXECUTED-PASS |
| S-52 | Claude Code | Chose Abandon (synthetic answer) | Agent recorded `abandoned` by the git user with `channel: agent-session`, created the new branch and requirements in the same session, ended with the phase summary | EXECUTED-PASS |
| S-53 | Codex 0.172.0, gpt-6.2-sol medium | New request while a task is unfinished, chose Merge (synthetic, in words) | Request appended as a dated amendment, no new task, task reopened at Requirements, summary shown verbatim | EXECUTED-PASS |
| S-54 | Codex | Same flow on a branch that still had the previous framework files | Codex showed the old menu and acted on the number "3" (Abandon) although the words said merge | EXECUTED-FAIL → contract fixed (ambiguous answers must be re-asked; option echoed before closure). Cause: fixture setup (framework upgrade not on the base branch) |
| S-55 | — | `poimen approve` inside an agent session without `--agent-session`; with an AI identity; with `--agent-session` | Clear refusal naming the agent path; AI identity rejected; agent-session closure recorded and schema-valid | EXECUTED-PASS |
