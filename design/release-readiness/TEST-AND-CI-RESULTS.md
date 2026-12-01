# Test and CI results

## Final local candidate (current branch head, 2026-12-01)

| Check | Environment | Result |
|---|---|---|
| TypeScript build | macOS, Node 26.13.1 | Pass |
| Full automated suite | macOS, Node 26.13.1 | **1,103 / 1,103 pass**, 0 skipped/cancelled |
| Focused final-review regressions | macOS | **40 / 40 pass** |
| Independent-review focused suite | macOS | **146 / 146 pass** |
| Packed-package smoke | isolated npm prefix | Pass; tarball install, assets, member validation, isolated dry-run |
| Frontend Reset unit/build checks | frontend Claude fixture | **15 / 15**, lint, type-check, build pass |
| Frontend Reset browser checks | Chromium, 320 px + desktop | **2 / 2 pass** |
| Docs tests | macOS | 22 pass, 1 opt-in skipped; CLI sync **8 / 8** |
| Docs Playwright | Chromium | **9 / 9 pass** |
| Dependency audit | CLI and docs | 0 known vulnerabilities |

## GitHub Actions

GitHub Actions became available during the final review. On commit `b972d26`:

- macOS Node 22, Ubuntu Node 22.13, and Ubuntu Node 24 passed.
- CodeQL and dependency review passed.
- Ubuntu’s floating Node 22 lane reported 1,079 passed assertions, zero failed assertions, and one cancelled file: `cli.test.js` exceeded the 60-second per-file limit by about 5 ms. Commit `99e2aac` applies the existing 120-second shared-runner margin to all CI platforms while retaining the 60-second local limit.
- Windows proceeded through build and the full test step after the Windows-specific containment, path, newline, and `.cmd` launcher fixes.

The final source-and-report head must have all required PR #50 checks green before merge. A passing earlier commit is supporting evidence, not a substitute for final-head CI.

## Quality-gate integrity

- No test was disabled or skipped to obtain a pass.
- The CI timeout change is scoped to `CI`; local test files still have a 60-second limit.
- Security regressions cover foreign skill ownership, dirty submodules, rollback without submodule recursion, late symlink recovery, parent-symlink retargeting, Windows case-insensitive containment, native path reporting, and safe `.cmd`/`.bat` invocation.
- Windows path routing uses one canonical realpath representation and case-insensitive containment, avoiding false escapes when Git/Node expose equivalent 8.3 or differently cased paths.
- Packaging checks reject forbidden development artifacts and machine-specific paths.

## Release gate

Do not merge or publish until the final PR #50 head is green on Ubuntu, macOS, Windows, CodeQL, and dependency review. Publication and the final lifecycle approval remain human-only actions.
