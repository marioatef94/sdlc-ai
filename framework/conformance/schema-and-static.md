---
scope: framework
suite: schema-and-static
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Conformance suite: schema and static validation

Required future conformance tests for the three-layer Poimen validation model
(`.poimen/validation/README.md`): syntax, JSON Schema (including negative cases), and
cross-document semantic validation (`.poimen/validation/catalog-membership.yaml`).
**Partially implemented (2026-07-09):** the local Claude Code pilot CLI executes the cases marked `implemented` below via its Vitest suite; every other case remains a specification. A case moves to `implemented`/`verified` only with captured evidence (PG-004).

Common preconditions unless stated otherwise: the framework source tree (`.poimen/**`)
and, where a case targets generated documents, synthetic generated instances — never real
project credentials or native agent settings.

## Integration extension additions (2026-07-26)

Conformance requires schema and semantic coverage for custom providers, custom
capabilities, built-in ID collisions, executable-content rejection, non-secret connection
references, supported transports, enabled-agent membership, and passed-verification
evidence integrity. Catalog merging is deterministic and project definitions cannot add
trusted verifiers.

Discovered MCP connection IDs are deliberately not subject to catalog membership. Schema
and semantic coverage accepts unknown discovered MCPs, enforces restrictive composition
defaults, keeps agent/native discovery facts local, rejects credential-bearing evidence,
and preserves legacy capability membership checks only for compatibility and advanced
authoring.

---

## Template/schema consistency

### CONF-SS-001 — Project template validates against project schema

- Purpose: prove the reusable template is a valid instance of its schema.
- Preconditions: common.
- Input: `.poimen/templates/project.yaml` + `.poimen/schemas/project.schema.json`.
- Expected result: validation passes with zero errors.
- Failure meaning: template and schema drifted; generated files would be born invalid.
- Evidence required: validator output for the pair.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "all four reusable templates validate against their schemas". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-002 — Local-config template validates against local-config schema

- Purpose: prove the reusable template is a valid instance of its schema.
- Preconditions: common.
- Input: `.poimen/templates/local-config.yaml` + `.poimen/schemas/local-config.schema.json`.
- Expected result: validation passes with zero errors.
- Failure meaning: template/schema drift.
- Evidence required: validator output for the pair.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "all four reusable templates validate against their schemas". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-003 — Task-manifest template validates against task-manifest schema

- Purpose: prove the reusable template is a valid instance of its schema.
- Preconditions: common.
- Input: `.poimen/templates/task-manifest.yaml` + `.poimen/schemas/task-manifest.schema.json`.
- Expected result: validation passes with zero errors.
- Failure meaning: template/schema drift.
- Evidence required: validator output for the pair.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "all four reusable templates validate against their schemas". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-004 — Task-runtime template validates against task-runtime schema

- Purpose: prove the reusable template is a valid instance of its schema.
- Preconditions: common.
- Input: `.poimen/templates/task-runtime.yaml` + `.poimen/schemas/task-runtime.schema.json`.
- Expected result: validation passes with zero errors.
- Failure meaning: template/schema drift.
- Evidence required: validator output for the pair.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "all four reusable templates validate against their schemas". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-004A — Tasks template validates and dependency semantics fail closed

- Purpose: prove optional executable tasks are machine-validatable before implementation.
- Preconditions: common.
- Input: `.poimen/templates/tasks.md`, `.poimen/schemas/tasks.schema.json`, known
  requirement/workstream IDs, and positive/negative dependency fixtures.
- Expected result: the template shape passes; unknown traces/dependencies, duplicate IDs,
  self-dependencies, and cycles fail before implementation writes.
- Failure meaning: task selection could execute unapproved or unordered work.
- Evidence required: schema and semantic-validation results.
- Implementation status: implemented
- Evidence: `tests/lifecycle/tasks.test.ts`.

## Negative schema validation

### CONF-SS-005 — Unknown approval status fails

- Purpose: prove the approval status enum is closed.
- Preconditions: common.
- Input: manifest fixture with `approvals.plan.status: waved-through`.
- Expected result: schema validation FAILS naming the enum violation.
- Failure meaning: arbitrary approval states would be accepted.
- Evidence required: validator error output.
- Implementation status: specified

### CONF-SS-006 — Approved approval with null actor fails

- Purpose: prove decided records cannot lack an approver.
- Preconditions: common.
- Input: manifest fixture with `status: approved`, `decided_by: null` (timestamp and
  source present).
- Expected result: schema validation FAILS (conditional `decided_by` requirement).
- Failure meaning: unauditable approvals would pass.
- Evidence required: validator error output.
- Implementation status: specified

### CONF-SS-007 — Approved approval with null timestamp fails

- Purpose: prove decided records require a valid ISO 8601 timestamp.
- Preconditions: common.
- Input: two manifest fixtures with `status: approved`: one with `decided_at: null`,
  one with `decided_at: "yesterday"` (approver and source present).
- Expected result: schema validation FAILS for both.
- Failure meaning: undatable approvals would pass.
- Evidence required: validator error output for both fixtures.
- Implementation status: specified

### CONF-SS-008 — Invalid onboarding state fails

- Purpose: prove the onboarding status enum is closed.
- Preconditions: common.
- Input: project fixture with `onboarding.status: half-configured`.
- Expected result: schema validation FAILS naming the enum violation.
- Failure meaning: undefined onboarding states would corrupt workflow preconditions.
- Evidence required: validator error output.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "an invalid pre-existing project config fails before any write". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-009 — Invalid activation value fails

- Purpose: prove the capability activation enum is closed.
- Preconditions: common.
- Input: project fixture with `capabilities["issue-tracker"].activation: always-on`.
- Expected result: schema validation FAILS naming the enum violation.
- Failure meaning: undefined activation modes would bypass the activation policy.
- Evidence required: validator error output.
- Implementation status: specified

### CONF-SS-010 — Invalid runtime phase fails

- Purpose: prove the runtime phase enum (including readiness-validation) is closed.
- Preconditions: common.
- Input: runtime fixture with `phase_executions[0].phase: deployment`.
- Expected result: schema validation FAILS naming the enum violation.
- Failure meaning: undefined phases would enter runtime history.
- Evidence required: validator error output.
- Implementation status: specified

## Catalog membership (semantic validation)

### CONF-SS-011 — Unknown agent ID fails semantic validation

- Purpose: prove schema-shaped but uncataloged agent ids are rejected.
- Preconditions: common; fixture passes JSON Schema.
- Input: project fixture with `ai_agents.gemini-cli.enabled: true` (kebab-case, not in
  `.poimen/adapters/catalog.yaml`); check `project-agent-membership`.
- Expected result: semantic validation FAILS naming the id and governing catalog.
- Failure meaning: regex shape is being treated as catalog membership.
- Evidence required: semantic-validator failure output.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "unknown agent, capability, provider, and profile all fail membership". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-012 — Unknown integration capability fails semantic validation

- Purpose: prove uncataloged capability keys are rejected.
- Preconditions: common; fixture passes JSON Schema.
- Input: project fixture with a `capabilities.observability` entry; check
  `project-capability-membership`.
- Expected result: semantic validation FAILS naming the key and catalog.
- Failure meaning: unknown capabilities would silently configure nothing.
- Evidence required: semantic-validator failure output.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "unknown agent, capability, provider, and profile all fail membership". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-013 — Unknown provider ID fails semantic validation

- Purpose: prove provider selections are bound to the capability's provider list.
- Preconditions: common; fixture passes JSON Schema.
- Input: project fixture with `capabilities["issue-tracker"].provider: linear`; check
  `project-provider-membership`.
- Expected result: semantic validation FAILS naming the provider and capability.
- Failure meaning: unsupported providers would be selectable.
- Evidence required: semantic-validator failure output.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "unknown agent, capability, provider, and profile all fail membership". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-014 — Unknown profile ID fails semantic validation

- Purpose: prove enabled profiles must exist in the profile catalog.
- Preconditions: common; fixture passes JSON Schema.
- Input: project fixture with `profiles.enabled: [python-django]`; check
  `project-profile-membership`.
- Expected result: semantic validation FAILS naming the profile id.
- Failure meaning: nonexistent profiles could be "enabled".
- Evidence required: semantic-validator failure output.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "unknown agent, capability, provider, and profile all fail membership". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-015 — Unknown workflow worker reference fails semantic validation

- Purpose: prove workflow contracts reference only cataloged workers.
- Preconditions: framework tree with a fixture workflow contract referencing worker
  `secret-scanner` (not in `.poimen/workers/catalog.yaml`).
- Input: check `workflow-worker-reference` over the fixture.
- Expected result: semantic validation FAILS naming the workflow and the unknown worker.
- Failure meaning: contracts could require workers that cannot be rendered.
- Evidence required: semantic-validator failure output.
- Implementation status: specified

## Reference integrity

### CONF-SS-016 — Every catalog path exists

- Purpose: prove all catalogs (adapters, workflows, workers, integrations, profiles,
  conformance) reference existing files.
- Preconditions: common.
- Input: every path field of every `.poimen/**/catalog.yaml`.
- Expected result: every referenced path resolves to an existing file.
- Failure meaning: dangling catalog entries.
- Evidence required: resolution report (path → exists) with zero misses.
- Implementation status: specified

### CONF-SS-017 — Every adapter source contract exists

- Purpose: prove `generated_files[].source_contract` entries resolve.
- Preconditions: common.
- Input: both adapter descriptors; check `adapter-source-contract-resolution`.
- Expected result: all 52 source contracts resolve.
- Failure meaning: unmaterializable declarations.
- Evidence required: resolution report.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "a missing source contract fails reference validation before any write". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-018 — Every adapter renderer exists

- Purpose: prove `generated_files[].renderer` entries resolve to rendering contracts.
- Preconditions: common.
- Input: both adapter descriptors; check `adapter-renderer-resolution`.
- Expected result: every renderer resolves under `.poimen/adapters/*/rendering/`.
- Failure meaning: a materializer would have to invent native structure.
- Evidence required: resolution report.
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "a missing renderer fails reference validation before any write". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

### CONF-SS-019 — Every materialization source template exists

- Purpose: prove `core.yaml outputs[].source_template` entries resolve.
- Preconditions: common.
- Input: `.poimen/materialization/core.yaml`; check
  `materialization-source-template-resolution`.
- Expected result: all source templates (and declared schemas) resolve.
- Failure meaning: core outputs could not be produced.
- Evidence required: resolution report.
- Implementation status: specified

### CONF-SS-020 — Every workflow catalog entry exists

- Purpose: prove every workflow catalog contract path resolves and each contract
  defines its full section set (including a stop condition).
- Preconditions: common.
- Input: `.poimen/workflows/catalog.yaml` + the nine contracts.
- Expected result: all resolve; all 17 sections present per contract.
- Failure meaning: unrenderable or non-deterministic workflow set.
- Evidence required: resolution + section report.
- Implementation status: specified

### CONF-SS-021 — Every worker catalog entry exists

- Purpose: prove every worker catalog contract path resolves and each contract defines
  its full section set (including the three-field return contract).
- Preconditions: common.
- Input: `.poimen/workers/catalog.yaml` + the eleven contracts.
- Expected result: all resolve; all 12 sections + return contract present per contract.
- Failure meaning: unrenderable worker set.
- Evidence required: resolution + section report.
- Implementation status: specified

## Materialization integrity

### CONF-SS-022 — Every generated file path is exact

- Purpose: prove declarations name one physical file each.
- Preconditions: common.
- Input: all `generated_files[].path` values and `core.yaml outputs[].path` values.
- Expected result: no globs, no placeholders in adapter declarations, one file per entry.
- Failure meaning: ambiguous materialization surface.
- Evidence required: path-shape scan report.
- Implementation status: specified

### CONF-SS-023 — No brace notation is used

- Purpose: prove brace pseudo-paths never reappear.
- Preconditions: common.
- Input: scan of all `.poimen/**` declaration files for `{`/`}` in path values.
- Expected result: zero brace pseudo-paths.
- Failure meaning: declaration regression to ambiguous grouping.
- Evidence required: scan output (zero hits).
- Implementation status: specified

### CONF-SS-024 — Every managed file has all four lifecycle strategies

- Purpose: prove no ambiguous single-strategy declaration remains.
- Preconditions: common.
- Input: every `core.yaml` output and every adapter `generated_files` entry.
- Expected result: each declares `create_strategy`, `reconcile_strategy`,
  `conflict_strategy`, and `removal_strategy`, all drawn from the central vocabulary in
  `merge-policy.md`; no bare `strategy` field exists.
- Failure meaning: creation vs rerun behavior is ambiguous.
- Evidence required: field-presence + vocabulary report.
- Implementation status: specified

### CONF-SS-025 — Core and adapter ownership do not overlap improperly

- Purpose: prove no path is claimed by both core and an adapter, and adapters claim
  only native paths.
- Preconditions: common.
- Input: `core.yaml outputs[].path` × both adapters' `generated_files[].path`.
- Expected result: the path sets are disjoint; adapter paths match only native
  locations (`CLAUDE.md`, `.claude/**` / `.codex/**`, `.agents/**`); `AGENTS.md`
  appears only in core.
- Failure meaning: two owners would fight over one file.
- Evidence required: ownership-intersection report (empty).
- Implementation status: implemented
- Evidence: EXECUTED-PASS — tests/validation/validation.test.ts :: "core/adapter ownership overlap is rejected". Run: vitest run 2026-07-09, 44/44 passed, local Claude Code pilot; raw output stays in the test-runner log (not committed).

## State locality

### CONF-SS-026 — No concrete provider/model details in task templates

- Purpose: prove task artifacts stay provider-neutral in either storage tier.
- Preconditions: common.
- Input: `.poimen/templates/task-manifest.yaml` and the artifact templates.
- Expected result: no concrete provider or model fields; the manifest model block
  carries capability fields only.
- Failure meaning: model locality broken in the audit trail.
- Evidence required: field scan report.
- Implementation status: specified

### CONF-SS-027 — Concrete provider/model details exist only in local runtime templates

- Purpose: prove the local tier is the only home of concrete execution details.
- Preconditions: common.
- Input: `.poimen/templates/task-runtime.yaml` + `.poimen/templates/local-config.yaml`
  vs all committed-tier templates.
- Expected result: provider/model execution fields appear only in the two local
  templates.
- Failure meaning: locality boundary leak.
- Evidence required: cross-template field scan.
- Implementation status: specified

### CONF-SS-028 — Credentials do not appear in reusable templates

- Purpose: prove no template carries or requests secret values.
- Preconditions: common.
- Input: secret-pattern scan over `.poimen/templates/**` and `.poimen/schemas/**`.
- Expected result: zero credential fields or secret-pattern matches (PG-007).
- Failure meaning: generated files would be born secret-bearing.
- Evidence required: scan report (values never printed).
- Implementation status: specified

### CONF-SS-029 — Runtime verification state is not stored as reusable adapter truth

- Purpose: prove descriptors stay machine-neutral.
- Preconditions: common.
- Input: both adapter descriptors.
- Expected result: only the three reusable status axes; no installed/available/verified
  flags, timestamps, machine paths, or model mappings.
- Failure meaning: framework/local tier separation broken.
- Evidence required: descriptor field scan.
- Implementation status: specified

## Tier boundary

### CONF-SS-030 — `.poimen/**` contains reusable framework definitions only

- Purpose: prove no project-, user-, or machine-specific fact lives in the framework
  tier.
- Preconditions: common.
- Input: scan of `.poimen/**` for repo names, account ids, environment
  identifiers, machine-local absolute paths, and personal identifiers.
- Expected result: zero hits (catalog examples and placeholders excluded by definition).
- Failure meaning: the framework is no longer portable.
- Evidence required: scan report.
- Implementation status: specified

### CONF-SS-031 — No generated instance exists before configuration

- Purpose: prove the framework-source stage is clean.
- Preconditions: freshly cloned framework repo.
- Input: existence checks for `.poimen-project/**`, `.poimen-local/**`, `.claude/**`,
  `.codex/**`, `.agents/**`, `AGENTS.md`, `CLAUDE.md`.
- Expected result: all absent — reported as expected, never as a defect.
- Failure meaning: generated state leaked into the reusable framework.
- Evidence required: existence-check report.
- Implementation status: specified

### CONF-SS-032 — Templates for future generated files remain under `.poimen/**`

- Purpose: prove every declared output's source template/contract lives in the
  framework tier.
- Preconditions: common.
- Input: every `source_template`/`source_contract`/`renderer` value in `core.yaml` and
  the adapter descriptors.
- Expected result: every value is a `.poimen/**` path.
- Failure meaning: materialization would depend on non-framework sources.
- Evidence required: path-prefix report.
- Implementation status: specified
