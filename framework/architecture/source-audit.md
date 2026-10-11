# Poimen Source Audit

Append-only record of **implementation evidence**. Contains no architecture proposals and
duplicates no architecture specification. Each audit is a dated, immutable section; later
audits are appended below, never overwriting earlier ones.

## Historical audits

**No source audit existed before this audit. No historical audit was fabricated.**

---

## Audit 2026-07-18 — current repo

Repo: `sdlc-ai` (branch `dev`, single commit `e535da8 init`), package
`poimen-cli-local@0.1.0` (`private: true`). Evidence commands run this session:
`npm install` (exit 0, generated `package-lock.json`, 72,502 bytes), `npm run build`
(exit 0), `npm test` (Vitest), plus an isolated re-run of `tests/config/config.test.ts`.

Classification vocabulary: Implemented and tested · Implemented without sufficient automated
evidence · Materialized · Documented only · Approved architecture, not implemented ·
Missing · Deprecated.

### Test run evidence (this session)

- Full suite `npm test`: **98 passed / 1 failed of 99 tests** across 8 files.
- The single failure was `tests/config/config.test.ts :: "can enable all supported adapters
  without duplicating shared skills or crossing native boundaries"` with
  `EPERM: operation not permitted, rename …project.yaml.poimen-tmp-… -> project.yaml`
  (`src/utils/filesystem.ts:87`, atomic rename). This is a **Windows atomic-rename race**
  (environmental), not a logic defect.
- Isolated re-run `vitest run tests/config/config.test.ts`: **20/20 passed**, confirming the
  failure is environmental/flaky, not deterministic.
- Subsequent full run `npm test` (after the documentation edits in this change): **99/99
  passed** (8/8 files) — the rename flake did not recur.
- The removed CLI-init suite passed in the historical run; it is not evidence for the
  current agent-native contract.
- Honest net: build passes; every test passes when the Windows rename flake does not occur;
  no test is claimed to prove more than it asserts.

### Capabilities

| Capability | Classification | Evidence |
|---|---|---|
| `poimen config` | Implemented and tested | `src/commands/config-command.ts`, `src/cli.ts:41-53`; `tests/config/config.test.ts` (20/20 isolated) |
| Agent-native initialization | Superseded pilot evidence | The earlier CLI implementation and tests were removed by the approved onboarding migration. |
| Namespace customization & locking | Implemented and tested | `src/framework/namespace.ts`, `namespace-discovery.ts`; `tests/namespace/namespace.test.ts` (22 tests) |
| Adapter: claude-code | Materialized (spec draft, materializer partial) | `framework/adapters/catalog.yaml:8-16`; `tests/config/config.test.ts` |
| Adapter: codex | Materialized (spec draft, materializer partial) | `framework/adapters/catalog.yaml:17-24` |
| Adapter: gemini-cli | Materialized (spec draft, materializer partial) | `framework/adapters/catalog.yaml:26-33` |
| Adapter: antigravity-cli | Materialized (spec draft, materializer partial) | `framework/adapters/catalog.yaml:35-42` |
| Adapter: github-copilot | Materialized (spec draft, materializer partial) | `framework/adapters/catalog.yaml:44-51` |
| `.poimen` / `.poimen-project` / `.poimen-local` tiers | Implemented and tested | `src/framework/namespace.ts:116-118`; `tests/namespace/namespace.test.ts` |
| Materialization pipeline (plan→validate→apply, atomic rollback) | Implemented and tested | `src/materialization/*`; `tests/materialization/merge.test.ts` |
| Runtime snapshot (governance/guardrails/roles copied; engine stays in CLI) | Implemented and tested | `src/materialization/runtime-snapshot.ts`; `framework/materialization/runtime-inventory.yaml`; `tests/namespace/namespace.test.ts` |
| JSON schemas (6) | Implemented (materialized as contracts) | `framework/schemas/*.json` (context-envelope, guardrail-category, local-config, project, task-manifest, task-runtime) |
| Syntax validation (layer 1) | Implemented without sufficient dedicated automated evidence | `src/validation/syntax-validator.ts` (exercised indirectly; no dedicated test file) |
| JSON Schema validation (layer 2) | Implemented and tested | `src/validation/schema-validator.ts` (Ajv 2020); `tests/validation/validation.test.ts` |
| Semantic / reference validation (layer 3) | Partially implemented and tested | `src/validation/semantic-validator.ts`, `reference-validator.ts`; current validation tests |
| Profiles (aws-typescript-cdk) | Historical pilot evidence only | Current agent-native evidence is unavailable. |
| Roles | Materialized (documented) | `framework/roles/*.md`; snapshot-copied per `tests/namespace/namespace.test.ts:278-279` |
| Guardrails (catalog load / hash / resolve) | Implemented and tested | `src/guardrails/catalog.ts`; `tests/guardrails/catalog.test.ts` |
| Guardrail selection/injection pipeline (Effective Guardrail Set) | Documented only | `framework/guardrails/selection.md`, `injection.md`; deferred to future runtime engine (`catalog.ts:14-16`) |
| Workflows | Documented only (contracts + generated instructions) | `framework/workflows/*.md`; no central orchestration runtime |
| Generated skills / commands | Materialized (guidance-only, manual invocation) | adapter renderers `src/rendering/*`; `tests/config/config.test.ts` |
| Current two-state knowledge model (draft/approved + stale/contradicted) | Superseded pilot evidence | Current agent-native evidence is unavailable. |
| Knowledge Engine target architecture (behavioral) | Approved architecture, not implemented | `architecture/specifications/knowledge-engine.md` (D-007..D-010) |
| Knowledge Engine structural layer / federated workspaces | Proposed, pending approval, not implemented | `architecture/proposals/knowledge-engine.md` |
| Conformance documents | Documented specifications; a subset marked implemented with test evidence | `framework/conformance/*.md` (e.g. init.md CONF-INIT-001/002/003/005/006/007/008/009/010 implemented) |
| Integration capability definitions (5) | Documented only (draft; no provider verification) | `framework/integrations/catalog.yaml` (all `status: draft`) |
| Adapter maturity | Draft spec, partial materializer, runtime validation N/A at framework-source stage | `framework/adapters/catalog.yaml` |
| CI status | Configured this session; executed locally (build + tests); no remote CI run proven yet | `.github/workflows/ci.yml` (added); no remote run evidence |
| Dependency lockfile | Generated this session | `package-lock.json` (72,502 bytes) via `npm install` (exit 0) |
| Lifecycle orchestration runtime | Missing (by design for this stage) | contracts + generated instructions only; no central enforcement |
| Federated workspace support | Approved architecture, not implemented (structural proposal pending) | `architecture/proposals/knowledge-engine.md` |

### Notes

- Integrations are treated as untrusted; no credentials are stored anywhere (PG-007);
  no authentication, connectivity, permission, or provider verification is claimed.
- Adapters are **not** at feature parity; native differences per agent are preserved.
- The generated project runtime does **not** ship or execute a validator; the Poimen CLI
  performs syntax + JSON Schema + semantic/reference validation during `config`/`init`.
- Minor observation (not changed this session): `dist/` is not listed in `.gitignore`.

---

## Audit 2026-07-19 — pilot hardening implementation

Repo: `sdlc-ai`, branch `dev`, HEAD
`470e558592be4dad2959c470c9bd0414fa4498de` (`init`). Package:
`poimen-cli-local@0.1.0`, `private: true`. Execution OS: Windows. Final validation used
Node.js `v24.14.0` and npm `10.5.2`, satisfying the declared Node.js `>=22` engine.

Evidence vocabulary: `EXECUTED-PASS`, `EXECUTED-FAIL`, `INSPECTED`, `PROPOSED`,
`UNAVAILABLE`.

### Files changed

- Dependency/package/CI: `package-lock.json`, `package.json`,
  `.github/workflows/ci.yml`, `scripts/package-smoke.mjs`.
- Filesystem safety and evidence: `src/utils/filesystem.ts`,
  `tests/materialization/merge.test.ts`.
- Packed Windows line-ending compatibility:
  `src/rendering/claude-workflow-renderer.ts`,
  `src/rendering/portable-skill-renderer.ts`.
- Validation evidence: `tests/validation/syntax.test.ts`.
- Public pilot documentation: `README.md`, `CONTRIBUTING.md`, `SECURITY.md`,
  `docs/pilot-validation.md`.
- Evidence history: `framework/architecture/source-audit.md` (this appended section).

### Executed and inspected evidence

| Check | Status | Evidence |
|---|---|---|
| Lockfile | INSPECTED | Existing untracked `package-lock.json` was preserved; final `npm ci` accepted it and installed 94 packages. |
| `npm ci` | EXECUTED-PASS | Windows, Node 24.14.0/npm 10.5.2; exit 0, 95 packages audited. |
| TypeScript build | EXECUTED-PASS | `npm run build`; exit 0. |
| Full Vitest suite | EXECUTED-PASS | `npm test`; 9 files, 108 tests passed. |
| Packed-package smoke | EXECUTED-PASS | `npm run test:package`; tarball contents checked, offline isolated install succeeded, installed CLI version/help succeeded, unrelated-repo Claude dry-run succeeded with zero writes, temporary roots and tarball cleaned. |
| Initial packed-package smoke | EXECUTED-FAIL | The first installed Windows dry-run exposed LF-only lifecycle fence parsing; the two renderers were made CRLF-tolerant and the final smoke passed. |
| Windows filesystem retry tests | EXECUTED-PASS | 13 focused materialization tests passed in the full suite and in five additional consecutive targeted runs. Tests cover retry success, bounded exhaustion, immediate non-retryable failure, unique names, multi-file rollback, original content, and temp cleanup. |
| Dedicated syntax-validation tests | EXECUTED-PASS | 4 direct tests passed: malformed YAML/JSON path reporting, valid syntax reaching schema validation, and validation-before-apply with an identical directory snapshot. |
| CI workflow | INSPECTED | Matrix contains `ubuntu-latest` and `windows-latest`; each runs `npm ci`, build, tests, and package smoke only. |
| Remote GitHub Actions | UNAVAILABLE | No remote workflow run was started or inspected in this implementation phase. |
| Claude Code runtime validation | UNAVAILABLE | No Claude Code product lifecycle pilot was executed. |
| Codex runtime validation | UNAVAILABLE | No Codex target-repo lifecycle pilot was executed; authoring this change in Codex is not such a pilot. |

### Remaining gaps

- No license has been selected; this blocks a responsible public release decision.
- The package remains private and locally named; no public package name, publication, release,
  deployment, or remote CI result exists.
- Adapter specifications remain draft, materializers partial, and actual Claude Code/Codex and
  other coding-agent runtime pilots remain unexecuted.
- Integration configuration, authentication, connectivity, agent removal/disable, namespace
  migration, and model-mapping operations remain unimplemented.
- Knowledge Engine D-007 through D-010 and the pending structural proposal remain unimplemented.
- Lifecycle workflows remain generated contracts/guidance; no central lifecycle orchestration
  or automatic phase transition exists.
- `docs/pilot-validation.md` is a `PROPOSED` manual procedure, not executed runtime evidence.

---

## Audit 2026-07-19 — structural scope foundation

Status: IMPLEMENTED and locally tested. Added standalone/workspace/repo
identity, workspace registry references, machine-local connection references, scope-aware
non-recursive initialization, and locking. The behavioral Knowledge Engine lifecycle,
provenance, relationships, refresh, and automatic ingestion remain unimplemented.

Evidence: `npm ci` and `npm run build` exited 0; `npm test` exited 0 with 10 test
files and 116 tests passing. This is local evidence only; no remote CI or coding-agent
product runtime validation was performed.

---

## Audit 2026-07-19 — operating-mode correction

The previous three-scope structural model was superseded by standalone/workspace operating
mode with root/member workspace roles. Local execution: `npm run build` passed and
`npm test` passed (10 files, 114 tests). No remote CI or product runtime validation was run.

---

## Audit 2026-07-20 — workspace control-repo implementation

Source commit: `846c6f6ac85b0969d5e3ab412b01312c354c1f1c`, branch `dev`, Windows,
Node.js `v22.16.0`. Scope: extend workspace roots into control repos that own all
Poimen artifacts while explicitly registered Git repos remain read-only discovery
sources. Existing standalone behavior and workspace command aliases were preserved;
workspace-member installations were not migrated.

Files inspected included CLI registration, config/init/workspace commands, namespace and
repo discovery, schemas and validators, project/local/task templates, planner,
staged executor and rollback boundary, confirmation/preview, adapters, Git-ignore handling,
package smoke, onboarding documentation, decision log, and prior source-audit entries.

Changed areas: workspace CLI and command implementation; canonical repo binding and
Git-status probe; project/task schemas; task repo-reference validation; root/task
templates; README/onboarding/pilot documentation; focused workspace, CLI-alias, and task
scope tests; D-013; this append-only audit entry.

### Executed evidence

| Check | Status | Evidence |
|---|---|---|
| Pre-implementation `npm ci` | EXECUTED-PASS | Exit 0; 94 packages installed, 95 audited, 0 vulnerabilities. |
| Pre-implementation build | EXECUTED-PASS | `npm run build`, exit 0. |
| Pre-implementation tests | EXECUTED-PASS | `npm test`, 11 files and 125 tests passed; 0 failed/skipped. |
| Pre-implementation package smoke | EXECUTED-PASS | Offline installed-package smoke passed; dry-run made zero writes. |
| Focused workspace tests | EXECUTED-PASS | 10 tests passed using disposable real Git repos. |
| Post-implementation build | EXECUTED-PASS | `npm run build`, exit 0. |
| Post-implementation tests | EXECUTED-PASS | `npm test`, 11 files and 131 tests passed; 0 failed/skipped. |
| Post-implementation package smoke | EXECUTED-PASS | Offline installed-package smoke passed; dry-run made zero writes. |
| Diff whitespace check | EXECUTED-PASS | `git diff --check`, exit 0. |
| Disposable multi-repo pilot | EXECUTED-PASS | Configured namespace `acme`; registered two Git sources; list/inspect/init/repeat/unavailable/remove exercised. Source README SHA-256 values and Git status were unchanged; zero Poimen-owned entries appeared in either source; knowledge existed only in the control repo. |

### Evidence limits and remaining limitations

- Codex, Claude Code, Gemini CLI, Antigravity CLI, and GitHub Copilot discovery of sibling
  repos and filesystem enforcement are `UNAVAILABLE`; generated instructions are not
  product-runtime verification.
- Remote CI was not run or inspected.
- Task repo scope is schema- and semantic-validator-backed framework contract data;
  Poimen does not centrally orchestrate lifecycle phases or enforce agent filesystem access.
- Repo removal removes registry and local-binding records but intentionally retains
  previously generated control-owned knowledge as historical evidence.
- Symlink/junction and case-insensitive duplicate protection is implemented through native
  real-path canonicalization; the executed suite covers canonical duplicates on Windows but
  does not create every junction/permission-failure variant.

---

## Audit 2026-07-20 — resumable registered-repo onboarding implementation

Source baseline: branch `dev`, commit `839d05f257471d8d0d05e17582abce3b02628021`, Windows,
Node.js `v22.16.0`, npm `10.9.2`, clean worktree. Pre-implementation executed evidence:
`npm ci` exit 0 (94 packages installed, 95 audited, 0 vulnerabilities); `npm run build`
exit 0; `npm test` exit 0 (11 files, 131 passed); `npm run test:package` exit 0 (offline
package smoke passed and isolated dry-run wrote nothing).

Implemented control-owned repo configuration, agent policy, deterministic evidence,
persisted onboarding sessions, independent scan scope/depth, status/resume/refresh, human
taxonomy and knowledge gates, stable-ID index/taxonomy schemas, and explicit task supporting
scope/proposals. Source repos remain read-only. Native coding-agent discovery,
filesystem enforcement, and sibling access are `UNAVAILABLE` until manually verified.

Post-implementation automated and pilot evidence is intentionally recorded by the explicit
testing phase; this implementation entry does not pre-claim those results.

---

## Audit 2026-07-20 — semantic feature and native handoff correction

Root cause: `buildEvidence` supplied the semantic feature string to the explicit path filter,
so a feature name with spaces produced an empty inventory unless a same-named path existed.
The workspace command also hardcoded the Codex `$` prefix for every selected adapter.

The focused correction records `feature_description` verbatim without path filtering, retains
`targets` solely for explicit targeted scans, renders continuation syntax from the selected
adapter catalog, adds a repo-analyst feature handoff, and exposes only available related
repos as non-authorizing hints. Source repos remain read-only.

Executed locally on Windows: `npm run build` exit 0; focused Vitest run 3 files/43 tests
passed; full `npm test` exit 0 with 11 files/142 tests passed; `npm run test:package` exit 0,
offline installation passed and isolated dry-run made zero writes. Coding-agent runtime
discovery and enforcement remain unavailable because no native product was launched.

---

## Audit 2026-07-20 — two-mode init and internal session resolution

Root cause: the neutral init contract retained unconditional standalone guidance-only clauses
after prepared workspace continuation was introduced, and continuation output exposed a
session selected by filename order. The correction defines standalone guidance and prepared
continuation consistently, renders those permissions into the Claude skill, and permits
automatic resolution only for exactly one compatible `evidence-prepared` session.

Durable IDs remain available for ambiguity and automation. Legacy prepared sessions using
`scan.feature` remain schema-compatible. Adapter catalog handoff templates preserve native
forms, including Antigravity's advisory shared-skill wording rather than claiming a directly
implemented command.

Executed locally on Windows after the final change: `npm run build` exit 0; `npm test` exit 0
with 11 files and 146 tests passed; `npm run test:package` exit 0 with offline installation
and zero-write isolated dry-run; `git diff --check` exit 0. No native coding-agent product was
launched, so actual product discovery and runtime enforcement remain unavailable.

---

## Audit 2026-07-23 — Windows agent-runtime launcher detection

Confirmed root cause: `src/utils/process-detection.ts` split `where.exe` output and selected
the first non-empty line with `.find(Boolean)`. For npm-installed Claude Code this selected
the extensionless shim and never evaluated the following working `claude.cmd`. The batch
path also constructed one quoted `/c` command string.

The focused correction collects, normalizes, and case-insensitively deduplicates all Windows
candidates; retains compatible `.exe`, `.cmd`, and `.bat` launchers; retries after failure;
and invokes batch launchers through `cmd.exe` with explicit argument values. Configuration
now consumes adapter runtime metadata, requires both exit zero and adapter-recognized version
output, and records the captured version only in ignored local state. Optional verification
failure remains non-blocking. Linux and macOS retain direct executable invocation.

Deterministic tests mock platform and process execution, including the exact extensionless-
then-`.cmd` Claude scenario; CI does not require Claude Code or another agent runtime.
Executed locally on Windows: `npm run build` exit 0; `npm test` exit 0 with 12 files and
159 tests passed; `npm run test:package` exit 0 with offline installation and zero-write
isolated dry-run; `git diff --check` exit 0. A separate local production-probe observation
returned Claude Code `2.1.205`; deterministic automated coverage remains fully mocked.

---

## Audit 2026-07-23 — guided setup onboarding

The previous first-run interface exposed only the advanced single-agent `poimen config` flags.
The focused Phase 1 correction adds interactive `poimen setup` while retaining `config` for
scripts and CI. Both commands now use one multi-agent configuration plan, validation,
preview, materialization, and persistence path; setup does not invoke initialization or source
discovery. Runtime detection remains adapter-driven and machine-local.

The terminal wordmark and semantic status styling are presentation-only and turn off for
`NO_COLOR`, CI, non-TTY, and dumb terminals. A separate existing workspace command defect was
confirmed but not changed: omitting repeatable `repo configure --allow-agent` currently
passes Commander’s empty array and can clear an existing policy. It is outside setup scope.

Executed locally on Windows: `npm run build` exit 0; focused setup/CLI/config/runtime tests
passed (4 files, 49 tests); full `npm test` exit 0 with 13 files and 167 tests passed;
`npm run test:package` exit 0 with offline installation and zero-write dry-run; and
`git diff --check` exit 0. Interactive terminal prompts were mocked in automated coverage;
manual non-interactive `setup`, `NO_COLOR=1 setup`, and help output were observed.

### Focused correction evidence

Review of history confirmed `.github/workflows/ci.yml` was deleted in commit `a68ec07` with
no replacement or superseding CI contract. The prior Node 22, `npm ci`, Ubuntu/Windows
workflow was restored; least-privilege `contents: read` and the required `git diff --check`
step are the only behavioral additions. This is locally inspected configuration, not a claim
that GitHub Actions has executed successfully.

Setup now catches only Inquirer 7.10.1's documented `ExitPromptError` at the whole-wizard
boundary, reports cancellation and zero writes, and rethrows unrelated failures. Effective
values and file changes have distinct preview labels and one confirmation. Parity coverage
compares the complete generated tree with identical mocked runtime evidence; cancellation,
idempotency, low-confidence prompting, workspace ambiguity, agent status, terminal capability,
and scope boundaries have focused deterministic coverage.

The independent `repo configure --allow-agent` omission defect remains a confirmed
follow-up: Commander's default empty array can clear existing policy. This correction does
not touch repo onboarding or that command path.

Local correction validation: `npm run build` exit 0; focused setup/CLI/config tests
(including runtime detection) passed (3 files, 51 tests); full `npm test` exit 0
(13 files, 179 tests);
`npm run test:package` exit 0 with offline installation and zero-write dry-run; and
`git diff --check` exit 0.

Remote inspection on 2026-07-23 confirmed the active `CI` workflow and restored workflow file
were pushed on `dev` in commit `55039f21cb69185fab7927682838a8d3aed915f7`. The GitHub Actions
API returned no workflow run for that commit, so no successful remote CI result was verified
for it. The latest older `dev` run found was a failed push run for commit `4054675`:
`https://github.com/marioatef94/sdlc-ai/actions/runs/29746130921`. Its Ubuntu job passed build
and tests but failed the packed-package step because the offline npm cache lacked
`@inquirer/prompts`; the Windows matrix job was cancelled. That older run does not validate
commit `55039f2` or the unpushed corrections from this review.

---

## Audit 2026-07-23 — optional workspace registration during setup

Source baseline: branch `dev`, local and `origin/dev` commit
`527473e94622f4c6935afc7c11d568452151cb70`, Windows, clean worktree. The inspected setup
configured the control repo only and always recommended a native init handoff;
repo registration was available only through separately supplied workspace-command
flags.

The focused implementation adds a workspace-control-only optional registration step,
path-first shared prompts, conservative human-confirmed repo-type vocabulary, a shared
registration planner/validator used by setup and independent add, and one composite staged
setup plan. Portable metadata remains in project configuration; canonical paths remain in
ignored local configuration. Registration validates Git bindings but does not inspect source
contents, initialize knowledge, modify source repos, or begin a lifecycle phase.
Progress output surrounds real synchronous operations only, uses no delay or timer, and
finalizes failures and prompt cancellation. Plain environments retain deterministic text.

Affected implementation and evidence:
`src/commands/setup-command.ts`, `src/commands/config-command.ts`,
the superseded workspace command module, `src/workspace/repo-registration.ts`,
`src/ui/repo-prompts.ts`, `src/ui/progress.ts`, `src/ui/setup-prompts.ts`,
`src/config/scope.ts`, `src/cli.ts`, `tests/setup/setup.test.ts`,
`tests/setup/workspace-registration.test.ts`, `tests/setup/progress.test.ts`,
`tests/workspace/repo-registration.test.ts`,
`tests/workspace/repo-add-command.test.ts`, `README.md`,
`framework/onboarding/setup-command.md`, `framework/onboarding/init-command.md`,
and D-022.

### Executed evidence

| Check | Status | Evidence |
|---|---|---|
| Focused onboarding and workspace tests | EXECUTED-PASS | 7 files, 90 tests passed: setup, workspace registration, independent add, shared registration, progress, existing workspace, and CLI coverage. |
| Focused editable-default coverage | EXECUTED-PASS | After adding the direct editability assertion, `tests/workspace/repo-add-command.test.ts` passed 6/6 tests. |
| Focused identity compatibility tests | EXECUTED-PASS | Config and scope suites passed; an initial namespace run encountered a Windows `EPERM` temporary-directory rename lock, then all 22 namespace tests passed on direct retry. |
| TypeScript build | EXECUTED-PASS | `npm run build`, exit 0. |
| Initial full Vitest suite | EXECUTED-FAIL | 221 tests passed; one pre-existing asset-resolution test failed during cleanup only with Windows `EBUSY` removing its temporary directory. |
| Asset-resolution retry | EXECUTED-PASS | `npx vitest run tests/framework/asset-resolution.test.ts`; 1 file, 5 tests passed. |
| Intermediate full Vitest retry | EXECUTED-FAIL | After adding one focused test, 222/223 tests passed; the same asset-resolution cleanup hit another Windows `EBUSY` lock. |
| Final full Vitest suite | EXECUTED-PASS | Bounded `npm test` retry; 18 files, 223 tests passed, 0 failed/skipped. |
| Packed-package smoke | EXECUTED-PASS | `npm run test:package`; offline isolated install passed and isolated dry-run made zero writes. No npm-cache retry was needed. |
| Diff whitespace check | EXECUTED-PASS | `git diff --check`, exit 0 after removing one trailing-space defect; line-ending conversion notices were warnings only. |
| Manual interactive terminal inspection | UNAVAILABLE | The execution channel was non-interactive; terminal journeys were covered with deterministic mocked prompts and terminal capabilities, not claimed as manual TTY evidence. |
| Registered-source mutation/inspection/init | EXECUTED-PASS | Disposable Git fixtures remained unchanged; setup integration spies prove no repo discovery or init command was invoked by registration. |

### Remaining limits

- No native interactive TTY journey or narrow-terminal visual review was available in this
  execution environment.
- Progress is a deterministic start/result presenter; it intentionally does not animate or
  introduce timers, so captured output cannot retain stale spinner frames.
- The existing advanced ID-only portable registration form remains compatible. Guided
  registration requires the path, display name, and repo type needed for a complete
  local binding and human-confirmed classification.
- Runtime-detector state and remote-CI investigation remain outside this correction, as
  explicitly deferred. No remote CI run was started or inspected.

---

## Audit 2026-07-27 — integration-management focused correction

Source baseline: branch `dev`, commit `2e42c7fbc17355c64df0acb96ae994e77dbe9d25`.
The worktree already contained the integration correction when inspected; those changes were
preserved and completed in place. The repo-local `.poimen-project/project.yaml` and `.poimen/`
control directories referenced by `AGENTS.md` were absent, so no generated task manifest,
expanded guardrail selection, or project knowledge index was available for inspection.

### Current-state findings

- **INSPECTED** — integration management now has focused configure, edit-policy, bind/change/
  unbind, scoped verify, disable, remove, custom-provider, and custom-capability flows.
- **INSPECTED** — custom definitions are project-scoped YAML and Markdown, cannot define
  executable verifiers, default to manual review, reject built-in collisions, and confine
  contract paths to the active project integration directory.
- **INSPECTED** — permission overrides preserve or strengthen trusted defaults; required and
  known operations are validated in composition and persisted semantic validation.
- **INSPECTED** — bindings require exact agent/capability/provider/transport compatibility;
  changes reset current verification state and explicit verification retries prior failures.
- **INSPECTED** — integration writes are reread and schema-, semantic-, verification-integrity-,
  identity-, and workspace-validated; supported writes roll back on persisted validation failure.
- **INSPECTED** — setup lists status only for detected agents and summarizes unavailable catalog
  entries without exposing them as choices.
- **INSPECTED** — D-023 and D-024 use the authoritative `approved` decision status without
  changing their substance.

### Files changed

`README.md`; `framework/adapters/adapter-contract.md`;
`framework/architecture/decision-log.md`; this immutable audit entry;
`framework/conformance/config.md`; `framework/integrations/catalog.yaml`;
`framework/onboarding/config-command.md`; `framework/onboarding/verification.md`;
`framework/schemas/integration-extension-catalog.schema.json`;
`src/commands/config-command.ts`; `src/commands/setup-command.ts`;
`src/integrations/configuration.ts`; `src/integrations/custom-authoring.ts`;
`src/integrations/project-catalog.ts`; `src/integrations/verification.ts`;
`src/materialization/executor.ts`; `src/types/index.ts`;
`src/ui/integration-prompts.ts`; `src/validation/semantic-validator.ts`;
`tests/integrations/configuration.test.ts`;
`tests/integrations/custom-authoring.test.ts`;
`tests/integrations/post-write-validation.test.ts`; `tests/setup/setup.test.ts`;
and `tests/validation/validation.test.ts`.

### Validation evidence

| Command or inspection | Status | Exact outcome |
|---|---|---|
| `npm ci` | EXECUTED-PASS | Exit 0; 94 packages installed, 95 audited, 0 vulnerabilities. |
| Initial focused integration/setup/validation run | EXECUTED-FAIL | 61/62 tests passed; the Windows junction fixture attempted to create a link before its parent directory existed, so production validation was not reached. |
| Focused integration/setup/validation run after fixture correction | EXECUTED-PASS | 5 files, 63 tests passed. |
| `npm run build` | EXECUTED-PASS | Exit 0; `tsc -p tsconfig.json` completed without diagnostics. |
| `npm test` | EXECUTED-PASS | Exit 0; 22 files, 226 tests passed. |
| `npm run test:package` | EXECUTED-PASS | Offline packed install passed; isolated dry-run made zero writes. |
| Final `git diff --check` | EXECUTED-PASS | Exit 0 after this audit append; line-ending conversion notices only. |
| Native interactive `poimen setup` and `poimen config --integration` journeys | UNAVAILABLE | The execution channel was non-interactive; prompt journeys used deterministic injected prompts and disposable repositories. |
| Native MCP/CLI/plugin/API configuration and real authentication checks | UNAVAILABLE | Not executed; no native configuration or credentials were modified. |
| Remote CI | UNAVAILABLE | No workflow was started or inspected for this uncommitted worktree. |

## Audit 2026-07-31 — intent-first integration onboarding

- **EXECUTED-PASS** — TypeScript build completed after setup/config stopped relying on
  native MCP discovery and declarative catalog intent selection was added.
- **EXECUTED-PASS** — Focused setup, workspace registration, integration configuration,
  and updated command-surface tests passed.
- **INSPECTED** — integration/repo list and integration status are read-only; mutation
  paths retain preview, confirmation, apply, and post-write validation.
- **UNAVAILABLE** — Native agent MCP configuration, authentication, and verification
  were not executable in the validation environment.
- No credentials, raw native output, native MCP configuration, lifecycle behavior,
  deployment, or merge was changed.

### Evidence limitations and remaining limitations

- Automated tests exercised disposable-repo authoring, cancellation, dry-run, ownership
  boundaries, compatibility, verification transitions, path traversal/junction rejection, and
  persisted rollback; they are not evidence of native interactive rendering.
- Native Claude MCP output semantics were tested with deterministic command evidence only. No
  real connection, authentication, provider identity, capability coverage, or operation
  permission was claimed.
- Custom providers without explicit `supported_bindings` remain conservatively unavailable for
  binding; project declarations do not infer native agent support.
- No commit, push, publication, pull request, deployment, merge, or native integration mutation
  was performed.

---

## Audit 2026-07-31 — generated interactive static documentation

The implementation adds a generated, backend-free documentation application under
`docs/`. Command definitions come from `src/cli.ts`; current framework catalogs and
contracts supply workflows, lifecycle, adapters, providers, workers, guardrails, roles,
and profiles. The normalized JSON and HTML are committed generated artifacts. CSS and
small client-side JavaScript are handwritten. The simulator performs documentation
lookup only and contains no process, filesystem, credential, arbitrary-fetch, or dynamic
code-execution path.

During rendered inspection, validation found and corrected four defects before final
evidence was recorded: two-argument Commander descriptions were initially repeated as
defaults, the mobile header wrapped to a second row, Escape did not close search
reliably, and root-command matching shadowed child and unknown commands. The light-theme
cyan token was also adjusted after an automated contrast measurement reported 4.32:1,
below WCAG AA.

### Executed evidence

| Check | Status | Exact outcome |
|---|---|---|
| `npm run build` | EXECUTED-PASS | TypeScript compiled without diagnostics. |
| `npm test` | EXECUTED-PASS | 30 files, 291 tests passed; the documentation suite contributed 8 passing generation, content, security, link, accessibility-structure, contrast, and interaction-contract tests. |
| `npm run test:package` | EXECUTED-PASS | Offline packed install passed; isolated dry-run made zero writes. |
| `npm run docs:generate` | EXECUTED-PASS | Deterministically generated 11 command entries, 12 workflows, 5 adapters, and 8 providers. |
| `npm run docs:validate` | EXECUTED-PASS | Source references, command fields, lifecycle invariants, generated freshness, accessibility structure, CSP shape, and public-path safety passed. |
| `npm run docs:build` | EXECUTED-PASS | Generation followed by validation passed. |
| JavaScript syntax checks | EXECUTED-PASS | `node --check` passed for the client script and all three documentation scripts. |
| Responsive browser measurements | EXECUTED-PASS | In-app browser at 360, 768, 1024, and 1440 CSS pixels reported no horizontal page overflow, one `h1`, one `main`, appropriate drawer/sticky navigation, desktop-only right TOC, vertical mobile lifecycle controls, and no visible interactive target smaller than 44×44 in both dimensions. |
| Browser interaction checks | EXECUTED-PASS | Mobile drawer and Escape/focus restoration; empty and filtered search; arrow selection; Ctrl+K opening; focus trap; theme toggle and reload persistence; valid, invalid, and reset namespaces; known/unknown terminal previews; command history; exact clipboard copy; lifecycle selection, keyboard navigation, deep links, Back/Forward; and semantic disclosure clicking passed. |
| Visual theme inspection | EXECUTED-PASS | Desktop light-theme and mobile dark-theme rendered views were inspected; hierarchy, header, navigation, terminal treatment, responsive cards, and mobile landing layout remained readable. |
| Browser console inspection | EXECUTED-PASS | No warnings or errors were reported during the inspected interaction journey. |
| JavaScript-disabled browser run | UNAVAILABLE | The available browser-control surface did not expose a JavaScript-disable capability. Generated HTML was instead inspected and tested to contain core command/framework content without relying on runtime rendering; phase panels are hidden only under the JavaScript-added class. |
| Reduced-motion runtime emulation | UNAVAILABLE | The browser-control surface did not expose media-feature emulation. The stylesheet contract and automated test confirm a `prefers-reduced-motion: reduce` override, but no runtime emulation is claimed. |

### Boundaries and limitations

- Browser checks are local rendered evidence, not a full assistive-technology audit.
- Native `<details>` disclosure clicking was executed; keyboard behavior relies on the
  browser's semantic control because the automation surface did not reliably dispatch
  Space/Enter to `<summary>`.
- Static hosting instructions were added, but no deployment was performed because Poimen
  governance prohibits autonomous deployment.
- No analytics, tracker, credentials, backend, external runtime dependency, CLI behavior,
  lifecycle phase, approval gate, merge, commit, push, or publication was added or changed
  by the documentation implementation.

---

## Audit 2026-07-31 — canonical knowledge validation

The implementation materializes all canonical knowledge templates, adds the dedicated
`data` category and six-category full-scan accounting, and exposes read-only human and JSON
validation through `poimen knowledge validate`. Init and later approval contracts invoke
the validator after generation, immediately before approval, and after status persistence.

### Executed evidence

| Check | Status | Exact outcome |
|---|---|---|
| `npm run build` | EXECUTED-PASS | TypeScript compiled without diagnostics. |
| `npm test` | EXECUTED-PASS | 31 files and 300 tests passed, including canonical/malformed trees, Apollo regression, data coverage, stable revisions, CLI help/output/exit codes, zero-write behavior, and runtime template materialization. |
| `npm run test:package` | EXECUTED-PASS | Offline packed install passed; isolated dry-run made zero writes. |
| `npm run docs:build` | EXECUTED-PASS | Generated and validated 13 command entries, 12 workflows, 5 adapters, and 8 providers. |
| JavaScript syntax checks | EXECUTED-PASS | `node --check` passed for documentation client and generation/validation scripts. |
| Final `git diff --check` | EXECUTED-PASS | Exit 0; line-ending conversion notices only. |

### Boundaries and limitations

- Apollo External API was inspected read-only. Its configuration, migration backup,
  canonical init, legacy-file retirement, and approval remain separate human-invoked gates.
- No application source, credentials, deployment configuration, commit, push, merge, or
  deployment was changed or performed in that audit.

## Audit 2026-07-31 — repo-local init knowledge generation

D-033 replaces the default new-init service nesting with the
`repo-feature-oriented` contract. The init workflow now plans every evidence-backed
artifact before the existing write confirmation, reports unavailable categories honestly,
and compares actual output with the approved plan. Deterministic validation recognizes
repo-local feature categories (including `data`), required metadata, full-scan coverage,
aggregate status, exact-once root references, broken references, unsupported structure,
empty placeholders, and approval conflicts. Flat and service-oriented layouts remain
read-compatible and require explicit human-approved migration.

Public and generated documentation now distinguish setup materialization from explicit
agent-native init and show repo-local output locations. Generated HTML was regenerated from
`scripts/docs-lib.mjs`; it was not edited independently.

### Executed evidence

| Check | Result | Evidence |
|---|---|---|
| `npm ci` | EXECUTED-PASS | 94 packages installed; 95 audited; 0 vulnerabilities. |
| `npm run build` | EXECUTED-PASS | TypeScript compilation completed with exit 0. |
| `npm test` | EXECUTED-PASS | 31 test files passed; 306 tests passed. |
| `npm run docs:generate` | EXECUTED-PASS | Generated 13 commands, 12 workflows, 5 adapters, and 8 providers. |
| `npm run docs:validate` | EXECUTED-PASS | Source, reference, command, lifecycle, accessibility, deterministic-output, and public-path checks passed. |
| `npm run docs:build` | EXECUTED-PASS | Regeneration and validation both passed. |
| `npm run test:package` | EXECUTED-PASS | Offline package install passed; isolated dry-run made zero writes. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git emitted only line-ending conversion warnings. |
| Native agent init runtime | NOT EXECUTED | The generated init workflow was not run through a supported coding-agent runtime in this implementation environment. |

### Boundaries and limitations

- Lifecycle order, manual phase invocation, and human approval gates were unchanged.
- No credentials, integrations, native MCP configuration, or deployment behavior changed.

---

## Audit 2026-08-02 — bounded Goal workflow

The workflow catalog now declares Goal as a non-lifecycle `outcome`. The neutral contract,
project policy defaults, schemas, templates, TypeScript policy/status/completion guards,
and generated adapter entry points share that declaration. Lifecycle construction still
selects only `delivery` entries, so Goal cannot acquire a phase number or automatic
transition through catalog inclusion.

### Inspected and implemented evidence

- The five registered adapters are Claude Code, Codex, Gemini CLI, Antigravity CLI, and
  GitHub Copilot. Claude/Codex/Gemini receive native declarations; portable skill
  materialization supplies the shared entry point for compatible registered adapters.
- Adapter capabilities remain authoritative. A parent-only fallback cannot satisfy a
  required independent review; the workflow must report that review unavailable.
- Goal artifacts are under the namespace-aware project `goals/` path, separate from task
  artifacts. Their schemas reject unknown fields and semantic checks add ID uniqueness,
  placeholder, criterion, transition, and completion invariants.
- The implementation contains no deployment, merge, push, publication, credential, or
  external-write executor. These actions are excluded by contract and result schema.

### Boundaries

- Agent-native Goal execution was not invoked in an external coding-agent runtime during
  implementation. Materialization and contract behavior are covered locally; runtime
  availability remains adapter- and machine-dependent.
- Goal may prepare a requirements seed only. Human invocation remains required to begin
  the lifecycle.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm ci` | EXECUTED-PASS | 94 packages installed; 95 audited; 0 vulnerabilities. |
| `npm run build` | EXECUTED-PASS | TypeScript compiled without diagnostics. |
| Focused Goal/product/docs tests | EXECUTED-PASS | 3 files and 32 tests passed, including both schemas and all five registered adapter materializers. |
| `npm test` | EXECUTED-PARTIAL | Goal and related suites passed; the full repository retained two unrelated baseline failures in prompt prefix and uppercase setup-output expectations. |
| `npm run test:package` | EXECUTED-PASS | Offline package install passed; isolated dry-run made zero writes. |
| `npm run docs:build` | EXECUTED-PASS | Generated and validated 13 commands, 14 workflows, 5 adapters, and 8 providers. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git emitted line-ending conversion notices only. |
| lint | UNAVAILABLE | `package.json` defines no lint script. |

---

## Audit 2026-08-03 — adaptive terminal-native Poimen wordmark

The CLI product banner now uses a manually designed lowercase Poimen lockup selected
from output interactivity, detected width, Unicode safety, and explicit plain-output
controls. Package identity is loaded once through `src/version.ts`; CLI version output,
the wordmark, and configuration provenance reuse that metadata. The banner call sites
remain limited to bare interactive `poimen` and interactive setup.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| Platform | EXECUTED | Microsoft Windows NT 10.0.26100.0 through PowerShell 5.1.26100.8875; Node v22.16.0. |
| `npm run build` | EXECUTED-PASS | TypeScript compiled without diagnostics after package-metadata consolidation. |
| Focused wordmark/setup/CLI tests | EXECUTED-PASS | 4 files and 72 tests passed: `brand.test.ts`, `progress.test.ts`, `setup.test.ts`, and `cli.test.ts`. |
| `npm test` | EXECUTED-PARTIAL | 35 of 36 files and 375 of 376 tests passed. The unrelated existing `tests/ui/prompt-theme.test.ts` assertion still expects an empty prompt prefix but receives the existing styled sparkle. Wordmark, CLI, setup, config, namespace, documentation, lifecycle, and materialization suites passed. |
| `npm run test:package` | EXECUTED-PASS | Offline packed install passed; isolated dry-run made zero writes. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git emitted line-ending conversion notices only. |
| Regression search | EXECUTED-PASS | No old block artwork or `Poimen CLI v0.1.0` remains in production source/design. The only FIGlet match is the design-system prohibition; old-brand literals remain only in negative tests. |
| Package metadata search | EXECUTED-PASS | `src/version.ts` is the only `createRequire` use under `src/`; CLI version, wordmark, and CLI package info reuse its exports. |

### Manual renderer inspection and unavailable environments

- Direct renderer output was inspected on the Windows host for Full at 100 and 52
  columns, Compact at 51 and 32 columns, narrow Plain, `NO_COLOR` Plain,
  `POIMEN_PLAIN=1` Plain, non-TTY Hidden, and CI Hidden. Full output was inspected with
  color disabled and with ANSI sequences enabled; the latter was inspected as escaped
  output, not through a live color-capable interactive terminal.
- Windows Terminal (`WT_SESSION`), Git Bash/MSYS (`MSYSTEM`), legacy Windows, and Linux
  capability paths were exercised through injected deterministic renderer/unit-test
  inputs only. Windows Terminal and Git Bash were not launched as real interactive hosts.
- Real macOS and Linux terminals were unavailable. No real interactive-terminal or
  cross-operating-system runtime coverage is claimed.

### Boundaries

- No CLI command, option, exit code, setup stage, prompt, configuration, namespace,
  lifecycle, Goal, adapter, integration, materialization, or web-documentation branding
  behavior was changed.
- No raster brand asset, generated documentation artifact, deployment, commit, push,
  merge, publication, or package release was performed by this implementation.

---

## Audit 2026-08-04 — automatic local task branch provisioning

Requirements now resolves a task identity, branch name, changing-repository set, and
local base refs before writing task artifacts. The implementation preflights every target
before switching any target, creates the same non-tracking local branch independently in
each repository, and rolls back earlier switches if a later operation fails. Project and
per-repository base-branch configuration, repeatable Requirements repository arguments,
task-manifest evidence, generated adapter guidance, schemas, lifecycle contracts, and
public documentation were updated together.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm run build` | EXECUTED-PASS | TypeScript compiled without diagnostics. |
| Focused branch/config/lifecycle/schema/docs/CLI/workspace suites | EXECUTED-PASS | 9 files and 135 tests passed across the feature runs, including multi-repo preflight, origin-base resolution, collision reuse, rollback, compatibility, and generated documentation. |
| `npm run docs:build` | EXECUTED-PASS | Deterministic documentation generated and validated with 14 commands, 14 workflows, 5 adapters, and 8 providers. |
| `npm run test:package` | EXECUTED-PASS | Offline packed install passed; isolated dry-run made zero writes. |
| `npm test -- --maxWorkers=2` | EXECUTED-PARTIAL | 36 of 38 files and 398 of 403 tests passed. The branch feature suites passed. One existing prompt-theme assertion and four pre-existing maintenance-authoring assertions failed outside this feature. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git emitted line-ending conversion notices only. |

### Boundaries

- Disposable local Git repositories were used for branch mutation tests. No branch was
  created in the active dirty worktree or in an external registered source repository.
- No fetch, push, upstream tracking, PR creation, merge, deployment, publication, secret
  write, or remote mutation was performed or added to this workflow.
- Reuse authorization is derived from a matching persisted task/source/repository mapping;
  unrelated existing local or remote branch names remain blocking collisions.

---

## Audit 2026-08-04 — workspace lifecycle task state becomes machine-local

The generated runtime manifest now records one canonical, identity-aware `paths.tasks`
root. Standalone repositories resolve it to the tracked project tier; workspace roots and
members resolve it to the Git-ignored local tier, while the Requirements contract blocks
lifecycle creation from members. Every lifecycle contract, template, schema, worker,
validation membership rule, and generated adapter consumes the shared token. Workspace
resume and branch-reuse guidance explicitly rejects tracked legacy task files as fallback
state.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm run build` | EXECUTED-PASS | TypeScript compiled without diagnostics. |
| Focused config/namespace/docs/schema suites | EXECUTED-PASS | 5 files and 86 tests passed, covering default/custom namespaces, legacy runtime reconciliation, every adapter, workspace placement, Git-ignore behavior, deterministic docs, and schema/static validation. |
| Focused setup/workspace/scope suites | EXECUTED-PASS | 3 files and 59 tests passed after adding `paths.tasks` to the runtime-manifest schema. |
| `npm run docs:build` | EXECUTED-PASS | Deterministic documentation generated and validated with 14 commands, 14 workflows, 5 adapters, and 8 providers. |
| `npm run test:package` | EXECUTED-PASS | Offline packed install passed; isolated dry-run made zero writes. |
| `npm test -- --maxWorkers=2` | EXECUTED-PARTIAL | 36 of 38 files and 402 of 407 tests passed. All task-storage, setup, config, namespace, lifecycle, schema, docs, and package coverage passed. One existing prompt-theme assertion and four pre-existing maintenance-authoring assertions remain unrelated failures. |

### Boundaries and trade-off

- Tests simulated a complete workspace task under the local tier and verified Git ignores
  its manifest, phase artifacts, runtime record, and raw evidence. No tracked workspace
  task directory, index, or completion summary was created.
- Existing tracked workspace task files are neither discovered nor migrated or deleted.
- Workspace task history is intentionally same-machine state and does not travel through
  Git. External work items and task branches remain durable shared references.
- No task branch, fetch, push, PR, merge, deployment, publication, secret write, or remote
  mutation was performed by this change.
## 2026-08-04 — Neutral integration worker and deterministic sub-agent contracts

| Surface | Status | Evidence |
|---|---|---|
| Active logical worker catalog | IMPLEMENTED | Catalog v2 contains exactly 11 active workers, phase-aware activation, await/parallel/write/fallback policy, adapter support truth, and five deprecated aliases. |
| Integration resolution | IMPLEMENTED-CONTRACT | `src/integrations/binding-resolver.ts` resolves one non-secret integration binding, permissioned neutral operations, verified native tools, and stale-detecting SHA-256 fingerprint. Native authentication remains outside Poimen. |
| Envelope and result validation | IMPLEMENTED-CONTRACT | v2 envelope generation/semantic validation and machine-local result identity/artifact/hash/tool checks are implemented; v1 remains readable. These checks do not prove native host isolation. |
| Adapter materialization | IMPLEMENTED-NOT-RUNTIME-VERIFIED | Claude Code, Codex, Gemini CLI, and GitHub Copilot materialize 11 active definitions; Antigravity declares fallback only. Deprecated managed files are previewed for deletion; modified/unmanaged files are preserved. No adapter has native runtime evidence for this change. |
| Workflow and public documentation | IMPLEMENTED | Tasks validation is mandatory; triage/security are conditional and awaited; provider routing uses `integration-agent`. Catalog-generated Sub-agents documentation follows Lifecycle and distinguishes declared, materialized, and runtime-verified support. |
| Focused tests | EXECUTED-PASS | 57/57 passed across worker runtime contracts, materialization, docs, context engineering, and validation. |
| Build, docs, package | EXECUTED-PASS | `npm run build`, `npm run docs:build`, and `npm run test:package` passed. |
| Full suite | EXECUTED-PARTIAL | Feature regressions are green. The pre-recorded prompt-theme failure and four maintenance-authoring failures remain. A Windows temp-directory EBUSY occurred once under concurrent full-suite cleanup and passed in isolated rerun. |

---

## Audit 2026-08-04 - deterministic federated context runtime

Poimen now has an executable, index-first task-context preflight. It routes only through
explicit task repository IDs, the workspace registry, and machine-local bindings; reads
managed indexes and candidate frontmatter before selected bodies; persists explainable
selection records; invalidates changed revisions; records private telemetry; and can
generate schema-validated worker envelopes without advancing a lifecycle phase.

### Implementation boundary

| Dimension | Status | Evidence and limit |
|---|---|---|
| Runtime enforcement | IMPLEMENTED-LOCAL | Repository routing, safe-path checks, deterministic selection, persistence, replay/invalidation, and blocked-state handling execute in TypeScript. Native host sandbox isolation remains adapter-dependent. |
| Configuration model | IMPLEMENTED | Managed `target-repo` and canonical `reference-only` placement, local bindings, context modes, schemas, and legacy placement/manifest reconciliation are deterministic. |
| Documentation architecture | IMPLEMENTED | Governance, knowledge architecture, worker contracts, launchers, decision log, CLI reference, and generated public maturity labels describe the same runtime boundary. |
| Production readiness | PILOT-NOT-PROVEN | Controlled local fixtures and package smoke pass. No native-agent fleet, production workspace, external integration, or real-world token/performance study was executed. |

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm run build` | EXECUTED-PASS | TypeScript compiled without diagnostics. |
| Resolver/context/docs focused suites | EXECUTED-PASS | Resolver coverage includes routing, modes, stale/draft/conflicted handling, stable ordering, replay, invalidation, telemetry privacy, traversal/symlink rejection, compatibility, schemas, envelopes, and workspace preflight. |
| `npm run docs:build` | EXECUTED-PASS | Deterministic documentation generated and validated with 16 commands, 14 workflows, 5 adapters, and 8 providers. |
| Controlled benchmark | EXECUTED-PASS | Measured byte reduction was 71.06% for one repo, 89.08% for five repos in both modes, and 93.83% for twenty repos. One selected body was loaded per fixture. Token figures are UTF-8-bytes/4 estimates, not provider measurements. |
| `npm run test:package` | EXECUTED-PASS | Offline packed install passed; isolated dry-run made zero writes. |
| Full suite | EXECUTED-PARTIAL | Build and all context feature regressions passed. The same unrelated existing prompt-theme assertion and four maintenance-authoring assertions failed. |

### Boundaries

- No sibling-repository scan, fetch, push, branch change, PR, merge, deployment,
  publication, credential write, native integration call, or remote mutation was performed.
- `poimen context resolve` records context only. Existing manual/auto lifecycle chaining
  behavior is unchanged.
- Reference-only repositories do not acquire permanent Poimen knowledge. Explicit
  task-scoped inspection remains an agent/adapter operation and cannot silently become
  approved managed knowledge.
- Benchmark bytes are fixture measurements; token counts and universal savings claims
  remain unproven estimates.

---

## Audit 2026-08-04 - lifecycle knowledge reconciliation and context strategy exposure

This change completes three focused lifecycle contracts without adding a refresh workflow:
incremental post-Implementation knowledge reconciliation, non-gating lifecycle document
maturity, and explicit context-strategy configuration/runtime verification.

### Current implementation

| Surface | Status | Evidence and boundary |
|---|---|---|
| Knowledge-impact planning | IMPLEMENTED | Plan and the task manifest require structured `repository_knowledge_impact`; readiness validation checks the decision before Implementation. |
| Incremental reconciliation | IMPLEMENTED | Implementation compares the actual diff with the Plan decision, updates only affected stable knowledge, and records `knowledge_reconciliation`; no repository-wide scan or refresh command exists. |
| Runtime semantic check | IMPLEMENTED | `src/lifecycle/knowledge-reconciliation.ts` verifies cross-field agreement, missing planned updates, unplanned deviations, unsafe paths, and failed validation. `poimen context resolve` exposes the result to lifecycle launchers and blocks Implementation for an invalid Plan decision. |
| Testing and Review behavior | IMPLEMENTED-CONTRACT | Testing records invalid reconciliation as an honest gap; independent Review treats it as BLOCKED and cannot return PASS. Semantic accuracy still requires diff/document inspection by the active native agent. |
| Lifecycle document maturity | IMPLEMENTED | Generated requirements-through-review templates contain no user-facing Draft/Pending maturity banner. Manifest phase and approval statuses remain intact and enforce genuine gates. |
| Context strategy configuration | IMPLEMENTED | `poimen config --context-strategy knowledge-aware|cost-optimized` validates and persists tracked `project.yaml -> context.mode`; absence defaults to `knowledge-aware`, reruns preserve it, and the dashboard displays it. |
| Claude/Codex prompt | IMPLEMENTED-MATERIALIZED | The shared config contract's prompt and current-value behavior are included in generated Claude Code and Codex config skills. Native prompt rendering remains agent-specific. |
| Context loading | IMPLEMENTED | The deterministic resolver applies both strategies to optional knowledge while retaining mandatory lifecycle and guardrail references; scan scope and execution mode remain independent. |

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| Focused baseline | EXECUTED-PASS | 110/110 tests passed across config, lifecycle, schema, resolver, context engineering, and docs before the final runtime semantic additions. |
| Focused implementation suites | EXECUTED-PASS | 77/77 tests passed across config materialization, lifecycle contracts, reconciliation runtime validation, resolver integration, and context engineering. |
| Focused docs/schema/runtime suites | EXECUTED-PASS | 71/71 tests passed across resolver, reconciliation, schema, generated docs, and product contracts. |
| Full suite | EXECUTED-PASS | 41/41 test files and 457/457 tests passed. |
| `npm run docs:build` | EXECUTED-PASS | Deterministic docs generated and validated: 16 commands, 14 workflows, 5 adapters, 8 providers. |
| `npm run test:package` | EXECUTED-PASS | Offline packed install passed; isolated dry-run made zero writes. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git reported line-ending conversion warnings only. |

### Explicit exclusions

- No knowledge-refresh command, scheduled refresh, workspace-wide refresh, repository-specific
  refresh, or automatic full scan was added.
- No cross-platform or operating-system support change was made.
- Manual/Auto continuation behavior, clarification gates, plan approval, independent AI
  Review, final Human Review, evidence statuses, conflicted knowledge handling, deployment,
  and merge authority were not weakened or redesigned.

---

## Audit 2026-08-06 — explicit dirty-worktree resolution

Requirements branch provisioning now separates complete read-only planning from mutation.
Dirty changing repositories produce an explicit per-repository human-waiting decision for
carry, isolated linked worktree, or manual cleanup. The implementation preserves working
state, persists only neutral resolution metadata in the task manifest, stores isolated
execution paths only in machine-local runtime state, and routes later context resolution
through that mapping.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm run build` | EXECUTED-PASS | TypeScript compiled without diagnostics. |
| Focused branch/schema/lifecycle/context suites | EXECUTED-PASS | 4 files and 70 tests passed after final routing review, including real temporary Git repositories for staged, unstaged, untracked, combined carry, conflict preservation, nested linked worktrees, fresh-session routing, manual-clean waiting, mixed multi-repo decisions, rollback, and pre-existing-resource protection. |
| Adapter/docs/product/context suites | EXECUTED-PASS | 4 files and 72 tests passed; generated Claude/Codex/shared Requirements contracts contain the updated neutral workflow. |
| `npm run docs:build` | EXECUTED-PASS | Deterministic documentation generated and validated with 16 commands, 14 workflows, 5 adapters, and 8 providers. |
| `npm test -- --maxWorkers=2` | EXECUTED-PASS | 42/42 files and 483/483 tests passed. |
| `npm run test:package` | EXECUTED-PASS | The first offline attempt was unavailable because `fast-uri@3.1.5` was absent from the npm cache; after safely priming that package, the unchanged smoke test passed and its isolated dry-run made zero writes. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git reported line-ending conversion notices only. |
| `npm run lint` | UNAVAILABLE | `package.json` defines no `lint` script. |

### Boundaries

- No active repository branch or linked worktree was changed; behavioral Git tests used
  disposable temporary repositories, including paths containing spaces.
- No fetch, pull, push, commit, stash, reset, clean, merge, force switch, branch deletion,
  tracking setup, PR creation, deployment, publication, credential write, or remote
  mutation was performed by the implementation flow.
- Public examples are generic. No private incident names, repository names, filesystem
  paths, or ticket identifiers were added.

---

## Audit 2026-08-06 — workspace-member knowledge validation

The validator previously coupled namespace discovery, repository identity, and knowledge
placement to the current working directory. That model could validate only a repository
whose runtime/project configuration sat beside its knowledge tree. It could neither route
a stable registered member ID through the control registry and local binding nor address
the policy-defined member `knowledge/` root.

### Preliminary coverage audit

| Question | Finding |
|---|---|
| Existing knowledge-validation coverage | `tests/knowledge/validator.test.ts` covered the deterministic layout, metadata, reference, conflict, revision, human output, JSON output, and unconfigured-repository rules. |
| Target-resolution coverage | The knowledge tests exercised current-directory discovery only. `tests/context/resolver.test.ts` covered shared workspace routing, but not the knowledge CLI target-selection path. |
| Fixture topology | Knowledge CLI fixtures colocated `.acme/manifest.yaml`, `.acme-project/`, and knowledge in one repository. The context fixture used sibling Git repositories but incorrectly put member knowledge under `.atlas-project/knowledge/`. |
| Registry and binding lookup | The knowledge CLI tests bypassed registry/binding lookup entirely. Context tests exercised it only through the context resolver. |
| End-to-end sibling workspace | No real CLI fixture had a configured control repository beside a member containing only `knowledge/`. |
| Packaged CLI | Package smoke checked version, help, framework presence, and config dry-run, but never ran `knowledge validate`. |
| Installed `v0.1.0` versus source | Package and source used the same `0.1.0` version and the same standalone-only command design; no newer source selector existed. The gap was an incomplete implementation, not evidence of a stale installed version. |
| Why the suite passed | Every knowledge command success fixture placed configuration beside the knowledge being validated, while the one shared-router fixture encoded the same incorrect member knowledge location. No test crossed the actual control-to-sibling-member boundary through the installed command. |

### Implemented contract

- `poimen knowledge validate --repository-id <registered-repository-id> --json`
  resolves the stable ID from a configured workspace control repository through the
  shared repository router and machine-local binding.
- Selected members validate their canonical `knowledge/` root without acquiring a
  duplicate `.<namespace>-project/`; the selected control validates its configured project
  knowledge root. Omitting the selector preserves current-repository behavior.
- JSON identifies workspace, control, target, target path, knowledge root, and whether the
  validator ran. Resolution errors are structured invalid results with nonzero status and
  `validation_ran: false`; control substitution is prohibited.
- Init and knowledge-approval contracts carry the existing target identity into the
  command. Environmental unavailability remains `not run`/`degraded`, with manual review
  separate and the standard Approve, Review later, and Request revisions choices intact.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm run build` | EXECUTED-PASS | TypeScript compiled without diagnostics. |
| Focused resolver/validator/context suite | EXECUTED-PASS | 3 files and 32 tests passed, including sibling Git repositories, member-only knowledge, stable-ID routing, selected control, spaces, normalized Windows paths, all material resolution failures, invalid knowledge, and no control substitution. |
| Focused workflow/product suite | EXECUTED-PASS | Agent contracts require control-context selection, honest degraded evidence, separate manual verification, the unchanged three-choice decision menu, and no automated-pass rewrite. |
| `npm test -- --maxWorkers=2` | EXECUTED-PASS | The complete Vitest suite exited successfully, including unit, integration, real-CLI E2E, generated-doc, and existing regression coverage. |
| `npm run docs:build` | EXECUTED-PASS | Deterministic docs generated and validated with 16 commands, 14 workflows, 5 adapters, and 8 providers. |
| `npm run test:package` | EXECUTED-PASS | Packed `0.1.0` installed offline; installed help exposed the selector, updated templates were present, and installed/source binaries returned identical successful member-target JSON against the sibling workspace fixture. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git reported line-ending conversion notices only. |
| `npm run lint` / `npm run format` | UNAVAILABLE | `package.json` defines neither script. |

### Boundaries and remaining limitations

- No repository was cloned and no branch, commit, push, PR, publication, deployment, or
  remote mutation was performed. All Git topology tests used disposable local fixtures.
- The selector intentionally requires execution from a configured control repository; an
  unconfigured member receives actionable control-plus-selector guidance.
- A local binding is authenticated as the registered target by the control-owned ID-to-path
  mapping and verified as a real Git worktree. Members intentionally have no duplicate
  project identity file to compare.

## Audit 2026-08-10 — governed core with native coding-agent delegation (D-051)

Implements D-051: shrink Poimen's generic role/skill extensibility machinery to what is
actually deterministic, delegating ordinary contextual expertise/relevance reasoning to
the active coding agent.

### Preliminary coverage audit

| Area | Finding |
|---|---|
| Skills | `add-skill` maintenance workflow correctly explicit-only; the project-skill template and workflow contract defaulted every *created* skill to explicit-only too, with no distinction from the maintenance workflow's own invocation. At the time of this 2026-08-10 audit, no code path materialized custom project skills (that workflow was agent-executed from the neutral contract, not a Poimen CLI command) — the fix was entirely in the two prose contracts. **Superseded by D-058 (2026-08-12):** a real `src/skills/**` code path now exists (`global-home.ts`, `store.ts`, `import.ts`, `materialize.ts`, `skill-commands.ts`, `prompts.ts`) backing the `poimen skill add|list|remove` CLI, which is now the sole authoritative implementation of both global (per-user, `POIMEN_HOME`-scoped) and project custom-skill authoring and native materialization; `framework/workflows/add-skill.md` is a superseded redirect notice, not an authoring contract. **Further superseded by D-060 (2026-08-12):** the `add-skill` workflow was removed from `framework/workflows/catalog.yaml` and from every adapter's materialization list; new Poimen configurations no longer generate `/poimen-add-skill` or `$poimen-add-skill` launchers, and public documentation no longer presents them. `framework/workflows/add-skill.md` is retained only as a `status: deprecated` historical/reference contract. This repository's own tree has no materialized legacy launcher files to migrate; any that exist on a previously-configured user machine are untouched by this change. |
| Adapter capability claims | `framework/adapters/capabilities.yaml` last reviewed 2026-07-09, disconnected from all rendering code (`grep` for the file path in `src/` returned no hits — it is reference documentation only). Re-verified against live official docs 2026-08-10 (see agent research below): all five adapters (Claude Code, Codex, Gemini CLI, GitHub Copilot, Antigravity CLI) document contextual/implicit skill discovery as default; only Claude Code has a documented native field (`disable-model-invocation`) to force explicit-only. Codex's `implicit_invocation_can_be_disabled: true` and `manual_invocation_enforcement: native-policy` were unverified claims — no documented Codex field was found. GitHub Copilot's and Antigravity CLI's citations did not previously include a skills-specific doc. |
| Roles | `src/context/role-selector.ts` implemented a real topic/path trigger-routing engine for `ui-ux-designer`/`security-reviewer` (`framework/roles/catalog.yaml` `activation_conditions`), reusing `src/context/trigger-matcher.ts`. That matcher is also used, independently, by `src/context/resolver.ts` for knowledge-document candidate selection — that second use is unaffected and retained. Deterministic security governance does not depend on the role's auto-activation: it is separately covered by the guardrail kernel and the built-in `security-reviewer` worker (`framework/workers/catalog.yaml`). |
| add-role / add-profile | Both are prose-only workflow contracts (no dedicated TypeScript command); no project role/profile fixtures exist in this repo to migrate. Deprecating them as promoted extension paths required no data migration, only contract-doc changes plus a decision-log record — existing catalog entries and any already-generated native launchers remain unchanged and functional. |
| Context resolver | `src/context/resolver.ts` / `src/context/types.ts` had no field for the coding agent to report supplemental context it loaded beyond Poimen's index-first selection; the contract implicitly assumed itself as the only context source. |
| Guardrails / workers / integrations / knowledge | Audited and found already consistent with the target boundary (self-contained guardrail category model with no topic/operation taxonomy dependency; single `integration-agent` worker with declarative, non-executable custom-capability authoring; no generic MCP tool-router; knowledge index/reconciliation independent of role/skill machinery). No changes made in these areas. |

### Adapter documentation re-verification (2026-08-10)

Performed via live web research against current official docs, not from training-data
recall:

- Claude Code: `code.claude.com/docs/en/skills` — contextual by default; `disable-model-invocation: true` frontmatter forces explicit-only. Confirmed accurate as previously described.
- Codex: `developers.openai.com/codex/concepts/customization` — "Skills can be invoked explicitly, and Codex can also choose them implicitly when the task matches the skill description." No documented flag to force explicit-only was found; Poimen's generated `agents/openai.yaml` `allow_implicit_invocation: false` is now recorded as an unverified, best-effort advisory rather than a confirmed enforcement mechanism.
- Gemini CLI: `geminicli.com/docs/cli/skills/` — implicit/contextual by default via `activate_skill`, gated by a confirmation prompt, not by slash-command-only invocation. Poimen's existing `manual_invocation_enforcement: advisory` framing was already accurate; only the citation and reviewed-at date were refreshed.
- GitHub Copilot: `docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/add-skills` — an official, skills-specific doc (not merely generic custom-instructions) documenting the same description-matching contextual mechanism; added as a new citation. Existing `advisory` framing was already accurate.
- Antigravity CLI: `antigravity.google/docs/skills` — official Antigravity-specific doc (not inferred from Gemini CLI) stating "You don't need to explicitly tell the agent to use a skill—it decides based on context." Added as a new citation. Existing `advisory` framing was already accurate.

### Implemented contract

- `framework/templates/project-skill.md` "Invocation ownership": contextual by default; explicit-only only on request and only for a verified adapter mechanism.
- `framework/workflows/add-skill.md`: new "Skill invocation mode" section separates the maintenance workflow's own explicit-only invocation from the invocation mode of the skill it authors; "Allowed writes", "Prohibited actions", and "Validation" sections reworded to make the invocation-mode restriction conditional and honestly verified rather than automatic.
- `framework/roles/catalog.yaml` / `src/context/role-selector.ts`: `ui-ux-designer` and `security-reviewer` `activation_conditions` reduced to `explicit-selection` only; `selectRoles()` no longer imports or calls `matchTriggers`. `framework/roles/security-reviewer.md` reworded to match.
- `framework/workflows/add-role.md` / `add-profile.md`: added a "Deprecation notice" section each, citing D-051, preserving all existing behavior and content.
- `src/context/types.ts` / `resolver.ts` / `selection-recorder.ts` / `commands/context-command.ts` / `cli.ts`: new `AgentReportedContextEntry`, `ContextResolutionInput.agentReportedContext`, `ContextResolutionResult.agent_reported_context`, `ContextTelemetry.agent_reported_context_count`, persisted at `context.agent_reported_context` in the task manifest (schema updated), and a new repeatable `--agent-context repo_id:relative_path:reason` CLI flag. Never validated, ranked, or merged into index-selected context.
- `framework/adapters/capabilities.yaml`, `codex/adapter.yaml`, `github-copilot/adapter.yaml`, `antigravity-cli/adapter.yaml`: citations and enforcement-honesty fields corrected per the re-verification above; `sources_reviewed_at` bumped to 2026-08-10.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npx tsc --noEmit` | EXECUTED-PASS | No diagnostics. |
| `tests/validation/roles.test.ts` | EXECUTED-PASS | 16 tests; rewritten to assert topic/path triggers are ignored and only explicit-selection activates a specialist role. |
| `tests/workflows/maintenance-authoring.test.ts` | EXECUTED-PASS | 9 tests unchanged in assertions; confirms add-skill/add-guardrail maintenance-workflow invocation and materialization behavior is untouched (pre-D-060; see D-060 section below for the subsequent update removing `add-skill` from active catalog/materialization coverage). |
| `tests/context/resolver.test.ts` | EXECUTED-PASS | 13 tests, including one new test asserting `agent_reported_context` is recorded honestly and never merged into index-selected context. |
| `npm run build` | see final report | run once at the end of the full change set |
| `npm test` | see final report | run once at the end of the full change set |
| `npm run test:package` | see final report | run once at the end of the full change set |

### Boundaries and remaining limitations

- Adapter-capability re-verification was performed via a research subagent's live web
  fetches against current vendor documentation; it was not independently re-fetched by
  this audit's author and not runtime-verified against a live Claude/Codex/Gemini/
  Copilot/Antigravity process. Treat the specific claims as `documented`, not
  `runtime-verified` — consistent with every adapter's existing
  `runtime_validation_status: not-applicable-at-framework-source-stage`.
- Codex's `allow_implicit_invocation: false` policy file is still generated for Poimen's
  own maintenance-workflow skills (unchanged behavior, existing tests depend on it); its
  documentation now honestly states this is unverified rather than a confirmed native
  mechanism. No attempt was made to determine whether Codex actually honors this file.
- `framework/schemas/roles-catalog.schema.json` still permits `topic-trigger`/
  `path-trigger` `activation_conditions` kinds (unchanged) so that any pre-existing
  external project role catalog using them remains schema-valid; those conditions are
  simply no longer evaluated by `selectRoles()`. No migration tooling was written for
  such a catalog because none exists in this repository to migrate.
- `docs/data/poimen-docs.json` regeneration and `docs/04-09_DECISION_LOG.md` (the stale,
  out-of-sync older decision log, capped at D-047) were not reconciled as part of this
  audit; only the canonical `framework/architecture/decision-log.md` was updated.

---

## Audit 2026-08-10 - workspace multi-repo knowledge reconciliation (D-052)

Scoped follow-up to the 2026-08-04 audit. Investigated whether the existing
task-coupled knowledge-reconciliation mechanism (D-044) could represent and verify
more than one affected registered repo per task, and closed the gap found.

### Findings before this change

| Question | Status | Evidence and boundary |
|---|---|---|
| Implementation writes permanent knowledge automatically | PARTIAL | `src/lifecycle/knowledge-reconciliation.ts` only cross-validated a self-reported `knowledge_reconciliation` claim against `repository_knowledge_impact`; no code path wrote a knowledge document. |
| `repository_knowledge_impact` detection/persistence | IMPLEMENTED | Author-asserted at Plan, schema-required, runtime cross-field validated; not derived from an actual diff. |
| Analysis mutates knowledge | MISSING (correctly) | `framework/workflows/analysis.md` explicitly prohibits it (PG-010); `src/knowledge/validator.ts` is read-only. |
| Plan records impact before Implementation | IMPLEMENTED | `framework/templates/plan.md`; validated via `validateKnowledgeReconciliation(task, "plan")`. |
| Review verifies reconciliation occurred | IMPLEMENTED | `framework/workflows/review.md` exit criteria; covered for the `review` stage in `tests/lifecycle/knowledge-reconciliation.test.ts`. |
| Workspace tasks can reconcile every affected repo | PARTIAL (the gap this audit closes) | The schema description stated reconciliation is "scoped to the current change; never a full repository scan" with no repo-identity field; `src/knowledge/target-resolver.ts` targeted one `--repository-id` at a time; `src/workspace/` had no reconciliation references. |
| Reusable knowledge refresh/init engine exists | IMPLEMENTED (not reused here; out of scope) | `src/knowledge/scan-modes.ts` (`ScanMode: "changed"`) and `framework/workflows/init.md` already support incremental refresh for one configured repo. A manual `poimen-refresh-knowledge` command reusing this engine is deferred (see D-052 consequences). |
| Adapters materialize a knowledge-refresh command | MISSING for all 5 adapters | `knowledge-approve` exists in the workflow catalog/renderer but appears in zero adapters' `generated_files`. D-044 explicitly left a refresh command out of scope. |

### Change made

| Surface | Status | Evidence |
|---|---|---|
| Multi-repo impact/reconciliation schema | IMPLEMENTED | `framework/schemas/task-manifest.schema.json` `repository_knowledge_impact.repos[]` / `knowledge_reconciliation.repos[]`, additive; flat single-repo shape unchanged. |
| Runtime per-repo validation | IMPLEMENTED-AND-TESTED | `src/lifecycle/knowledge-reconciliation.ts` (`validateMultiRepo`, `checkReconciliationAgainstImpact`); every required repo is checked independently, a missing or failed required repo invalidates the stage regardless of other repos' success, and a reconciliation entry for a repo not named in the Plan's impact is rejected. |
| Templates | IMPLEMENTED | `framework/templates/plan.md`, `framework/templates/implementation.md` document the `repos[]` shape and the standalone/workspace convention. |
| Review exit criteria | IMPLEMENTED | `framework/workflows/review.md` states the per-repo verification rule explicitly. |

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `tests/lifecycle/knowledge-reconciliation.test.ts` | EXECUTED-PASS | 13/13 tests, including 7 new multi-repo cases (independent success, missing required repo, one-repo-failure not masked by another repo's success, unavailable binding blocks, rejecting an unnamed repo, Plan-stage-only shape check). |
| `tests/lifecycle/knowledge-reconciliation.test.ts` + `tests/validation/validation.test.ts` + `tests/lifecycle/contracts.test.ts` | EXECUTED-PASS | 55/55 tests. |
| `npx tsc --noEmit` | EXECUTED-PASS | No diagnostics. |
| Full suite (`npx vitest run`) | EXECUTED-PASS | 47/47 files, 527/527 tests. |
| `framework/schemas/task-manifest.schema.json` JSON syntax | EXECUTED-PASS | Parsed successfully. |

### Explicit exclusions

- No `poimen-refresh-knowledge` command was added; no adapter materialization for it was
  added. Both remain out of scope for this change per D-052 and are a follow-up.
- No automatic detection of stable-fact changes from a diff was added; `repository_knowledge_impact`
  and `knowledge_reconciliation` remain author-asserted, runtime-validated claims, not
  diff-derived facts, for both the flat and `repos[]` shapes.
- No workspace routing/catalog/status metadata reconciliation was added; `src/workspace/`
  is unchanged.
- Adapter runtime/materialization behavior was not touched or re-verified in this audit.

---

## Audit 2026-08-11 - refresh-knowledge workflow and mechanical draft demotion (D-053)

Follow-up named explicitly in the 2026-08-10 audit above and in D-052's consequences.
Added the deferred manual `refresh-knowledge` workflow and its adapter materialization.

### Files changed

- `framework/workflows/refresh-knowledge.md` (new contract, modeled on `knowledge-approve.md`)
- `framework/workflows/catalog.yaml` (new `refresh-knowledge` adoption entry)
- `src/rendering/claude-workflow-renderer.ts` (`argument-hint` case for `refresh-knowledge`)
- `src/rendering/gemini-command-renderer.ts` (added `refresh-knowledge` to the args-usage-guard
  workflow-ID list, matching the existing `knowledge-approve` special case)
- `src/knowledge/refresh-targets.ts` (new — `resolveRefreshTargets`, `--repo`/`--all` enumeration)
- `src/knowledge/refresh.ts` (new — `refreshRepositoryKnowledge`: baseline comparison,
  demotion, aggregate-status recompute)
- `src/commands/knowledge-refresh-command.ts` (new — `poimen knowledge refresh` CLI handler)
- `src/commands/knowledge-status-command.ts` (new — `poimen knowledge status` CLI handler)
- `src/cli.ts` (registered `knowledge refresh` and `knowledge status` as subcommands of the
  existing `knowledge` command group, mirroring `knowledge validate`)
- `tests/knowledge/refresh.test.ts` (new — 15 cases: standalone/workspace, `--all`,
  disabled-repo exclusion, unbound/missing binding, partial refresh, demotion-preserves-content,
  idempotency, usage-error rejection, unknown-repo-ID, no-lifecycle-task-creation, namespace
  customization, `knowledge status` recommendation)
- `tests/workflows/refresh-knowledge-rendering.test.ts` (new — 5 cases: catalog membership,
  never-auto-approves contract language, Claude/Codex/Gemini rendering, cross-adapter
  materialization, namespace-token rendering)

### Findings before this change

| Question | Status | Evidence |
|---|---|---|
| `refresh-knowledge` catalog/contract exists | MISSING | D-052 named it as explicitly deferred. |
| Reusable "changed" scan / deterministic revision infra exists | IMPLEMENTED (available to reuse) | `src/knowledge/scan-modes.ts` `ScanMode: "changed"`; `validateKnowledgeRoot`'s `content_revision` in `src/knowledge/validator.ts`. |
| Adapter materialization is generic per catalog entry | IMPLEMENTED | `portableWorkflowContracts()` (`src/rendering/portable-skill-renderer.ts`) iterates `ctx.workflowCatalog` with no per-workflow adapter branching for Codex/Gemini/Antigravity/Copilot; confirmed by reading `src/materialization/adapter-materializer.ts`. |

### Change made

| Surface | Status | Evidence |
|---|---|---|
| Workflow contract + catalog entry | IMPLEMENTED | `framework/workflows/refresh-knowledge.md`, `framework/workflows/catalog.yaml` (`kind: adoption`). |
| Claude argument-hint | IMPLEMENTED | `src/rendering/claude-workflow-renderer.ts` — `workflowId === "refresh-knowledge"` case, `argument-hint: "[repo --id <repo-id> | --all]"`. |
| Codex/Gemini/Antigravity/Copilot materialization | IMPLEMENTED — no new mechanism | Confirmed via `tests/workflows/refresh-knowledge-rendering.test.ts` (`materializes refresh-knowledge for every enabled adapter through the same generic catalog mechanism`); only `gemini-command-renderer.ts`'s existing args-usage-guard list needed a one-line addition (it already special-cased `knowledge-approve` the same way). |
| Target resolution for `--repo` | IMPLEMENTED — reused unchanged | `resolveKnowledgeValidationTarget` (`src/knowledge/target-resolver.ts`) is called directly by `resolveRefreshTargets`; no duplicate resolution logic. |
| Target resolution for `--all` | IMPLEMENTED | `src/knowledge/refresh-targets.ts` (`resolveRefreshTargets`) — enumerates `enabled` `workspace.repos[]` in workspace-root mode, or the single configured repository in standalone mode; each repository resolved independently so one binding failure never aborts the rest. |
| Change detection / idempotency | IMPLEMENTED | `src/knowledge/refresh.ts` compares `validateKnowledgeRoot`'s `content_revision` against a machine-local baseline (`.poimen-local/knowledge-refresh/<repo-id>.json`); unchanged content writes zero files (verified by `tests/knowledge/refresh.test.ts` "is idempotent" case, which asserts the baseline file's mtime is unchanged on a second run). |
| Demotion on change, never auto-approve | IMPLEMENTED | `src/knowledge/refresh.ts` (`demoteChangedApprovedFiles`) flips only `status`/`trust` frontmatter fields to `draft` for files whose own artifact hash changed while previously `approved`; substantive body content is left untouched (verified by the "demotes a changed approved item ... preserving unrelated files" test, which asserts the changed text is preserved and an unrelated `approved` file is untouched). `knowledge-approve` remains the only path back to `approved` — refresh contains no approval write path. |
| Aggregate-status consistency after demotion | IMPLEMENTED (best-effort) | `src/knowledge/refresh.ts` (`recomputeAggregateStatuses`) recomputes root/service index `status` to the worst child status after a demotion, mirroring `validateAggregateStatuses` in `validator.ts`. Not covered by a dedicated new test in this change; existing demotion tests pass without asserting the recomputed aggregate value directly. |
| `poimen knowledge status` | IMPLEMENTED | `src/commands/knowledge-status-command.ts` — deterministic reporter (`recommended`/`not-recommended`/`unknown`/`unavailable`); reuses `validateKnowledgeRoot` and the persisted baseline file, performs no source scanning. Verified by `tests/knowledge/refresh.test.ts`'s "knowledge status" describe block (recommends before a baseline exists, not-recommended once current, never writes any files). |
| CLI wiring | IMPLEMENTED | `src/cli.ts` — `knowledge refresh [--repo <id> | --all] [--json]` and `knowledge status [--repo <id> | --all] [--json]`, both subcommands of the existing `knowledge` command group (mirrors `knowledge validate`, not a separate top-level command). |

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm run build` (`tsc -p tsconfig.json`) | EXECUTED-PASS | No diagnostics. |
| `npx vitest run` (full suite) | EXECUTED-PASS | 49/49 test files, 547/547 tests, 160.80s. Includes the 15 new cases in `tests/knowledge/refresh.test.ts` and the 5 new cases in `tests/workflows/refresh-knowledge-rendering.test.ts`. |
| `npm run test:package` | EXECUTED-PASS | "Package smoke passed: poimen-cli-local-0.1.0.tgz installed offline; workspace-member validation and isolated dry-run succeeded." |
| `npm run docs:build` (`docs:generate` + `docs:validate`) | EXECUTED-PASS | "Generated Poimen documentation: 37 commands, 17 workflows, 5 adapters, 14 providers." then "Documentation validation passed: deterministic generation, ordered sections, namespace behavior, shared icons, themes, lifecycle accessibility, and public-path safety." |

### Explicit exclusions / deferred

- `docs/04-09_DECISION_LOG.md` and `docs/10-07_SOURCE_AUDIT.md` were not hand-edited; both
  are `npm run docs:generate` output and were left for the next docs build to reconcile
  (consistent with the exclusion noted in the 2026-08-04 audit above).
- The aggregate-status recompute after demotion (root/service index `status`) is a direct
  port of `validateAggregateStatuses`'s worst-status rule but has no dedicated new test
  asserting the recomputed parent value; only leaf-level demotion and content preservation
  are directly asserted.
- No change to the current `draft`/`approved`/`stale`/`conflicted` knowledge model and no
  movement toward the deferred Raw Evidence → Candidate → Approved Knowledge Engine
  (D-007..D-010).
- `framework/conformance/` was checked; `knowledge-approve` has no dedicated conformance-doc
  counterpart there, so none was added for `refresh-knowledge` either, for consistency.

---

## Audit 2026-08-11 - human-only `approve` terminal task closure (D-054)

Verified pre-existing state before writing anything: `approvals.human_review` already
existed in `task-manifest.yaml`/`task-manifest.schema.json`; `phases.ai_review` was
confirmed as a phase result, never an approval; `lifecycle.current_phase` enum's terminal
value is `done` (not `closed`); BLOCKED vocabulary lives in
`schemas/worker-result.schema.json` (`PASS | WARN | BLOCKED`) and is used throughout
`workflows/review.md`; no AI-identity sentinel list existed anywhere in code, only prose
in `automatic-execution.md` for `authorized_by`/`resumed_by`; no `lifecycle.disposition`
or equivalent closure field existed; no `poimen requirements` (or any other lifecycle
phase) CLI command exists in `src/` — phases are agent-executed markdown contracts, not
executed code.

### Files changed

- `framework/workflows/approve.md` (new contract, modeled on `knowledge-approve.md`)
- `framework/workflows/catalog.yaml` (new `approve` — `kind: outcome` — entry)
- `framework/workflows/requirements.md` (active-task-block now builds the four-way menu
  via `task-closure.ts` instead of a flat block message)
- `framework/governance/lifecycle.md` (new "Terminal task closure" section)
- `framework/governance/automatic-execution.md` (disposition/auto_run/AI-identity note)
- `framework/schemas/task-manifest.schema.json` (optional `lifecycle.disposition` block,
  not in `lifecycle`'s `required` array)
- `framework/templates/task-manifest.yaml` (documented optional `disposition` example,
  following the existing commented-out `guardrails:` pattern)
- `src/lifecycle/task-closure.ts` (new — single source of truth: `checkApproveEligibility`,
  `checkAbandonEligibility`, `applyApprove`, `applyAbandon`, `isTaskTerminal`,
  `buildFourWayMenu`, `isAiIdentity`/`AI_IDENTITY_SENTINELS`; imports no `fs` or
  `child_process`)
- `src/commands/approve-command.ts` (new — `poimen approve` CLI handler; the only
  fs/CLI boundary, delegates all logic to `task-closure.ts`)
- `src/cli.ts` (registered `approve --task <id> (--approve|--abandon) --decided-by <name>
  --source-reference <ref> [--reason <text>] [--json]` as a top-level command)
- `src/rendering/claude-workflow-renderer.ts` (`argument-hint` case for `approve`)
- `src/rendering/gemini-command-renderer.ts` — verified no change needed: `approve`'s
  `kind: outcome` is already covered by the existing generic
  `catalogEntry.kind === "outcome"` branch (same as `goal`)

### Claims checked

| Claim | Status | Evidence |
|---|---|---|
| `lifecycle.disposition` is additive/optional | IMPLEMENTED | Not present in `lifecycle`'s `required` array in the schema; `tests/lifecycle/task-closure.test.ts` "an old manifest fixture without disposition still validates" asserts the unmodified `templates/task-manifest.yaml` (which carries no `disposition`) validates against the updated schema. |
| Approve eligibility matches the five stated conditions | IMPLEMENTED | `checkApproveEligibility` in `src/lifecycle/task-closure.ts` checks `current_phase == "human-review"`, `approvals.human_review.status == "pending"`, `phases.testing`/`phases.ai_review` in `{passed, conditionally-passed, waived-by-human}`, no `BLOCKED` review finding, and no pre-existing disposition; each condition has a dedicated passing and failing test. |
| Abandon never deletes files, branches, or worktrees, never calls git | IMPLEMENTED | `task-closure.ts` contains zero `fs`/`child_process` imports or git-mutating strings, verified directly by a source-text regex assertion in `tests/lifecycle/task-closure.test.ts` ("the task-closure.ts source contains no fs, child_process, or git-mutating call"), not merely by behavioral inference. |
| `approvals.human_review` is left untouched on abandonment | IMPLEMENTED | `applyAbandon` returns a manifest whose `approvals.human_review` is structurally `toEqual` the input's — asserted directly. |
| AI-identity `decided_by` is rejected for both approve and abandon | IMPLEMENTED | `isAiIdentity` checked against `AI_IDENTITY_SENTINELS` before eligibility is even evaluated; `applyApprove`/`applyAbandon` both throw `CliError`; tested with `"Claude"`, `"gpt-5-agent"`, `"poimen-agent"`, `"codex"`. |
| Auto-mode and manual-mode closure semantics are identical | IMPLEMENTED | `checkApproveEligibility` never reads `execution_mode`/`auto_run` at all; a dedicated test asserts an otherwise-identical manual-mode and auto-mode manifest produce the same eligibility result. |
| Cross-adapter rendering (Claude/Codex/Gemini/GitHub Copilot/Antigravity) | IMPLEMENTED | `tests/workflows/approve-rendering.test.ts` "materializes approve for every enabled adapter through the same generic catalog mechanism" iterates all five adapters via `planAdapterFiles`, asserting each produces a generated `<namespace>-approve` entry with action `CREATE`, mirroring `refresh-knowledge`'s equivalent test. |
| Customized namespace (`acme`) works | IMPLEMENTED | Same rendering test builds `buildNamespaceContext("acme")` and asserts `Codex: $acme-approve`, `name = "acme-approve"`, and the neutral contract renders with no unresolved `{{` tokens. |
| Requirements unblocked after approval and after abandonment; still blocked for an active task | IMPLEMENTED | `isTaskTerminal` tested directly on the manifests returned by `applyApprove`/`applyAbandon` (both `true`) and on a genuinely active manifest (`false`), including the case where `disposition` is entirely absent from the manifest (treated as non-terminal, not an error). |

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm run build` (`tsc -p tsconfig.json`) | EXECUTED-PASS | No diagnostics. |
| `npx vitest run tests/lifecycle/task-closure.test.ts tests/workflows/approve-rendering.test.ts` | EXECUTED-PASS | 2/2 test files, 33/33 tests. |
| `npx vitest run` (full suite) | EXECUTED-PASS | 51/51 test files, 580/580 tests, 144.82s. |
| `npm run test:package` | EXECUTED-PASS | "Package smoke passed: poimen-cli-local-0.1.0.tgz installed offline; workspace-member validation and isolated dry-run succeeded." |
| `npm run docs:build` (`docs:generate` + `docs:validate`) | EXECUTED-PASS | "Generated Poimen documentation: 37 commands, 18 workflows, 5 adapters, 14 providers." then "Documentation validation passed: deterministic generation, ordered sections, namespace behavior, shared icons, themes, lifecycle accessibility, and public-path safety." |

### Explicit exclusions / deferred

- The "mandatory HUMAN_ONLY acknowledgement item" named in the originating task request
  does not exist anywhere in the current schema/templates. No new schema field was
  invented for it; `approve.md` documents it as an explicit no-op/deferred concept.
- Requirements' active-task-block update is prose-only (a markdown workflow contract
  update), matching the rest of `requirements.md`. There is no `poimen requirements` (or
  any other numbered-phase) CLI command anywhere in this codebase to wire runtime
  enforcement into — every lifecycle phase in this repo is an agent-executed contract,
  not executed code. `task-closure.ts`/`approve-command.ts` are real, tested code; the
  `requirements.md` cross-reference is documentation-level, consistent with how every
  other phase contract in this repo is written.
- No `framework/conformance/approve.md` was added, for the same reason
  `refresh-knowledge` added none: `knowledge-approve` has no conformance-doc counterpart
  there either.
- This audit found pre-existing, unrelated, uncommitted work already present in the
  working tree before this task began (a `refresh-knowledge` feature — see the audit
  section immediately above this one) with file modification times earlier than this
  session's start. It was not created, edited, or staged as part of this change; it is
  called out here only because `npm run docs:build`'s regenerated `docs/data/poimen-docs.json`
  and `docs/index.html` necessarily reflect the full current source tree, mixing both
  changes in those two generated files. `git status --short` at the end of this task
  shows it as separate untracked files, distinguishable from this change's own files by
  path.

---

## Audit 2026-08-26 - newcomer onboarding and beta-adapter readiness (D-063)

### Facts discovered

- Normal confirmations defaulted to No, setup asked for namespace text immediately,
  normal setup exposed the compatibility-only workspace member role, and all five
  declared adapters were offered without an independent release-support dimension.
- Source installation guidance could leave a newcomer running setup in the Poimen source
  checkout, package repository metadata was absent, the docs simulator inferred beta
  support from adapter ordering, and model management was over-promoted as an immediate
  next step.
- A real Codex init attempt proved that the generated native skill referenced adapter and
  shared catalog files that the runtime snapshot had not copied.

### Implemented and inspected

- D-063 records beta release support for Claude Code, OpenAI Codex, and Gemini CLI;
  Antigravity CLI and GitHub Copilot remain declared but deferred. Existing deferred
  selections are preserved for compatibility while normal setup offers only beta entries.
- Setup now shows its exact target, recommends the default namespace before requesting
  custom text, explains standalone/workspace as user scenarios, keeps workspace-member
  compatibility out of the normal journey, uses Yes-first focused binary confirmations,
  and previews tracked, machine-local, agent-native, and credential boundaries.
- README and generated docs now separate install, setup, init, and lifecycle use; label
  terminal versus agent-native commands; avoid public competitor positioning; and treat
  model mappings as optional machine-local evidence rather than an onboarding prerequisite.
- Runtime materialization now includes shared adapter/worker/integration/materialization
  contracts and only the enabled adapter directories.
- A reusable native pilot contract was added at
  `framework/conformance/native-runtime-pilots.md`. Sanitized raw pilot evidence is stored
  only in the disposable repo's gitignored `.poimen-local/pilot-evidence.md`.

### Executed evidence

| Check | Result | Evidence |
|---|---|---|
| `npm ci` | EXECUTED-PASS | 42 packages installed; audit reported zero vulnerabilities. |
| `npm run build` | EXECUTED-PASS | TypeScript emitted without diagnostics. |
| `npm test` | EXECUTED-PASS | 643/643 tests passed across 95 suites. |
| Disposable source-build setup and reconciliation | EXECUTED-PASS | Codex-only setup completed; exact target/boundaries displayed; tracked and local config validation returned `valid`; selected adapter/shared catalogs present and unselected Claude adapter absent. |
| Native Codex `$poimen-init --here --scan full` | EXECUTED-PARTIAL | Real native skill resolved contracts and stopped at its mandatory first human gate without source analysis or knowledge writes. Git commit metadata was unavailable under the sandbox identity's safe-directory check. |
| Claude native probe | UNAVAILABLE | CLI installed, but OAuth session expired and could not refresh. |
| Gemini native probe | UNAVAILABLE | CLI not installed. |
| `npm run test:package` | EXECUTED-PASS | Offline package install, workspace-member validation, and isolated dry-run passed. |
| `npm run docs:build` | EXECUTED-PASS | Generated 37 commands, 17 workflows, 5 adapters, 14 providers; deterministic/public-path validation passed. |

### Proposed / deferred

- Full post-setup process/documentation redesign remains deferred.
- A fully interactive native init approval/write/decision cycle remains unverified because
  `codex exec` cannot collect the mandatory human choice and the other installed runtime
  was unauthenticated. No native runtime was labeled fully verified.

---

## Audit 2026-08-26 - post-setup readiness and orientation (D-064)

### Facts discovered

- Setup completion, the config dashboard, and `renderNextStep` maintained overlapping
  next-action logic. Workspace handoff could render a generic `<repo-id>`, while missing
  optional model mappings and agent-native integration readiness appeared alongside
  required configuration without a universal orientation command.
- Persisted knowledge uses `draft`, `approved`, `stale`, and `conflicted`; absence,
  bounded/partial coverage, invalidity, and unavailability are derived runtime states.
  Task mode, phase, auto pause reason, and disposition already live in the task manifest.
- The catalog contained nine draft capability definitions and fourteen unique providers.
  It already stated that definition does not imply selection, connection, authentication,
  availability, or verification.
- Current first-party documentation identifies GitLab MCP as Beta with explicit Claude
  Code, Codex, and Gemini CLI paths. Microsoft documents Azure DevOps remote MCP as GA,
  while Claude Code and Codex currently require its local route because they cannot use
  the remote Entra authentication flow.

### Implemented and inspected

- `poimen status` is read-only and uses one resolver shared with setup completion and the
  config dashboard. It separates blockers from optional items and reports per-agent native
  integrations, repository knowledge, active task state, and one next action.
- Workspace readiness handles zero/disabled repos, missing or unavailable bindings,
  reference-only placement, and multiple repos. Init uses real registered IDs; standalone
  uses `--here`; enabled agents are alternatives and Init runs once per repository.
- Knowledge routing distinguishes absent, partial, draft, approved, stale, conflicted,
  invalid, and unavailable states without changing persisted schemas. Draft/partial state
  exposes approval and Requirements-with-warning; approved state offers Manual before Auto.
- `poimen model set` with no positionals opens the focused interactive journey. Fully
  specified scripting records pending evidence; explicit local attestation records passed
  evidence without claiming automation.
- CLI help, README, generated docs, runtime onboarding, and D-064 now share the
  setup/status/config/resource hierarchy and agent/model/integration terminology.
- GitLab records now carry first-party provenance, Beta maturity, and MCP bindings for the
  three beta agents. Azure DevOps carries first-party provenance, GA maturity, and local MCP
  bindings for Claude Code and Codex. Other entries stayed unchanged without precise new
  behavior evidence.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm ci` | EXECUTED-PASS | 42 packages installed; zero vulnerabilities. |
| `npm run build` | EXECUTED-PASS | TypeScript emitted without diagnostics. |
| Focused readiness/setup/docs/integration tests | EXECUTED-PASS | Readiness, workspace completion, CLI design, docs, provider merging, and integration compatibility passed. |
| `npm test` | EXECUTED-PASS | 649/649 tests passed across 96 suites after catalog updates. |
| `npm run test:package` | EXECUTED-PASS | Offline install, workspace-member validation, and isolated dry-run passed. |
| `npm run docs:build` | EXECUTED-PASS | Generated 38 commands, 17 workflows, 5 adapters, and 14 providers; validation passed. |
| Built CLI inspection | EXECUTED-PASS | Root help, unconfigured/configured status, and model-set help were inspected. |
| Native Codex post-setup pilot | EXECUTED-PARTIAL | Codex CLI 0.145.0 loaded `$poimen-init --here --scan full`, resolved target and optional readiness, and stopped at the first human gate with no semantic analysis or knowledge writes. Raw final output is in `C:\\Users\\Work\\AppData\\Local\\Temp\\poimen-d064-391daf87a9ea4c2eb999c90c40fbe035\\native-last-message.txt`. |
| Claude/Gemini probes | INSPECTED / UNAVAILABLE | Claude Code 2.1.210 was installed; a second native pilot was unnecessary. Gemini CLI was not installed. |

### External source review

| Area | Result | Evidence |
|---|---|---|
| GitLab MCP | INSPECTED | First-party GitLab docs: Beta, HTTP/stdio, and explicit Claude Code, Codex, and Gemini CLI guidance. |
| Azure DevOps MCP | INSPECTED | Microsoft Learn: GA remote status and current local-server requirement for Claude Code and Codex. |
| GitHub, Atlassian, AWS, Figma | INSPECTED | Current first-party MCP docs confirmed the general support model; no extra binding claim was added without a precise contract change. |
| Remaining providers | INSPECTED | Local catalog structure, contracts, transports, bindings, provenance, and maturity were reviewed. `unverified` remained unchanged without native evidence. |

### Unavailable / deferred

- The non-interactive Codex pilot could not render its structured-choice UI and used the
  documented numbered fallback. Git metadata was unavailable because Git rejected the
  disposable repository's sandbox ownership; no global `safe.directory` was changed.
- No provider account was authenticated and no MCP transport was marked connected,
  available, or verified. Catalog metadata remains separate from per-agent readiness.
- No commit, push, publish, merge, deployment, or credential write was performed.

## Audit 2026-08-27 - post-review public readiness hardening (D-065)

### Facts discovered

- The source checkout was on `dev` at `f22cabd602ad3520ddb60035527ee7656f26bfaf`.
  This repository does not contain `.poimen-project/project.yaml`, so no generated project
  configuration was available to inspect; repository contracts and executable sources were
  used as the authoritative local evidence.
- Readiness rebuilt workspace-member paths independently from the canonical repository
  router, looked for member knowledge under the control namespace, selected the first active
  task, and did not schema-validate every task manifest.
- The public README and generated reference mixed onboarding with advanced configuration,
  omitted executable commands, and exposed deferred adapter details. The GitHub repository's
  About description, homepage, and topics were empty.
- `https://marioatef94.github.io/sdlc-ai/` returned HTTP 404 on inspection, so it is not a
  verified public documentation homepage.

### Implemented and inspected

- `poimen status` now reuses authoritative repository routing, validates every task manifest,
  blocks malformed or ambiguous active-task state, recognizes member-owned knowledge in the
  target repository, and emits the executable `--knowledge-placement target-repo` repair.
- A successfully rendered status is an exit-zero inspection result for unconfigured,
  blocked, and ready states. Exceptions that prevent safe inspection or rendering remain
  execution failures and propagate to the CLI error boundary.
- Normal public setup, configuration, status, resource views, and generated docs expose only
  the three beta adapters. Deferred adapter contracts remain internally testable but cannot
  be enabled through ordinary public mutation flows.
- README now provides a short newcomer path: prerequisites, source-beta installation, Setup,
  Status, one Init invocation per repository, knowledge review, and the first Manual or Auto
  Requirements invocation. Optional model mapping remains available as an advanced resource
  command and is not an onboarding or Init prerequisite.
- Generated documentation now inventories 47 executable commands and fails generation when
  a command is omitted. Repository update options and examples use the current executable
  contract, legacy config mutation flags are compatibility-only, and the public adapter data
  contains three beta entries.
- D-065 records the status exit contract and public onboarding/support boundaries.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm run build` | EXECUTED-PASS | TypeScript emitted without diagnostics. |
| Focused configuration/resource/integration tests | EXECUTED-PASS | 62/62 tests passed after moving deferred-adapter materialization coverage behind an explicit test-only catalog override. |
| `npm run docs:build` | EXECUTED-PASS | Generated 47 commands, 17 workflows, 3 public adapters, and 14 providers; deterministic and public-path validation passed. |
| Public-surface search | EXECUTED-PASS | README and generated docs contain no deferred adapter names and no obsolete `--placement` option. |
| `npm test` | EXECUTED-PASS | 668/668 tests passed across 100 suites. |
| `npm run test:package` | EXECUTED-PASS | Offline package install, workspace-member validation, and isolated dry-run succeeded. |

### External metadata and unavailable work

- GitHub API inspection confirmed `marioatef94/sdlc-ai` is public on default branch `dev`,
  with empty About description, homepage, and topics. The environment had neither `gh` nor a
  GitHub token, so updating About metadata was UNAVAILABLE and no remote mutation was made.
- Proposed description: `Open-source, agent-agnostic governance framework for AI-assisted
  software engineering delivery.`
- Proposed topics: `ai`, `ai-agents`, `software-engineering`, `sdlc`, `developer-tools`,
  `governance`, `ai-assisted-development`, `typescript`, `cli`, `open-source`.
- Homepage should remain unset until a verified public documentation URL is live.
- GitHub Actions execution and CI hardening were explicitly outside this task. Local tests
  inspected the repository's CI contract, but no hosted CI run is claimed.
- No commit, push, publish, merge, deployment, or credential write was performed.

---

## Audit 2026-08-28 - public README and hosted documentation distribution (D-066)

### Facts discovered

- The checkout began clean on `dev` at `249637a`. This source repository still has no
  `.poimen-project/project.yaml`; the accepted decision log, latest source audit,
  executable sources, and framework contracts were used as authoritative local evidence.
- README had no logo, Table of Contents, or `Why Poimen?` section and linked directly to
  tracked `docs/index.html`.
- `docs/index.html` and `docs/data/poimen-docs.json` were generated output. The CSS and
  JavaScript under `docs/assets/` were authored static source. The three curated raster
  brand files and their usage note were reusable repository assets.
- The generator, validator, server, docs tests, and one open-source readiness test assumed
  generated output lived under tracked `docs/`.
- Public GitHub inspection and the authenticated GitHub connector confirmed the repository
  is public, its default branch is `dev`, and its About description, homepage, and topics
  are empty. The authenticated connector account is the repository owner with admin
  permission, but the connector does not expose repository About mutation. `gh` is not
  installed, and the available browser session was not signed in.
- `https://marioatef94.github.io/sdlc-ai/` did not resolve to a live documentation page.

### Implemented and inspected

- README now uses the approved light/dark wordmarks from `.github/assets/brand/`, includes
  newcomer-oriented positioning and TOC anchors, and retains the Setup → Status → Init →
  first Requirements path. It no longer links to repository-local generated HTML or JSON.
- Authored docs CSS/JavaScript moved to `docs-src/assets/`. The generator copies those
  inputs and the curated brand exports into a clean `.docs-dist/` tree, writes generated
  HTML/JSON there, and adds `.nojekyll` for artifact hosting.
- `.docs-dist/` is Gitignored. Previously tracked generated HTML/JSON were removed from
  source tracking. Tests consume authoritative generator data and authored static assets,
  not committed build output.
- `.github/workflows/docs-pages.yml` builds, validates, uploads, and deploys `.docs-dist/`
  through the GitHub Pages artifact flow without committing generated pages to a branch.
- D-066 records the distribution decision and narrowly supersedes D-031's requirement to
  commit generated site artifacts.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| `npm run build` | EXECUTED-PASS | TypeScript emitted without diagnostics. |
| First `npm test` after path refactor | EXECUTED-FAIL | 661/668 passed; seven docs tests showed `docs-src/` was not copied into `.test-dist/`. `scripts/build-tests.mjs` was corrected before rerunning. |
| Final `npm test` | EXECUTED-PASS | 668/668 tests passed across 100 suites. |
| `npm run docs:build` | EXECUTED-PASS | Generated 47 commands, 17 workflows, 3 public adapters, and 14 providers under ignored `.docs-dist/`; deterministic validation passed. |
| `npm run docs:serve` plus HTTP probe | EXECUTED-PASS | Local server returned HTTP 200, `text/html`, and the expected Poimen documentation title. |
| README/path/workflow validation | EXECUTED-PASS | Brand files exist; theme-aware picture sources, expected headings, exact TOC anchors, no local generated-output link, and workflow YAML were validated. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git emitted only line-ending conversion warnings. |
| Ignored-output check | EXECUTED-PASS | `git status --short --ignored` reported only `!! .docs-dist/` for the generated site tree. |

### Live documentation and GitHub About

- The artifact deployment workflow is prepared but was not pushed or executed; deployment
  is therefore UNAVAILABLE in this local-only task. No live docs URL was invented or added
  to README or GitHub Homepage.
- Description and topics could not be applied because no available authenticated surface
  exposed the repository edit operation. The signed-in connector verified ownership/admin
  only; the browser was signed out and `gh` was absent.
- After these source changes reach `dev`, a repository administrator must select GitHub
  Actions as the Pages source if it is not already selected, run/verify `Docs Pages`, then
  verify the HTTPS page before adding it to README and GitHub Homepage.
- No commit, push, merge, npm publish, release, deployment, or credential write was
  performed.

---

## Audit 2026-08-28 - separate public documentation project (D-067)

### FACT

- The Poimen checkout began clean on branch `dev` at
  `3bffdd5a6ca3b1d4c761bbb5435563e6890e66a0`. The sibling `../poimen-docs` directory did
  not exist, and `.poimen-project/project.yaml` was absent from this source checkout.
- Poimen owned the public-site generator, validator, local server, authored CSS/JavaScript,
  docs-only tests, package scripts, CI build step, and GitHub Pages workflow. Its ignored
  `.docs-dist/` contained the latest generated HTML, data, assets, and brand exports.
- Poimen's three repository brand PNGs were also used directly by README/GitHub surfaces,
  so they remain product-repository assets. No docs-only third-party dependency was found.
- The main GitHub repository was public with `dev` as its default branch. Its About
  description, homepage, and topics were empty; the available authenticated connector did
  not expose repository-metadata mutation, `gh` was unavailable, and no live docs URL was
  verified.

### INSPECTED

- Inspected README onboarding/anchors/branding, `package.json`, `.gitignore`, package-smoke
  behavior, docs scripts and tests, CI/Pages workflows, contributor and PR guidance,
  accepted decisions, the latest source audit, and GitHub repository metadata.
- Classified framework contracts and product tests as product source; the public site,
  generator/UI/validation/serve/deploy surfaces as documentation-project responsibilities;
  `.github/assets/brand/` as main-repo branding; and `.docs-dist/` as disposable generated
  output.
- During final validation, unrelated concurrent changes appeared in `codeql.yml`,
  `dependency-review.yml`, `scripts/package-smoke.mjs`, and CI hardening lines. They were
  preserved untouched; only removal of the docs build step from `ci.yml` belongs to D-067.

### MOVED

- The final locally generated and validated documentation experience was seeded into the
  independent `C:\Users\Work\Projects\poimen-docs` Git repository as publishable `site/`
  source: HTML, normalized documentation data, CSS, JavaScript, and three docs-owned brand
  exports. Navigation, search, responsive behavior, content, and terminal visual language
  were preserved without a redesign.
- The docs repository now owns its README, contributor/source-precedence guidance,
  zero-dependency build/validate/serve scripts, tests, ignored `dist/` output, MIT license,
  and artifact-based GitHub Pages workflow.

### REMOVED

- Removed Poimen's docs generator, validator, server, site UI sources, docs-only tests,
  `docs:*` package commands, test-build copying, CI docs step, Pages workflow, ignored docs
  output rule, and the local generated-output tree.
- Removed current operational instructions that told contributors or README readers to
  build docs from Poimen. Product/framework sources, contracts, tests, and README/GitHub
  brand assets remain.
- Added `Documentation impact: YES / NO` governance to Poimen contributor and pull-request
  guidance. A **YES** outcome identifies separately reviewed `poimen-docs` work; it does not
  couple the repositories through automatic edits or builds.

### EXECUTED

| Check | Result | Evidence |
|---|---|---|
| Pre-migration `npm run docs:build` in Poimen | EXECUTED-PASS | Generated and validated the migration snapshot: 47 commands, 17 workflows, 3 public adapters, and 14 providers. |
| `npm ci` in Poimen | EXECUTED-PASS | Installed 42 packages; audit reported zero vulnerabilities. |
| `npm run build` in Poimen | EXECUTED-PASS | TypeScript emitted without diagnostics. |
| `npm test` in Poimen | EXECUTED-PASS | 647/647 tests passed across 99 suites after removing docs-only coverage. |
| `npm run test:package` in Poimen | EXECUTED-PASS | Packed install, resolved runtime-dependency evidence, workspace-member validation, and isolated dry-run succeeded on the final tree. |
| First `npm test` in `poimen-docs` | EXECUTED-FAIL | Validation expected provisional brand filenames; the required-file list was corrected to the migrated filenames before rerunning. |
| Clean `npm ci && npm test` in `poimen-docs` | EXECUTED-PASS | Zero dependencies/vulnerabilities; build, validation, and 2/2 site tests passed. |
| `npm run serve` plus HTTP probe | EXECUTED-PASS | `http://127.0.0.1:4173/` returned HTTP 200, HTML, the expected title, and a 522,667-byte document. |
| Desktop/mobile browser verification | EXECUTED-PASS | At 1440×900 and 390×844, assets loaded, 53 fragment links had targets, the mobile navigation opened, and no browser warnings/errors were reported. |
| Workflow/README/static checks | EXECUTED-PASS | Both workflow YAML files parsed; README TOC anchors and logo files resolved; no main-package docs scripts or current stale docs operations remained. |
| `git diff --check` in Poimen | EXECUTED-PASS | No whitespace errors; Git reported only line-ending conversion warnings. |

### UNAVAILABLE

- Remote `poimen-docs` creation, commits, pushes, GitHub Pages execution, and live-URL
  verification were not authorized for this local-preparation task. Deployment status is
  **PREPARED / NOT DEPLOYED**; no public URL was invented or linked.
- GitHub About mutation remained unavailable through installed authenticated tooling.
  Description/topics are prepared, while homepage must remain unset until the live docs
  HTTPS URL is verified.

### DEFERRED

- A custom documentation domain and multi-version documentation are deferred. The beta site
  uses host-portable relative assets and stable root fragments, without `/dev/`, branch, or
  generated-JSON URLs.
- Maintainers must review and commit each repository separately, create the public
  `poimen-docs` remote, push its `main` branch, select GitHub Actions as the Pages source,
  verify deployment, then add the verified URL to README and GitHub About.
- No commit, push, merge, npm publish, release, deployment, remote creation, or credential
  write was performed.

---

## Audit 2026-09-01 - capability-driven lifecycle integration resolution (D-068)

### Current state and conflicts found

- The framework-source checkout began clean on `dev`; it has no generated
  `.poimen-project/project.yaml`, matching the prior audit. Repository contracts and
  executable sources were inspected instead.
- The built-in catalog was already capability-oriented and agent-native ownership was
  established by D-028, but normal connection writes used provider IDs as connection IDs.
  The active worker resolver still depended on the separate capability-keyed
  `project.capabilities` / `local.integrations.bindings` model, transport, native tool
  mappings, and fingerprints. `mcp_discovery` and MCP-centric prompts remained prominent.
- D-021's prohibition on Setup integration configuration conflicted with the human's new
  intent-only Setup requirement; D-068 refines it. D-040's Poimen-owned transport/tool
  binding conflicted with agent-owned access selection; D-068 supersedes only that portion.
  D-028's agent-native ownership remains authoritative and is strengthened.

### Implemented and superseded

- Added one neutral capability discovery/resolution engine with task-signal discovery,
  deterministic precedence, multiple logical connections per provider/capability,
  project/per-agent preferences, per-agent readiness, explicit ambiguity/fallback,
  phase-frozen resolution, and evidence-required usage.
- Canonical new project writes use `integrations.connections` with explicit `provider` plus
  `integrations.capability_preferences`. Canonical local writes use connection-keyed
  `integration_readiness`; empty `mcp_discovery` and capability-keyed `integrations` blocks
  are no longer generated. Task templates use `capability_context` requests, resolution,
  and usage. Legacy task `capabilities` remains schema-readable.
- Provider-keyed selection is retained as a compatibility wrapper for existing CLI inputs,
  but its output is canonical and records provider separately. Disable/remove change only
  Poimen intent/readiness and never native configuration.
- Legacy capability, local binding, and MCP-discovery records remain compatibility-readable
  and are preserved as migration evidence. Confirmed migration no longer erases its source
  blocks. Ambiguous identity/classification and uncertain readiness remain manual/pending;
  no inferred state becomes verified.
- Updated setup/config UI language, lifecycle/context/worker/adapter contracts, schemas,
  templates, guardrails, migration guidance, README/contributor boundary, all delivery-phase
  workflows, Human Review external-context presentation, built-in catalog terminology and
  affinities, D-068, and related architecture documentation.
- Old MCP discovery/parser code, adapter-native MCP compatibility metadata, capability-keyed
  resolver code, and binding schemas remain only because existing projects and historical
  worker envelopes still require read/migration compatibility. They are not the canonical
  lifecycle contract and receive no default new config writes.

### Validation evidence

| Check | Result | Evidence |
|---|---|---|
| Initial `npm test` | EXECUTED-FAIL | The intentional schema/write transition exposed legacy fixture assumptions, generated-validator staleness, and local-config reconciliation that recreated obsolete empty blocks. These were corrected before final validation. |
| Focused capability-resolution tests | EXECUTED-PASS | 20/20 tests passed for discovery, precedence, ambiguity, multi-provider/multi-agent behavior, fallback, frozen resolution, and usage evidence. |
| Focused config/schema/integration tests | EXECUTED-PASS | Canonical writes, legacy compatibility, template validation, migration preservation, and idempotency passed after correction. |
| Final `npm test` | EXECUTED-PASS | 667/667 tests passed across 102 suites. |
| `npm run test:package` | EXECUTED-PASS | Packed tarball installed cache-first; runtime dependencies resolved; workspace-member validation and isolated dry-run passed. |
| Post-change guardrail catalog tests | EXECUTED-PASS | 10/10 tests passed after capability/operation/connection policy wording changed. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git reported only line-ending conversion warnings. |

### Limits and remaining risks

- No real external provider account, MCP, CLI, API, plugin, OAuth flow, or credential was
  invoked. Native-agent capability access, readiness reporting, scoped isolation, and
  provider replacement behavior remain unverified at product runtime.
- Legacy MCP discovery and capability-binding implementation remains as compatibility code;
  a later cleanup requires migration adoption evidence and separate human approval.
- The canonical resolver is an executable library and generated governance contract; Poimen
  still has no central lifecycle orchestration runtime, so native workflow compliance remains
  contract-driven rather than universally platform-enforced.
- Documentation impact is **YES**. D-067 places the public site in the separate
  `poimen-docs` repository; that sibling was not read, scanned, or modified. Its capability,
  integration, configuration, migration, lifecycle, and troubleshooting pages require a
  separately reviewed update.
- No commit, push, merge, publication, deployment, native integration mutation, or secret
  write was performed.

---

## Audit 2026-09-01 — D-068 remediation after independent review

### Corrections to the earlier 2026-09-01 audit

- The earlier statement that canonical writes had explicit provider identity overstated the
  reachable behavior: both Setup and focused add keyed the connection by provider and copied
  that key into `provider`, so a second same-provider connection could not be created. The
  remediated write paths collect/accept a distinct connection ID and display name, preserve
  the real catalog provider, reject invalid/duplicate IDs before writes, and have executed
  two-Atlassian write-path coverage.
- The earlier statement that `mcp_discovery` received no new writes was false for
  `composeDiscoveredMcpSelection`. That composer now writes only canonical connection intent
  and conservative `integration_readiness`; legacy source blocks are preserved, not extended.
- The earlier 20/20 resolver evidence used hand-built fixtures. It did not exercise a user
  write path, and therefore did not prove multi-connection creation. The remediation adds
  focused Setup/resource/composer coverage rather than reusing that claim.
- `src/integrations/capability-resolution.ts` has no product-source import. It is a tested
  reference library for the approved workflow contracts; lifecycle enforcement is
  contract-driven only. The task-manifest validator now independently enforces evidence usage
  against the frozen resolution.
- `previewLegacyIntegrationMigration` and `composeLegacyIntegrationMigration` still have no
  CLI caller. They are non-destructive tested composers, not an available migration journey;
  onboarding documentation now says so plainly.

### Remediation implemented

- Named ineligible candidates are terminal at every configured precedence and report the
  requested connection plus disabled, agent restriction, readiness, unsupported readiness,
  or capability-advertisement reason. Operation permissions and activation now participate in
  eligibility; manual-only connections require explicit source/task override; approval-required
  operations are surfaced on resolved results; disabled governance cannot supply fallback.
- Discovery separates work-item keys from URL matching, bounds configurable patterns, caches
  anchored source rules, consumes catalog phase affinity with task/artifact/plan/risk signals,
  and covers cloud, observability, documentation, source control, design, and browser signals
  without a testing-only phase map. The verification table is explicitly illustrative.
- Connection add no longer creates capability preferences. Removal prunes default and per-agent
  references while disable preserves them. Setup filters the `Other` sentinel and writes no
  custom connection. Project-only custom classification, preference editing, provider
  replacement, and the full legacy capability migration CLI are explicitly marked planned.
- `configured` remains distinct from `verified` across type, schema, template, and governance
  vocabulary. Project connection schema now requires provider, capabilities, activation, and
  classification source. Source-rule patterns are schema-bounded.
- New manifests carry `capability_context`; it remains schema-optional only for pre-D-068
  compatibility. When usage exists, semantic validation requires a non-empty agent/frozen time,
  a resolution key for the capability, and an exact connection match. Frozen contexts and
  post-usage contexts are recursively immutable.

### Residual MCP surface classification

- `src/integrations/discovery.ts`: legacy, test-only import; retained for bounded read
  compatibility.
- `composeMcpProjectAction` / `composeMcpPolicyEdit`: legacy duplicate composers, test-only;
  retained and marked deprecated. Canonical mutations use provider-intent actions.
- Adapter `mcp_discovery` blocks: marked legacy read-only compatibility metadata. They may
  describe an agent-specific mechanism but are not the forward integration model.
- CLI configuration handoff now says agent-owned native access mechanism, not Poimen-owned MCP.
  Legacy schema shapes remain readable and are not removed without migration-adoption evidence
  and separate human approval.

### Executed evidence

| Check | Result | Evidence |
|---|---|---|
| Resolver regressions before fixes | EXECUTED-FAIL | 17/35 tests failed across catalog-affinity discovery, false-positive keys, ineligible named precedence, permissions/activation, fallback isolation, and deep freeze. |
| Manifest semantic regression before fix | EXECUTED-FAIL | The invalid empty-resolution/mismatched-connection/empty-agent cases validated before the semantic check. |
| Focused configuration/resource/validation suites after fixes | EXECUTED-PASS | 56/56 tests passed across 10 suites. |
| Final `npm test` | EXECUTED-PASS | 688/688 tests passed across 103 suites; pretest TypeScript build passed. |
| `npm run test:package` | EXECUTED-PASS | Packed tarball installed cache-first; runtime dependencies resolved; workspace-member validation and isolated dry-run passed. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git emitted line-ending conversion warnings only. |
| Native Claude/Codex/provider access | NOT VERIFIABLE LOCALLY | No native agent runtime, Figma, Jira, AWS, OAuth, credential, or external-provider behavior was executed. |

No commit, push, merge, publish, deployment, credential write, native agent configuration
mutation, or sibling-repository access was performed.

### Second-pass compatibility corrections

- Read-time reconciliation now backfills pre-D-068 provider-keyed connections with the
  connection key as `provider` and catalog capabilities when the provider is known. Unknown
  providers retain an empty capability set and surface pending human classification; explicit
  provider values and classification evidence are not replaced or invented. The normalization
  is idempotent and is applied before validation and resource mutations persist the document.
- Work-item discovery excludes uppercase and lowercase technical identifiers such as UTF-8,
  SHA-256, ISO-8601, RFC-7231, AES-256, and HTTP-2 while retaining genuine keys such as
  IGNITE-123. Inferred source-control text obeys catalog phase affinity. An explicit recognized
  source URL or key is direct source evidence and therefore overrides phase affinity.
- Legacy migration is partial: classified entries compose canonical connection/readiness state,
  unclassified entries are returned as pending manual classification, and the legacy blocks are
  preserved. The legacy discovery module deprecation notice is now a module-header JSDoc.

#### Second-pass executed evidence

| Check | Result | Evidence |
|---|---|---|
| Focused regressions before fixes | EXECUTED-FAIL | Capability discovery produced 7 expected failures (six uppercase technical-token false positives and one missing source-control signal); resource/configuration coverage also failed on the absent legacy backfill export and an unclassified migration entry that aborted composition. |
| Focused regressions after fixes | EXECUTED-PASS | 76/76 tests passed across the capability discovery/resolution/evidence, resource-management, and integration-configuration suites. |
| Final `npm test` | EXECUTED-PASS | 700/700 tests passed across 103 suites; the pretest TypeScript build passed. |
| `npm run test:package` | EXECUTED-PASS | Packed tarball installed cache-first; runtime dependencies resolved; workspace-member validation and isolated dry-run passed. |
| Native Claude/Codex/provider access | NOT VERIFIABLE LOCALLY | No native agent runtime, provider account, OAuth flow, credential, or external integration was invoked. |

The second pass performed no commit, push, merge, publish, deployment, credential write,
native-agent configuration mutation, or sibling-repository access.

---

## Audit 2026-09-14 — durable automated testing and normalized local reporting (D-072)

### Facts discovered

- This source checkout remained clean at task start but, as already recorded by D-065
  through D-067, contains no `.poimen-project/project.yaml`. Accepted decisions, this latest
  source audit, executable sources, and canonical `framework/` contracts were used as local
  authority.
- Poimen already provided the canonical evidence vocabulary, raw/curated evidence split,
  mandatory `evidence-runner`, generic `integration-agent`, browser-testing capability,
  Playwright provider, failure triager, blast-radius governance, test reviewer, and
  independent reviewer-last policy.
- Testing still allowed test-code writes and did not require reconciliation of Plan test
  decisions, Implementation test diff, and native execution. Browser evidence did not
  explicitly distinguish Playwright Test from Playwright MCP. No normalized testing-result
  schema or deterministic local dashboard renderer existed.
- The lifecycle table, workflow catalog, and D-070/D-071 define Testing as phase 7 and
  Review as phase 8. The two workflow files/templates contained stale 6/7 labels; the
  higher-authority lifecycle/catalog/accepted decisions won.

### Implemented and inspected

- D-072 and `governance/automated-test-lifecycle.md` define technology-neutral durable-test
  ownership: Requirements expected behavior, Analysis infrastructure/coverage discovery,
  Plan `add | update | remove | none` decisions, Implementation test artifacts, Testing
  native execution/evaluation, and Review traceability/integrity.
- Existing browser-testing and Playwright provider contracts were upgraded in place.
  Playwright remains an optional provider, MCP observation is supplemental, and only the
  project-native Playwright Test command proves spec execution.
- Testing now has no application/durable-test write authority. It reconciles missing
  coverage back to Implementation, executes native runners through `evidence-runner`,
  diagnoses without remediation, invokes integrations only for distinct matrix evidence,
  maps blast radius to regression evidence, and emits curated plus local normalized/report
  artifacts.
- `schemas/testing-report.schema.json` is strict and rejects unknown fields/statuses.
  `reporting/render-testing-report.mjs` validates schema/semantic invariants before
  deterministic rendering, separates native and integration sources, renders every test
  case/status individually, HTML-escapes untrusted values, embeds no remote assets/raw
  logs, and uses Poimen's restrained gold/dark visual language.
- Runtime inventory, template, package smoke coverage, roles/workers, lifecycle templates,
  review integrity, README, and contributor guidance were updated without adding a second
  browser system or provider-specific lifecycle worker.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| Initial `npm run build` | EXECUTED-PASS | TypeScript emitted without diagnostics. |
| `node --check framework/reporting/render-testing-report.mjs` | EXECUTED-PASS | Renderer syntax accepted; repeated after semantic hardening. |
| Initial focused `npm test -- ...` | EXECUTED-FAIL | New test sources did not compile because regex literals were over-escaped during Windows patching; no tests executed. Assertions were corrected without changing product behavior. |
| First executing focused `npm test -- ...` | EXECUTED-FAIL | 71/74 passed; three new assertion defects expected exact Markdown delimiters or an enum value in Ajv's summarized error. Assertions were corrected to test semantic invariants. |
| Second executing focused `npm test -- ...` | EXECUTED-FAIL | 73/74 passed; one remaining new prose assertion was too exact around Markdown code delimiters. The assertion was made semantic/whitespace-tolerant. |
| Final focused testing/report suites | EXECUTED-PASS | 8/8 tests passed, including strict schema rejection, deterministic HTML, XSS escaping, distinct evidence statuses/sources, semantic diagnosis rules, and execution of the materialized runtime renderer. |
| Final `npm test` | EXECUTED-PASS | 722/722 tests passed across 108 suites; the pretest TypeScript build passed. |
| Final `npm run test:package` | EXECUTED-PASS | Packed tarball installed cache-first; schema/template/governance/renderer assets materialized; workspace-member validation and isolated dry-run passed. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git reported only expected LF-to-CRLF conversion warnings. |
| Documentation generation/validation | UNAVAILABLE | D-067 moved public documentation build/validation to the separate `poimen-docs` project; this repository defines no `docs:*` package command, and sibling-repository access was outside scope. |
| Native browser/provider execution | UNAVAILABLE | No adopting application, browser target, provider account, credentials, or approved browser matrix existed in this framework-source task. Contract behavior and local renderer execution were tested; no MCP/native browser PASS is claimed. |

No commit, push, merge, publish, deployment, credential write, production execution, or
sibling-repository access was performed.

---

## Audit 2026-09-14 — workspace knowledge and reviewer command ownership (D-073)

### Facts discovered and scope resolution

- The CLI checkout was clean at task start. As recorded in earlier audits, the required
  `.poimen-project/project.yaml` is absent from this source repository, so accepted
  decisions, current framework contracts, catalogs, source, and tests were used as local
  authority.
- The active knowledge predecessor was the logical workflow `init`, not a literal
  `workspace-init` workflow. It already owned repository/workspace knowledge establishment.
- The Review lifecycle used logical ID and contract `review`/`review.md`, while generated
  native commands already used `reviewer`. The Review task artifact `review.md` and manifest
  state `phases.ai_review` are separate lifecycle data and remain unchanged.
- `C:\Users\Work\Projects\poimen-docs` had no commits and its entire existing checkout was
  untracked. The human explicitly authorized carrying that state in place because the prior
  changes were required. This task changed its site source, structured data, public-site
  test, and regenerated ignored `dist/` output without deleting unrelated carried files.
- The docs project publishes generated `dist/index.html`; it defines no `docs/index.html`
  artifact or Flowkit-specific build step. The existing build/validation contract was
  followed rather than inventing a second output tree.

### Implemented and inspected

- Canonical workflow contracts, catalog identities, conformance/onboarding files, adapter
  descriptors, role and worker applicability, readiness/status handoffs, renderers, package
  checks, tests, and project documentation now use `workspace-knowledge` and `reviewer`.
- Default namespace rendering produces `/poimen-workspace-knowledge` and
  `/poimen-reviewer` for Claude Code and Gemini CLI, and `$poimen-workspace-knowledge` and
  `$poimen-reviewer` for Codex. Antigravity CLI and GitHub Copilot use the shared portable
  `.agents/skills/poimen-...` materialization. Custom namespace coverage verified the same
  forms with `acme`.
- Reviewer arguments are parsed once through a provider-neutral parser. Omission and
  `--reviewers full` are equivalent; `auto` and explicit comma-separated specialist IDs are
  preserved; duplicates, unknown IDs, mixed selection modes, malformed arguments, and
  selection combined with resume/cancel are rejected before routing. Required governance
  reviewers are retained, the independent reviewer runs last, and human review remains final.
- Normal configuration reconciliation removes only recognizable managed predecessor native
  files and old runtime contracts. Exact retired paths with drift become conflicts, foreign
  similarly named files are preserved, and repeated reconciliation is idempotent. No stored
  project-schema workflow ID required migration or a permanent alias.
- Public documentation source and embedded JSON now expose only the canonical workflow IDs,
  invocations, lifecycle identity, and reviewer-selection behavior. The docs build copied the
  synchronized source into `dist/` and validated that output.

### Terminology audit

- No active/public occurrence of `workspace-init` or `workspace-reviewer` remains in CLI
  source, framework contracts, design docs, README/AGENTS guidance, or docs source/output.
- The retired spellings remain only as historical explanation in D-073 and this audit.
- Literal `workflows/init.md`, `workflows/review.md`, and `workflow: init` strings remain only
  in bounded reconciliation code/tests because those exact prior managed paths and markers
  must be recognized safely. Conceptual Review labels, `review.md` task artifacts, and
  `phases.ai_review` lifecycle state are intentionally retained and are not workflow aliases.

### Executed validation

| Check | Result | Evidence |
|---|---|---|
| Initial `npm run build` | EXECUTED-FAIL | TypeScript rejected `flatMap` inference in the new retired-workflow cleanup planner; the return type was made explicit. |
| Final TypeScript build | EXECUTED-PASS | `npm test` pretest compiled the project without diagnostics. |
| Initial focused workflow suites | EXECUTED-FAIL | Worker phase IDs and one product assertion still referenced predecessor identities; they were corrected without changing behavior. |
| Final focused workflow/parser suites | EXECUTED-PASS | 30/30 tests passed across canonical rendering, all-adapter/custom-namespace materialization, reconciliation safety/idempotence, terminology, reviewer parsing, and product contracts. |
| First full `npm test` | EXECUTED-FAIL | 725/732 passed; two lifecycle fixtures and five role-selection callers still supplied the old logical review ID. |
| Corrected focused lifecycle/role suites | EXECUTED-PASS | 38/38 tests passed across four suites. |
| Final `npm test` | EXECUTED-PASS | 732/732 tests passed across 112 suites; the pretest TypeScript build passed. |
| Initial `npm run test:package` | EXECUTED-FAIL | The smoke script inspected the removed installed `workflows/init.md` path. |
| Final `npm run test:package` | EXECUTED-PASS | Packed tarball installed cache-first; runtime dependencies resolved; testing assets materialized; workspace-member validation and isolated dry-run passed. |
| `poimen-docs` `npm test` | EXECUTED-PASS | Build generated `dist/`; docs validation passed; 3/3 public-site tests passed. |
| Terminology scans | EXECUTED-PASS | Active CLI/docs surfaces contain neither retired compound spelling; only the historical records identified above remain. |
| `git diff --check` | EXECUTED-PASS | No whitespace errors; Git emitted line-ending conversion warnings only. |
| Native agent runtime invocation | NOT VERIFIABLE LOCALLY | Descriptor-driven materialization and rendering were executed for every adapter, but no installed Claude, Codex, Gemini, Antigravity, or GitHub Copilot native runtime command was invoked. |

No commit, push, merge, publish, deployment, credential write, production execution, or
remote Git action was performed.

## Capability-based runtime routing audit (2026-10-04)

Existing optional per-agent mappings, attestation UX and neutral worker catalog were reused. No legacy alternate configuration tier was found in bounded active source inspection. Core policy remains capability-based; V1 dispatch stays within the active Claude Code/Codex adapter. Configured native definition pin conflicts and unknown/substituted execution metadata block with work preserved. Model resolve/record and production context output distinguish preparation, attestation and actual observed execution.

Executed local evidence: TypeScript build passed, full CLI suite 801/801 passed, and docs build/validate/9 tests passed. Full/package final evidence is in the task record. Native Agent/spawn_agent parameter preparation and rendering were tested; live native model identity and remote CI were not observed. Official native precedence/version/full-ID/nesting limitations were inspected during Plan and remain explicit prerequisite checks. No generated native file or local suite is presented as proof of a hosted model execution.

Dedicated documentation remains in poimen-docs site/index.html and its standalone/embedded catalogs, copied to dist/index.html. No alternative documentation output was introduced. Changed project knowledge is draft; human knowledge approval remains separate.
