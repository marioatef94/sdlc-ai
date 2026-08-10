# Current Source Audit

**Archive reviewed:** `.konovo (2).zip`  
**Included scope:** `.konovo/**` only  
**Files reviewed:** 43  
**Approximate source size:** 2,626 lines

## Verdict

```yaml
audit:
  architecture_direction: strong
  reusable_core: mostly_consistent
  yaml_syntax: parses
  semantic_validation: failed_on_task_manifest
  public_framework_boundary: needs_focused_correction
  full_runtime_validation: unavailable_from_this_archive
  recommendation: correct_before_public-repo-packaging
```

## Accepted decisions added after this audit

The following decisions supersede conflicting command or terminology content in this
snapshot:

- `repo` replaces the former long-form term everywhere, with no compatibility support.
- The only end-user CLI configuration commands are `poimen setup` and `poimen config`.
- Repo knowledge work runs through the native Poimen init skill using a registered repo
  ID or `--here`.
- The selection-precedence concept is removed.
- GitHub Spec Kit is the primary reference for CLI onboarding and public documentation
  UX.

This audit remains evidence about the reviewed archive; it is not evidence that these
later decisions have been implemented or tested.

## 2026-07-24 implementation update

The current source migration now:

- Registers only `setup` and `config` as public CLI commands.
- Uses repo terminology in project-owned source, schemas, templates, roles, tests, and docs.
- Stores multiple enabled-agent facts without any agent-selection-precedence field.
- Renders repo, agent, workspace, mutation, validation, and native-handoff data through
  shared table components.
- Hands semantic initialization to adapter-native skills using `repo --id` or `--here`,
  with separate confirmation gates before analysis and writes.

Executed validation evidence belongs to the implementation report; this source-audit update
does not promote proposed or inspected checks to executed status.

## What is strong

- Clear lifecycle with explicit human phase transitions
- Separate context, evidence, model-routing, and lifecycle governance
- Dedicated universal guardrail catalog
- Separate roles and technology profiles
- Provider-neutral capabilities with provider-specific mappings
- Agent-adapter contract for Claude Code and Codex
- Config/init onboarding design
- Framework/project/local directory tiers
- Context-saving and artifact-first communication
- Independent AI review before human review
- Honest evidence vocabulary
- Brownfield and cross-repo concerns are first-class

## Critical issue 1 — `task-manifest.yaml` has broken nesting

The file parses as YAML, but indentation is missing. For example:

```yaml
task:
id: ""
title: ""
```

This produces `task: null`, with `id` and `title` as unrelated top-level fields.

The same problem affects `source`, `repos`, `risk`, `lifecycle`, `phases`,
`model`, `context`, `capabilities`, `repository_knowledge_impact`, and `approvals`.

This is a blocking functional issue because lifecycle skills may read and update fields
that do not exist at the expected paths.

### Required form

```yaml
task:
  id: ""
  title: ""

source:
  type: ""
  provider: null
  external_id: null

repos:
  primary: ""
  affected: []

risk:
  classification: ""
  reasons: []
```

Use blank values plus comments listing allowed values rather than placing
`a | b | c` directly as the selected value.

## Critical issue 2 — project-specific history leaked into the reusable framework

`.konovo/onboarding/existing-project-migration.md` contains a migration record for
`panelist-api-cdk`.

Move that record to a project-specific location such as:

```text
.konovo-project/migrations/2026-07-06-onboarding.md
```

The reusable migration document should contain only generic migration rules.

## Important issue 3 — adapter descriptors mix reusable status with local runtime state

Examples include:

- “validated against this project”
- Codex “disabled for this project”
- Codex “not installed locally”
- Runtime verification pending “for this project”

These facts belong in:

```text
.konovo-project/project.yaml
.konovo-local/config.yaml
```

The reusable adapter descriptor should describe the adapter implementation, not one
repo's current selection or one machine's runtime availability.

Recommended separation:

```yaml
adapter:
  specification_status: verified
  generator_status: implemented
```

Local runtime status:

```yaml
agents:
  codex:
    installed: false
    runtime_verification: pending
```

## Important issue 4 — concrete Claude model routing is embedded in the adapter

The Claude descriptor includes a canonical default mapping:

```yaml
frontier-long-horizon: fable
deep-reasoning: opus
balanced-engineering: sonnet
fast-bounded-worker: haiku
```

These aliases are valid Claude Code concepts today, but model availability and alias
resolution can vary by account, provider, organization policy, and time.

Keep model discovery and actual mappings in `.konovo-local/config.yaml`.

The adapter descriptor should define supported configuration mechanisms and suggested
capability intent, not an authoritative permanent mapping.

## Important issue 5 — directory-tier wording is too strong

The Framework tier is described as “provider/project-neutral,” but it intentionally
contains:

- Provider-specific adapter descriptors
- Provider-specific integration mappings
- Technology-specific profiles

Use:

> Project-independent reusable framework, with neutral core contracts and optional
> provider/technology adapters.

Do not call the entire `.konovo/` tree provider-neutral.

## Minor issue 6 — avoid the word “schema” where no schema exists

`lifecycle.md` refers to a phase-transition “schema below.”

Because the framework intentionally does not yet include machine-validation schemas,
rename this to:

```text
structured phase-transition block
```

## Validation limitation

The archive does not include:

```text
AGENTS.md
CLAUDE.md
.claude/**
.codex/**
.agents/**
.konovo-project/**
.konovo-local/**
.gitignore
```

Therefore this audit cannot validate:

- Actual Claude/Codex lifecycle skill behavior
- Manual-only invocation settings
- Subagent tools and MCP scoping
- Runtime adapter generation
- Project initialization state
- Project knowledge migration
- Permission enforcement
- Gitignore behavior

A later full baseline review should include all of those paths.

## Recommended immediate sequence

1. Fix the task manifest.
2. Remove project/runtime facts from reusable framework files.
3. Clarify adapter status fields.
4. Move actual model mappings to local configuration.
5. Upload the corrected snapshot to the ChatGPT Project.
6. Use the project for naming, positioning, roadmap, and public-repo design.

## 2026-08-02 Goal workflow addendum

The current source (not the older snapshot limitations above) declares Goal as a catalog
`outcome`, outside lifecycle phase selection. Five registered adapters derive native or
portable Goal entry points. Namespace-aware Goal/result schemas and local semantic guards
cover suitability, risk floors, resumable transitions, budgets, path overlap, completion
evidence, and distinct-context review. No agent-native runtime execution is claimed by
this addendum; local materialization and automated tests are the available evidence.

## 2026-08-10 Catalog expansion and status-model addendum

Scope: D-047 (curated catalog expansion, cross-category provider reuse, paginated
picker, honest document-format messaging, derived integration status). Base examined:
branch `dev`, working tree clean before this change.

Files changed: `framework/integrations/catalog.yaml`; new provider contracts
`framework/integrations/{database-backend,observability,documentation-knowledge}/providers/*.md`;
`src/integrations/configuration.ts`; `src/ui/integration-prompts.ts`;
`src/commands/config-command.ts`; `src/requirements/source-file.ts`; new
`src/integrations/status-view.ts`; `src/commands/resource-commands.ts`; `src/cli.ts`;
new/extended tests under `tests/integrations/`, `tests/ui/`, `tests/requirements/`.

Catalog entries added: `supabase`, `neon` (database-backend); `grafana`, `datadog`
(observability); `notion`, `context7`, `atlassian` (documentation-knowledge, atlassian
reusing the existing issue-tracker connector identity). Official-source verification
for each was performed via live web search/fetch against the vendor's own GitHub
repository at implementation time — EXECUTED-PASS. No vendor published an explicit
GA/Beta/Preview maturity label at verification time, so `maturity: unverified` was
recorded for all six rather than assuming GA — INSPECTED, honestly labeled.

Build: `npm run build` — EXECUTED-PASS (clean `tsc` compile).
Tests: `npm test` (vitest) — EXECUTED-PASS, 519/519 tests across 47 files, including 26
new/extended cases covering catalog provenance optionality, the capability-union
regression (written to fail against pre-fix code, then confirmed passing after the
fix), pagination boundary/short-page/clamp/zero-result behavior, the "Other" sentinel's
identity, format-specific document-rejection messages, and all eight derived status
dimensions in isolation.
Package smoke: `npm run test:package` — EXECUTED-PASS (offline tarball install,
workspace-member validation, isolated dry-run).
CLI manual spot-check in a scratch repo — EXECUTED-PASS: `poimen integration list`
renders all six new catalog entries under their categories; `poimen integration status
<id> --detail` on an integration configured only through the basic provider-intent flow
correctly reports "No capability-level binding configuration exists yet" rather than
fabricating dimension values.

Runtime validation: Claude Code / Codex / Gemini CLI native MCP runtime, and the MCP
servers themselves (Supabase, Neon, Grafana, Datadog, Notion, Context7) — UNAVAILABLE
(not executed; this pass verified catalog metadata and CLI/data-model behavior only,
never a live MCP connection).

Remaining limitations (see D-047's deferred list for the complete roadmap): no real
PDF/DOCX/XLSX parsing; no deterministic per-adapter native MCP config writer; no
governed custom-MCP tool-discovery/approval flow; `docs/09-04_INTEGRATIONS.md` and this
document's pre-2026-08-02 body remain a stale, pre-rename (Konovo-era) snapshot and were
not rewritten in this pass — treat only the live `framework/integrations/**` and
`src/integrations/**` sources, and this addendum, as current.
