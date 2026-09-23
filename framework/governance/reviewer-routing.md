---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Reviewer routing

This is the authoritative, provider-neutral policy for selecting which reviewers run
during the Review phase. `framework/workflows/reviewer.md` references this policy instead of
reproducing its selection rules.

## Canonical entry point

`/{{commands.skill_prefix}}-reviewer` (Claude Code), `${{commands.skill_prefix}}-reviewer`
(Codex), and each adapter's equivalent native command, all resolving to the single Review
workflow contract (`{{paths.runtime}}/workflows/reviewer.md`, phase 8).

## Selection modes

```text
/poimen-reviewer
/poimen-reviewer --reviewers full
/poimen-reviewer --reviewers auto
/poimen-reviewer --reviewers code-reviewer,security-reviewer
```

**No `--reviewers` argument means `full`.** `/poimen-reviewer` and
`/poimen-reviewer --reviewers full` are semantically identical.

### `full` (default)

Run every built-in specialist reviewer applicable to the Review phase —
`code-reviewer`, `architecture-reviewer`, `security-reviewer`, `test-reviewer` — then
`independent-reviewer`. This is intentionally more expensive in context and time than
`auto`; running more reviewers does not itself make software safer, it broadens the
bounded expertise applied before the mandatory independent pass.

### `auto`

Select reviewers from actual evidence: changed surfaces, blast radius
(`governance/blast-radius.md`), selected guardrails, testing evidence, affected
contracts/repositories/services, and security sensitivity. Representative outcomes:

- Ordinary code change: `code-reviewer -> independent-reviewer -> human review`.
- Authentication change: `code-reviewer, security-reviewer -> independent-reviewer ->
  human review`.
- High-risk cross-repository/API change: `code-reviewer, architecture-reviewer,
  test-reviewer, security-reviewer (if applicable) -> independent-reviewer -> human
  review`.

### Explicit/custom selection

`--reviewers <id[,id...]>` is **additive**: it may add requested reviewers but may not
remove a reviewer this policy requires (see Mandatory rules). Unknown reviewer IDs are
rejected before Review starts, naming the invalid ID. Duplicate IDs, repeated
`--reviewers`, empty IDs, mixed `full`/`auto` plus specialist IDs, and selection combined
with `--resume` or `--cancel` are rejected deterministically before review work or mutation
starts. The provider-neutral parser is `src/lifecycle/reviewer-selection.ts`; adapters do
not implement selection parsing.

## Mandatory rules

- `independent-reviewer` is always included, always runs **last**, and cannot be disabled
  by any argument or selection mode.
- High or critical blast radius (`governance/blast-radius.md`) requires
  `architecture-reviewer` and `test-reviewer`.
- A security-sensitive changed surface (per `framework/roles/security-reviewer.md`'s
  activation conditions, or an active `integrations-and-security` guardrail) requires
  `security-reviewer`.
- `auto` selection for material application/source-code change requires `code-reviewer`.
- An explicit selection that omits a reviewer required by the rules above is expanded to
  include it; explicit selection can only add coverage, never remove governance-required
  coverage.

## Execution order

```text
resolve reviewer selection
        v
add governance-mandatory reviewers
        v
build bounded reviewer contexts
        v
run specialist reviewers
        v
persist specialist findings
        v
run independent-reviewer LAST
        v
produce review.md
        v
human review
```

If the native coding agent supports safe independent parallel worker execution, specialist
reviewers may run in parallel with each other (all are `parallelism: independent-read` in
`framework/workers/catalog.yaml`); otherwise run them sequentially. Never claim isolation or
parallelism the adapter cannot actually provide (`adapter_support.*.runtime_verified` stays
honest).

`independent-reviewer` receives: the diff, relevant lifecycle artifacts, the blast-radius
assessment, testing evidence, and every specialist reviewer's persisted artifact/finding
set — while preserving fresh/independent-context semantics where the adapter supports it
(`framework/workers/independent-reviewer.md`).

## Reviewer context boundaries

Do not give every specialist the complete task/repository context automatically. Build the
smallest trustworthy envelope per `governance/worker-envelope.md`:

- `code-reviewer` — the relevant diff, requirements/plan sections needed to validate
  behavior, and affected code/test context.
- `architecture-reviewer` — architecture/contracts/repositories/services, the relevant
  plan, and changed infrastructure/data boundaries.
- `security-reviewer` — the security-sensitive diff, applicable guardrails, and
  trust/auth/permissions context.
- `test-reviewer` — acceptance criteria, the test plan, executed evidence, and changed
  behavior/blast radius.

## Reviewer artifacts

```text
<task>/
  review.md
  reviewers/
    code-reviewer.md
    architecture-reviewer.md
    security-reviewer.md
    test-reviewer.md
```

Adapt the task-root prefix to the runtime manifest's `paths.tasks`. Each specialist
artifact (`framework/templates/reviewer-finding.md`) records: reviewer id, selection
reason, bounded scope reviewed, evidence consulted, findings, severity/location,
limitations, unavailable evidence, and status.

Selection-reason vocabulary: `default-full | full | auto | mandatory | explicit`.

Status vocabulary: `PASS | WARN | BLOCKED | UNAVAILABLE` (matching the existing worker
return-contract vocabulary used throughout `framework/workers/catalog.yaml`).

## Failure behavior

- **Mandatory reviewer unavailable** (governance-required, not explicitly requested): the
  Review result becomes `BLOCKED`, or explicitly human-required per
  `governance/automatic-execution.md`. Never silently omitted.
- **Explicitly requested reviewer unavailable**: stop and report which reviewer is
  unavailable. Never silently downgrade to a partial review.
- **Default/full reviewer unavailable**: never silently convert `full` into a partial
  review; report the unavailable reviewer by name.
- **Conflicting reviewer findings**: preserve both findings verbatim. Never silently choose
  one. `independent-reviewer` evaluates the disagreement and exposes unresolved judgment to
  the human in `review.md`.

## Reviewer matrix (phase participation)

| Phase | Specialist behavior |
|---|---|
| Requirements | No final-review specialists. Capture obvious impact/no-regression signals. |
| Analysis | Blast radius classified. `security-reviewer` may activate for security-sensitive scope. |
| Clarification | Resolve material unknowns affecting scope/contracts/data/security/risk. |
| Plan | Confirm blast radius, rollback, testing strategy, and required reviewer coverage. `security-reviewer` may participate. Readiness validation remains independent. |
| Implementation | `security-reviewer` may assist where applicable. Material scope expansion returns to Plan. |
| Testing | Evidence must match actual blast radius. `security-reviewer` may participate where relevant. |
| Review | Route `code-reviewer`, `architecture-reviewer`, `security-reviewer`, `test-reviewer` per this policy. `independent-reviewer` runs last. |
| Human Review | Human is final authority. |
