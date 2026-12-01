# Security audit

Scope: `src/`, `scripts/`, `framework/` (templates, hooks, guardrails, adapters), `package.json`,
`.github/workflows/`. Method: threat model of a local developer CLI that writes agent configuration,
manages Git branches, reads repository-controlled YAML/Markdown and is published to npm; independent
static audit (Codex gpt-6.2-sol, read-only); controlled runtime tests with synthetic inputs and dummy
secrets in disposable repositories; dependency and secret scans; three independent review rounds of
the fixes. No external services were attacked and no real secrets were used.

## Threat model (summary)

| Asset / boundary | Threat | Primary control |
|---|---|---|
| User files outside the repo | Symlink/junction redirection of managed writes | Containment walk from the real root, re-checked before rename and on rollback; O_NOFOLLOW where available (SEC-01/04, rollback fix) |
| User's uncommitted work | Data loss during branch switch | Explicit per-repo choice; discard needs `--confirm-discard`; combined, staged and unstaged patches; external diff drivers disabled (SEC-09, F02, F06) |
| User edits during review | Overwritten after approval | Plan-time fingerprints checked by every apply path (SEC-08, R03); upgrade stale guard (D-092) |
| Repository-controlled config | Path traversal, resource exhaustion, self-approval | ID validation at chokepoints (SEC-02/03); bounded descriptor reads and depth limits (SEC-11, R11); approval trust needs a verifiable human record (SEC-06, R09, F04, N02/N03) |
| Agent instructions | Agent performing human-only actions | `poimen approve` refuses inside agent sessions (CLI-enforced); Codex explicit-only invocation policy for every skill (advisory, see below) |
| npm supply chain | Credential theft in CI, tampered tarball | Manual dispatch; verify job without credentials; publish job with OIDC only, `--ignore-scripts`, sha256-checked verified tarball; SHA-pinned actions (R07) |
| Published package | Leaking dev records or machine paths | `files` allowlist; package smoke fails on forbidden files or absolute machine paths (SEC-13) |

## Enforcement classification (no advisory control is claimed as a boundary)

| Control | Class |
|---|---|
| Filesystem containment, ID validation, bounded reads, stale-plan guards, discard confirmation | CLI-enforced (deterministic code, regression-tested) |
| `poimen approve` refusing agent sessions and non-TTY | CLI-enforced (environment markers; a determined user can still run it themselves, by design) |
| Lifecycle phase order, approvals, "never merge/deploy" guardrails inside agent sessions | Advisory (agent instructions); auditable through manifests and Phase Change Review |
| Codex `allow_implicit_invocation: false` | Advisory / platform-dependent (adapter notes it is not a confirmed enforcement mechanism) |
| Claude generated `permissions` | Platform-enforced, but Poimen only emits an empty deny list; host policy governs Bash |
| Codex sandbox (`workspace-write`, `.git` read-only) | Platform-enforced; documented interaction with task branches (E2E-09) |
| GitHub Actions least privilege, SHA pins, protected `npm-publish` environment | CI-enforced (environment protection must be configured by the owner) |
| Final human review and publication | Human-gated |

## Findings

All findings, root causes, fixes and tests are tracked in REMEDIATION-TRACKER.md (SEC-01…13, R03…R13,
F02…F11, N01…N05, P-08). Summary:

| Severity | Found | Resolved | Open |
|---|---|---|---|
| Critical | 0 | 0 | 0 |
| High | 3 (audit) + 5 (review round 1) | 8 | 0 |
| Medium | 9 (audit) + 9 (review rounds) | 18 | 0 confirmed open; final Windows PR-head CI remains a release-process gate |
| Low / Info | 2 + several | all | 0 |

## Scans

| Scan | Result |
|---|---|
| `npm audit` (CLI, all deps and prod only) | 0 vulnerabilities |
| `npm audit` (docs) | 0 vulnerabilities |
| gitleaks, full history, both repos (Docker) | CLI: 2 matches, both deliberate synthetic test values (`token=abc123456789`, 16-char `ghp_1234567890abcd`) used to test secret blocking; docs: 0 |
| CodeQL (GitHub) | Passed on PR #50 at `b972d26`; final report commit must also be green before merge |
| Package content scan | No forbidden paths, no machine-specific absolute paths (393–397 files) |

## Residual risks (documented, not release-blocking for a beta)

- Windows launcher handling is now constrained to absolute `.cmd`/`.bat` paths without shell metacharacters and uses hardened `cmd.exe` flags. The final PR-head Windows job remains a release-process gate.
- TOCTOU against a concurrent local attacker able to swap directories between check and use cannot be
  fully closed in Node.js (no `openat`-style API); re-checks narrow the window.
- Lifecycle governance inside agents is advisory; Poimen records evidence for human review rather than
  physically preventing an agent from skipping steps.
