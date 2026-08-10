# Decision Log

## D-047 — Curated catalog expansion, cross-category provider reuse, and derived integration status

Context: a large integration-architecture request asked for category-driven onboarding,
a curated MCP catalog with provenance, cross-category connector reuse, paginated
provider selection with a deterministic "Other," honest local-document format
messaging, and an authentication-aware 8-dimension status model. A baseline audit found
most of this already implemented under different, mature naming (9 fixed categories in
`framework/integrations/catalog.yaml`, kebab-case verb-noun operations, a working
`poimen integration` CLI, a tested binding/preflight model in
`src/integrations/binding-resolver.ts`, adapter-native MCP discovery, and legacy
migration). Decision: reconcile the new requirements onto the existing conventions
rather than rename mature, tested surface, and implement a prioritized subset now with
the remainder recorded here as a deferred roadmap rather than attempted in one pass.

Implemented:
- Curated catalog expansion for previously-empty categories: `supabase`/`neon`
  (database-backend), `grafana`/`datadog` (observability), `notion`/`context7`
  (documentation-knowledge), each with vendor-verified `provenance` (publisher, type,
  official source, verification date) and `maturity` fields reusing the vocabulary
  already defined in `framework/schemas/integration-extension-catalog.schema.json`
  (`GA|Beta|Preview|Public Alpha|Experimental|unverified`) — recorded as `unverified`
  where the vendor's own documentation stated no formal maturity label, never assumed
  GA. Existing providers (atlassian, github, gitlab, azure-devops, bitbucket, aws,
  figma, playwright) were left unbackfilled.
- Cross-category connector reuse: `atlassian` now also appears under
  `documentation-knowledge` (Confluence), reusing the same provider identity already
  proven by github/gitlab spanning issue-tracker/source-control. Fixed a real bug in
  `composeProviderIntentSelection` (`src/integrations/configuration.ts`) that froze a
  provider's recorded `capabilities` on first selection instead of re-unioning from the
  catalog — re-selecting a provider after it gains a new category now extends it
  instead of requiring a manual remove+re-add.
- Paginated provider picker: `src/ui/integration-prompts.ts` now paginates the catalog
  and discovered-MCP pickers (`CATALOG_PAGE_SIZE = 6`) with a synthetic `Other` choice
  that is always last, never counted toward the page size, and present even on
  zero search results. Selecting `Other` signals the caller
  (`runIntegrationManagement` in `src/commands/config-command.ts`) to point the user at
  the existing "Author a custom provider" action rather than silently discarding intent.
- Honest local-document format messaging: `src/requirements/source-file.ts` now names
  PDF/DOCX/XLSX specifically via cheap magic-byte sniffing when rejecting a binary
  source, instead of a generic "binary or unsupported" message. The accept/reject
  decision itself is unchanged — no new parsing was added.
- Derived 8-dimension integration status (`desired_state, binding_installation,
  connectivity, authentication, trust, inventory, conformance, runtime`) in the new
  `src/integrations/status-view.ts::deriveIntegrationStatus`, reusing
  `computeBindingFingerprint` from `binding-resolver.ts` rather than forking its logic.
  Per D-018 (no compound status cells), this is exposed only via a new
  `poimen integration status <id> --detail` view
  (`runIntegrationDetailStatusCommand`), never merged into the existing single-fact
  dashboard row. The detail view only has data for capabilities configured through the
  advanced capability/binding flow (`composeIntegrationConfiguration`); an integration
  configured only through the basic provider-intent flow
  (`composeProviderIntentSelection`) honestly reports that no capability-level binding
  exists yet, rather than fabricating dimension values from a schema that doesn't apply.

Deferred (explicitly not attempted in this pass — recorded so the gap isn't silently
dropped):
- A full vendor-verified catalog across every category and provider named in the
  original request (this pass covered the previously-empty categories only).
- Real PDF/DOCX/XLSX text extraction via pinned, vetted parser packages.
- Deterministic per-adapter native MCP config writing/diff/apply/rollback.
- The full governed custom-MCP flow: tool discovery (`tools/list`), operation-to-tool
  mapping proposals, and human approval of unknown/destructive tools.
- Task-scoped sub-agent activation redesign (the existing single `integration-agent`
  worker with phase-gated binding resolution, D-040, was left as-is; it already
  satisfies the activation-scoping intent).
- A first-time JSON Schema for the built-in `framework/integrations/catalog.yaml`
  itself (only the project-scoped extension catalog is schema-validated today).
- A full rewrite of `docs/09-04_INTEGRATIONS.md` / `docs/10-07_SOURCE_AUDIT.md`'s
  pre-rename (Konovo-era) sections — only a new dated audit addendum was added; the
  stale body sections were left as historical record, flagged as stale, not rewritten.

## D-046 — Knowledge scan scope, context strategy, and execution mode are independent controls

User-facing content now says **context strategy**, never "context mode," "full mode," or
"cost mode." Three controls are documented and exposed independently: knowledge scan
scope (what Init analyzes, e.g. `--scan full`), context strategy (`knowledge-aware` /
`cost-optimized` — how lifecycle phases load existing knowledge), and execution mode
(`manual` / `auto`). `poimen config --context-strategy <value>` is the deterministic CLI
surface; storage (`project.yaml → context.mode`) and the runtime resolver behavior are
unchanged from D-043 — this decision supersedes only that decision's terminology and
exposure, not its resolution mechanics.

## D-045 — Lifecycle artifact maturity labels are non-gating; orchestration state stays in the manifest

Generated lifecycle documents (requirements through review) carry no user-facing
"Draft" or "Pending approval" banner, and no document-status field blocks phase
progression. Internal orchestration state remains in `manifest.yaml` `phases:` for
recovery, validation, and observability only. In manual mode, invoking the next phase is
itself the acknowledgment that the prior artifact was reviewed. Every genuine gate is
unchanged: blocking clarification questions, scope lock, plan approval, independent AI
review, final human review, and the evidence-status vocabulary.

## D-044 — Task-coupled incremental project-knowledge reconciliation

Plan records a structured `repository_knowledge_impact` decision; Implementation records
a structured `knowledge_reconciliation` result scoped to the current change only — never
a full repository re-scan. Testing and independent AI Review verify that required
knowledge documents were updated, updated content matches implemented behavior, the
Plan decision and Implementation record agree, and no task-specific or speculative
content was promoted into stable project knowledge.
The lifecycle context preflight also reports a structured reconciliation check: invalid
Plan decisions block Implementation, while Testing and Review receive exact mismatch
findings and cannot treat failed reconciliation as successful.

## D-039 — Workspace lifecycle task state is machine-local

Workspace control repositories store the complete lifecycle task directory under the
configured namespace's Git-ignored local tier. Standalone repositories keep curated task
artifacts in the tracked project tier. Workspace members cannot create lifecycle tasks.

Workspace resume and branch reuse consult only the resolved local task manifest. Legacy
tracked workspace task files are ignored without migration or deletion, and Poimen keeps
no tracked workspace task index or completion summary.

The trade-off is deliberate: workspace task history is machine-local and is not shared
through Git; external work items and task branches remain the durable shared references.

## D-038 — Requirements-owned local task branches

Requirements creates the same local task branch in every repository expected to change.
Ticket IDs remain exact; document and free-text work use a short namespace-prefixed
summary. Bases default to `master` with per-repo overrides. A complete clean-worktree
preflight happens before any switch, and Requirements never fetches, pushes, publishes,
creates a PR, or merges.

## D-035 — Optional Tasks phase

Poimen adds an optional, recommended Tasks phase between Plan and Implementation. It has
no approval gate. Plan retains high-level implementation workstreams and remains
sufficient for small direct implementations; `tasks.md` owns detailed executable units;
Implementation records effective selection, dependencies, batches, outcomes, evidence,
deviations, and complete-versus-partial delivery.

## D-034 — Task-local opt-in automatic lifecycle execution

Poimen chooses task-local `--mode auto` at human requirements invocation; manual remains
the default. This supersedes only the unconditional-transition portion of the earlier
lifecycle decision. Auto authorization is auditable and pause-constrained and never
authorizes deployment, merge, destructive action, production mutation, or final approval.
One Auto Mode requirements invocation continues the eligible phase chain in the same
agent task without asking for each next command. Routine questions are carried to
Clarification, which pauses once only for a consolidated set of genuine blockers.

Use this file as the canonical cross-conversation decision ledger.

## Accepted decisions

### D-001 — Framework goal

**Status:** Accepted

Build an open-source, reusable AI-assisted engineering delivery framework that is
AI-coding-agent, model, provider, project, and technology agnostic at its core.

### D-002 — Current name

**Status:** Temporary

`Konovo` is an internal codename and will not automatically become the public name.

### D-003 — Lifecycle

**Status:** Accepted

```text
config → init → requirements → analysis → clarification → plan → tasks (optional) → implementation →
testing → independent AI review → human review
```

Manual mode invokes each phase explicitly. A human-selected task-local auto mode may
continue under the persisted pause policy; native workflow entry points remain explicit.

### D-004 — Initial coding-agent adapters

**Status:** Accepted

Initial scope:

- Claude
- OpenAI Codex

Other coding agents are future work.

### D-005 — Directory tiers

**Status:** Accepted, pending implementation validation

- `.konovo/`: reusable project-independent framework and adapters
- `.konovo-project/`: committed repo-specific configuration, knowledge, and tasks
- `.konovo-local/`: gitignored runtime configuration and raw evidence

### D-006 — Human authority

**Status:** Accepted

Independent AI review is required before final human review. Human review remains the
final authority.

### D-007 — Public positioning

**Status:** Proposed for confirmation

Position the project as an AI-assisted engineering delivery governance framework, not as
another specification-only toolkit.

### D-008 — Repo terminology only

**Date:** 2026-07-24
**Status:** Accepted

Use `repo` everywhere in the public product and source. Remove the former long-form
term from commands, help, prompts, output, schemas, identifiers, role names, filenames,
docs, tests, fixtures, and examples. Do not retain compatibility aliases using the
removed term.

### D-009 — Minimal CLI boundary and agent-native repo knowledge

**Date:** 2026-07-24
**Status:** Accepted

The end-user CLI surface is limited to:

```text
poimen setup
poimen config
```

`poimen setup` performs first-time framework, workspace, enabled-agent, and repo
registration/configuration. `poimen config` inspects or changes that configuration.
Neither command scans source code or generates semantic repo knowledge.

Repo knowledge is initialized or refreshed from inside an enabled AI coding agent using
the Poimen init skill. The supported target forms are:

```text
<poimen-init-skill> repo --id <repo-id>
<poimen-init-skill> --here
```

The adapter renders the native invocation syntax for each supported agent. No other
repo-initialization route is part of the CLI; repo registration remains available through
`poimen setup` and `poimen config`.

### D-010 — No selection precedence

**Date:** 2026-07-24
**Status:** Accepted

Remove the selection-precedence concept completely. Configuration may record multiple
enabled agents and their verification state, but must not store, prompt for, infer, or
display agent-selection precedence. The agent used for semantic work is the native agent
session in which the user invokes the skill.

### D-011 — GitHub Spec Kit as product reference baseline

**Date:** 2026-07-24
**Status:** Accepted

Use the current official GitHub Spec Kit as Poimen's primary reference for public docs,
getting-started flow, CLI onboarding UI/UX, terminal presentation, and the transition
from CLI initialization/configuration to agent-native commands or skills.

Poimen adopts the interaction principles, not Spec Kit's product semantics or code
verbatim. Approved Poimen design documents must provide sufficient implementation
detail so downstream agents do not repeat this research.

### D-012 — Integration ownership boundary

**Date:** 2026-07-24
**Status:** Accepted

**Current state:** Neutral capability and local-state schemas existed, but setup/config did
not manage them. **Problem:** Poimen could not configure integrations without risking
ownership confusion. **Options considered:** Poimen-owned MCP/authentication; native-agent
ownership; split ownership. **Decision:** Poimen owns capability policy, non-secret
references, and verification evidence; native agents own installation, authentication,
credentials, and native permissions. **Trade-offs:** Portable policy and safer secrets at
the cost of native follow-up steps. **Consequences:** No automatic MCP mutation or secret
storage. **Affected sources:** integration schemas, setup/config, verification guidance.
**Validation:** schema, no-secret, setup/config integration tests. **Public-repo impact:**
tracked policy is portable; machine connection state remains gitignored.

### D-013 — Task-specific MCP readiness

**Date:** 2026-07-24
**Status:** Accepted

**Current state:** Phase activation guidance existed but generated skills lacked a standard
readiness section. **Problem:** Enabled integrations could be over-activated or falsely
reported. **Options considered:** activate all; never recommend; relevance-based readiness.
**Decision:** Inspect only active-agent MCPs and classify them as Required, Recommended,
Optional, Not needed, or Unavailable. **Trade-offs:** Smaller tool surface with additional
preflight logic. **Consequences:** Required unavailable/no-fallback blocks; optional
fallback warns; disable/tool-allowlist advice is session-only and never automatic.
**Affected sources:** MCP readiness governance, generated skills, adapter capability matrix.
**Validation:** readiness classification tests. **Public-repo impact:** no credentials or
machine measurements are committed.

### D-014 — Native argument guidance with honest fallbacks

**Date:** 2026-07-24
**Status:** Accepted

**Current state:** Init skills documented target forms but lacked complete native hints.
**Problem:** Missing arguments could accidentally begin analysis. **Options considered:**
invent uniform autocomplete; prose only; native metadata plus help fallback. **Decision:**
Use Claude argument hints, Gemini argument forwarding, and portable usage/help for Codex
and adapters without verified hint support. **Trade-offs:** Adapter UX differs honestly.
**Consequences:** Invalid/missing arguments show usage and stop. **Affected sources:**
workflow renderers and init contract. **Validation:** generated-adapter tests.
**Public-repo impact:** generated metadata contains no machine state.

### D-015 — Formal init scan modes

**Date:** 2026-07-24
**Status:** Accepted

**Current state:** Scan examples were informal. **Problem:** Partial scans could be
ambiguous or overstate coverage. **Options considered:** default full scan; inferred mode;
explicit validated mode. **Decision:** Require full, business, technical, feature, changed,
or paths; validate mode-specific arguments and boundaries. **Trade-offs:** More explicit
input for safer bounded analysis. **Consequences:** Only genuinely complete `full` scans
may record full coverage. **Affected sources:** init workflow/conformance and scan validator.
**Validation:** every-mode and invalid-argument tests. **Public-repo impact:** coverage is
precise and auditable.

### D-016 — Contextual agent/model recommendations without precedence

**Date:** 2026-07-24
**Status:** Accepted

**Current state:** Capability profiles and local model mappings existed separately.
**Problem:** handoffs lacked evidence-based concrete recommendations. **Options considered:**
preferred agent; hardcoded models; all suitable verified mappings. **Decision:** Show every
suitable enabled agent, neutral profile, verified local model when available, reason, and
native command. **Trade-offs:** No forced winner; unresolved mappings remain explicit.
**Consequences:** No preferred-agent state and no unverified model recommendation.
**Affected sources:** model routing, next-step renderer, local config. **Validation:**
multi-agent/unverified-mapping tests. **Public-repo impact:** commercial model IDs remain
machine-local.

### D-017 — Six-stage setup and state-first config journey

**Date:** 2026-07-24
**Status:** Accepted

**Current state:** Setup used mixed stage labels and config primarily exposed flags.
**Problem:** Context, state, decisions, preview, confirmation, result, and next step were
not consistently visible. **Options considered:** cosmetic restyle; command families;
two-command information-architecture redesign. **Decision:** Keep only setup/config; setup
uses Namespace, Workspace, AI coding agents, Repos, Integrations, Review and apply; config
shows state before management. **Trade-offs:** More structured output and prompts.
**Consequences:** exact tables, narrow rendering, plain fallback, consistent `--yes`.
**Affected sources:** CLI UI, onboarding docs, tests. **Validation:** CLI, table, narrow,
plain-output, and legacy-route tests. **Public-repo impact:** documentation stays aligned
without adding compatibility commands.

### D-018 — CLI presentation system: aligned evolution

**Date:** 2026-07-27
**Status:** Accepted

**Context:** The implemented CLI honored D-017's information architecture but
rendered it inconsistently: a flat 132-row approval preview, hardcoded glyphs
bypassing the ASCII fallback, three error formats, compound status cells, a
handoff that ignored verified model mappings, and a design document that
disagreed with the implementation it approved. Evidence and options:
`design/CLI_UX_REDESIGN_PROPOSAL.md`.

**Decision:** Adopt the Aligned Evolution redesign (Option A): a shared
presenter/view layer (`src/ui/presenters/`, `src/ui/views/`);
boundary-grouped progressive mutation preview (full detail on demand
interactively, always in dry-run and non-interactive output; blocked entries
always listed; no-op plans never dump the unchanged ledger); one status
vocabulary with single-fact columns; one error/cancellation/result grammar
with an explicit files-changed State line; evidence-honest labels
(`Verified (attested)` for user attestation, truthful apply reporting, model
recommendations read from actual local state); dashboard empty states and a
command-list footer; a starter-file flow for custom integration authoring;
and one prompt grammar (inputs `<Noun>?`, selects imperative + `.`, confirms
consequence-naming, default Yes). Command surface, flags, prompt order, exit
codes, file outputs, and lifecycle gates are explicitly unchanged.
`design/CLI_DESIGN_SYSTEM.md` was reconciled (step model, table schemas,
repo types, apply reporting, grouped preview) rather than left contradicting
tests.

**Compatibility policy:** human-readable output may change between minor
versions; `poimen config --agent … --yes`, exit codes, and file outputs are
the stable automation contract. `--json`, management-flag aliases, and a
distinct cancellation exit code remain separate future decisions (not
approved here).

**Accessibility policy:** every emitted glyph routes through the shared
symbol layer with an ASCII fallback (grep-enforced by test); color never
carries meaning alone; tables fall back vertically below 64 columns; no
in-place terminal rewrites.

**Affected sources:** `src/ui/**`, `src/cli.ts`, both command modules,
prompt modules, `docs`, `design`, UI tests.

**Validation:** full unit suite including new presenter, grouped-preview,
and glyph-leak tests; live smoke transcripts on Windows (see proposal §17.1
versus the redesigned output).

## New decision template

### D-XXX — <title>

**Date:** YYYY-MM-DD  
**Status:** Proposed | Accepted | Rejected | Superseded  
**Conversation:** <chat name or link>

**Context**

<Why this decision was needed.>

**Options**

1. ...
2. ...

**Decision**

<The selected direction.>

**Reasoning**

<Why it was selected.>

**Consequences**

- Positive:
- Negative:
- Follow-up:

**Affected sources**

- ...

## D-036 — Agent-native bounded Goal workflow outside the lifecycle

**Date:** 2026-08-02
**Status:** Accepted

Goal is an explicitly human-invoked bounded outcome workflow outside the lifecycle. It
owns separate Goal/result artifacts and never advances task lifecycle state. Suitability,
risk, budgets, validation grades, worktree protection, resumability, and genuinely
independent review are explicit. Broad/high-risk work is recommended for requirements;
prohibited external actions remain prohibited. Escalation never starts requirements.

## D-037 — Adaptive terminal-native Poimen wordmark

**Date:** 2026-08-03
**Status:** Accepted

Poimen uses a manually designed terminal-native product wordmark with full, compact,
plain, and hidden variants selected from output interactivity, terminal width, Unicode
safety, and explicit plain-output controls.

The lowercase Poimen product identity remains independent of the adopter's configured
namespace. The package version is loaded dynamically from package metadata.

Poimen does not render raster/vector images in the terminal, use terminal image
protocols, depend on FIGlet, or convert the graphical logo into dense Unicode pixels.

The banner appears only for bare interactive `poimen` and interactive `poimen setup`.
Help, version, errors, CI, redirected output, configuration operations, and
machine-readable surfaces remain banner-free.

**Trade-off:** The terminal mark is an intentional simplified interpretation of the
graphical identity, not a pixel-perfect reproduction. This improves portability,
readability, deterministic testing, and cross-platform behavior.
## D-040 — Neutral integration worker and sub-agent runtime truth

```yaml
id: D-040
status: approved
date: 2026-08-04
implementation_status: contract-and-materialization-implemented-native-runtime-unverified
```

Poimen exposes one provider-neutral `integration-agent`; each invocation resolves one
integration, one purpose, and a bounded operation/tool set without storing credentials.
Worker support distinguishes declared, materialized, and runtime-verified states. Native
coding agents perform actual spawning, and runtime claims require executed adapter and
environment evidence. Provider-specific worker IDs remain deprecated compatibility
aliases and are excluded from active materialization.

## D-043 — Federated knowledge ownership and deterministic context resolution

```yaml
id: D-043
status: approved
date: 2026-08-04
implementation_status: runtime-core-implemented-native-access-adapter-dependent
```

Managed members own detailed knowledge; reference-only repos receive no permanent Poimen
files; control repos own routing and cross-repo metadata without duplicating detailed
knowledge. The runtime now resolves scoped repo bindings, performs deterministic index-first
selection, persists revisioned context, records local telemetry, and validates bounded
worker envelopes. Native filesystem, sandbox, MCP/tool access, spawning, and isolation
remain adapter-dependent.
