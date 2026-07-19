# Poimen Source Audit

Append-only record of **implementation evidence**. Contains no architecture proposals and
duplicates no architecture specification. Each audit is a dated, immutable section; later
audits are appended below, never overwriting earlier ones.

## Historical audits

**No source audit existed before this audit. No historical audit was fabricated.**

---

## Audit 2026-07-18 — current repository

Repository: `sdlc-ai` (branch `dev`, single commit `e535da8 init`), package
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
- `tests/init/init.test.ts` and all other files passed in both full runs.
- Honest net: build passes; every test passes when the Windows rename flake does not occur;
  no test is claimed to prove more than it asserts.

### Capabilities

| Capability | Classification | Evidence |
|---|---|---|
| `poimen config` | Implemented and tested | `src/commands/config-command.ts`, `src/cli.ts:41-53`; `tests/config/config.test.ts` (20/20 isolated) |
| `poimen init` | Implemented and tested | `src/commands/init-command.ts`, `src/cli.ts:55-64`; `tests/init/init.test.ts` |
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
| Semantic / reference validation (layer 3) | Implemented and tested | `src/validation/semantic-validator.ts`, `reference-validator.ts`; `tests/validation/validation.test.ts`, `tests/init/init.test.ts:174-198` |
| Profiles (aws-typescript-cdk) | Implemented and tested (recommendation only) | `src/discovery/profile-detection.ts`; `tests/init/init.test.ts:88-109` |
| Roles | Materialized (documented) | `framework/roles/*.md`; snapshot-copied per `tests/namespace/namespace.test.ts:278-279` |
| Guardrails (catalog load / hash / resolve) | Implemented and tested | `src/guardrails/catalog.ts`; `tests/guardrails/catalog.test.ts` |
| Guardrail selection/injection pipeline (Effective Guardrail Set) | Documented only | `framework/guardrails/selection.md`, `injection.md`; deferred to future runtime engine (`catalog.ts:14-16`) |
| Workflows | Documented only (contracts + generated instructions) | `framework/workflows/*.md`; no central orchestration runtime |
| Generated skills / commands | Materialized (guidance-only, manual invocation) | adapter renderers `src/rendering/*`; `tests/config/config.test.ts` |
| Current two-state knowledge model (draft/approved + stale/contradicted) | Implemented and tested | `src/rendering/knowledge-renderer.ts`, `reference-validator.ts`; `tests/init/init.test.ts` |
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
