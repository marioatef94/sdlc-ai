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

The final executable source candidate, `a7d8b22`, passed the complete PR #50 matrix in run
`46632559882` on 2026-12-01:

- Ubuntu Node 22, Ubuntu Node 22.13, Ubuntu Node 24, macOS Node 22, and Windows Node 22 passed.
- CodeQL run `46632559942` and dependency-review run `46632559920` passed.
- Windows completed the full 1,061-assertion CI suite plus packed-package smoke after the long/8.3
  path-identity correction. Its per-file timeout is 180 seconds; other shared CI runners remain at
  120 seconds and local runs remain at 60 seconds.

## Quality-gate integrity

- No test was disabled or skipped to obtain a pass.
- The CI timeout change is scoped to `CI`; local test files still have a 60-second limit.
- Security regressions cover foreign skill ownership, dirty submodules, rollback without submodule recursion, late symlink recovery, parent-symlink retargeting, Windows case-insensitive containment, native path reporting, and safe `.cmd`/`.bat` invocation.
- Windows path routing uses one canonical realpath representation and case-insensitive containment, avoiding false escapes when Git/Node expose equivalent 8.3 or differently cased paths.
- Packaging checks reject forbidden development artifacts and machine-specific paths.

## Release gate

Executable release gates are green. Merge, publication, and final lifecycle approval remain human-only actions.
