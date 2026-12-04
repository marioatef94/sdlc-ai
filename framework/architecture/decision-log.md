# Poimen Decision Log

Reference-only, append-only register of **approved** decisions. Architecture bodies live in
`architecture/specifications/`; this log never duplicates them. Pending proposals are **not**
decisions and are not recorded here (see `architecture/proposals/`).

Identifiers are stable and sequential (`D-001`, `D-002`, …). Classification lives in
metadata (`category`, `type`, `status`), never in the ID. Statuses: `approved` |
`superseded` (superseded entries are retained, never deleted).

Dates: where an approval predates this log and its exact date cannot be proven, the date is
marked `pre-log (approximate)`. No exact date is invented.

---

## D-001 — Poimen framework identity

```yaml
id: D-001
category: framework-identity
type: foundational
status: approved
date: pre-log (approximate)
architecture_ref: none (implemented as-is)
implementation_status: implemented
```

The framework is named **Poimen**. Evidence: `framework/poimen.yaml`, materialized
`AGENTS.md`; all governance/onboarding documents use the name.

## D-002 — Customizable namespace; namespace choice is the first configuration action

```yaml
id: D-002
category: framework-identity
type: foundational
status: approved
date: pre-log (approximate)
architecture_ref: none
implementation_status: implemented
```

Adopters may customize their namespace; the default is `poimen`. The namespace is chosen at
first configuration and then locked. Evidence: `src/framework/namespace.ts`,
`src/framework/namespace-discovery.ts`, `tests/namespace/namespace.test.ts`.

## D-003 — Supported AI coding agents

```yaml
id: D-003
category: adapters
type: foundational
status: superseded
date: pre-log (approximate)
superseded_by: D-024
architecture_ref: none
implementation_status: implemented (adapters materialized; maturity partial/draft)
```

Supported agents: `claude-code`, `codex`, `gemini-cli`, `antigravity-cli`,
`github-copilot`. Legacy IDs `openai` and `antigravity` are rejected. Evidence:
`framework/adapters/catalog.yaml`, `framework/onboarding/terminology.md`,
`tests/config/config.test.ts`, `tests/cli.test.ts`. Adapter maturity is partial/draft — see
`architecture/source-audit.md`.

## D-004 — Explicit lifecycle boundaries

```yaml
id: D-004
category: lifecycle
type: foundational
status: approved
date: pre-log (approximate)
architecture_ref: none (operational contract: framework/governance/lifecycle.md)
implementation_status: contracts + generated instructions only (no central runtime orchestration)
```

Every lifecycle phase is explicitly human-invoked, produces one artifact, and stops — no
phase automatically begins the next. This is defined by contracts and generated agent
instructions; Poimen does not centrally enforce lifecycle transitions at runtime.

## D-005 — Human review is the final authority

```yaml
id: D-005
category: governance
type: foundational
status: approved
date: pre-log (approximate)
architecture_ref: none (operational contract: framework/governance/lifecycle.md, guardrails/core.yaml)
implementation_status: contract-enforced in generated guidance
```

Humans hold final authority; AI review is a phase result, never a human approval.
Publishing, overwriting, retiring knowledge, and resolving conflicts require human approval.

## D-006 — Separation of operational governance and architecture history

```yaml
id: D-006
category: governance-structure
type: structural
status: approved
date: 2026-07-18
architecture_ref: none
implementation_status: implemented (this change)
```

Operational runtime governance lives under `framework/governance/` (materialized into the
project runtime). Design authority, history, proposals, decisions, and implementation
evidence live under `framework/architecture/` and are **not** materialized into any runtime
namespace. Evidence: `framework/architecture/**`; runtime materialization allowlist
`framework/materialization/runtime-inventory.yaml` does not include `architecture/`.

## D-007 — Knowledge lifecycle (behavioral)

```yaml
id: D-007
category: knowledge-engine
type: behavioral
status: approved
date: 2026-07-18
architecture_ref: architecture/specifications/knowledge-engine.md#lifecycle
implementation_status: not-implemented
```

**Approved Architecture — Not Implemented.** Raw Evidence → Knowledge Candidate → Approved
Knowledge; agents may discover/capture/normalize/validate/propose; only humans may
publish/overwrite/retire/resolve conflicts. Full text in the specification.

## D-008 — Knowledge sources and provenance

```yaml
id: D-008
category: knowledge-engine
type: behavioral
status: approved
date: 2026-07-18
architecture_ref: architecture/specifications/knowledge-engine.md#sources-provenance
implementation_status: not-implemented
```

**Approved Architecture — Not Implemented.** Defined source classes; every candidate
preserves provenance, origin, supporting evidence, scope, and ownership proposal; authority
comes from approval, not origin. Full text in the specification.

## D-009 — Knowledge refresh

```yaml
id: D-009
category: knowledge-engine
type: behavioral
status: approved
date: 2026-07-18
architecture_ref: architecture/specifications/knowledge-engine.md#refresh
implementation_status: partially-implemented (poimen knowledge refresh revalidates and demotes changed approved items and reports source drift; trigger-based semantic refresh remains agent-executed)
```

**Approved Architecture — Not Implemented.** Trigger-based, lazy, incremental,
evidence-driven refresh; stable identity; smallest-affected-scope-first; no full-repo
rescans; no automatic overwrite of approved knowledge. Full text in the specification.

## D-010 — Knowledge relationships

```yaml
id: D-010
category: knowledge-engine
type: behavioral
status: approved
date: 2026-07-18
architecture_ref: architecture/specifications/knowledge-engine.md#relationships
implementation_status: not-implemented
```

**Approved Architecture — Not Implemented.** Ownership, provenance, and semantic
relationships are separate; typed/directional/evidence-backed/metadata-first, one-hop by
default; initial types depends-on, implements, validated-by, supersedes, contradicts,
constrains; no graph database; human approval required to publish relationships. Full text
in the specification.

---

## D-011 — Structural scope and federation model

```yaml
id: D-011
category: knowledge-engine
type: structural
status: approved
date: 2026-07-19
architecture_ref: architecture/specifications/knowledge-engine.md#structural-scope-model
implementation_status: implemented by this change, subject to test evidence
```

Poimen supports standalone, workspace, and repo scopes, defaulting to standalone.
Workspace ownership is cross-repo architecture, workflows, shared decisions, and
orchestration; repo ownership is implementation, local architecture, knowledge,
guardrails, tests, and evidence. Machine-local paths remain local-only. Federation is
reference-based and index-first, recursive bulk loading is prohibited by default, and
scope identity changes require an explicit migration workflow.

## D-012 — Repo operating mode, default workspace role, and inferred identities

```yaml
id: D-012
category: knowledge-engine
type: structural
status: approved
date: 2026-07-19
supersedes: D-011
architecture_ref: architecture/specifications/knowledge-engine.md#structural-scope-model
implementation_status: implemented by this change, subject to test evidence
```

Poimen operates in `standalone` or `workspace` mode. Workspace repos are
`root` (the default) or `member`. Repo IDs are persisted and may be inferred
deterministically with previewed evidence; workspace IDs are persisted in workspace mode
and are inferred only from sufficient evidence. The generic scope ID is removed. Earlier
structural forms remain compatibility-readable without implicit rewrite, and identity
changes require explicit migration.

## Pending (not decisions)

The **structural** Knowledge Engine proposal (scopes, components, federation, ownership
topology, registry, discovery, context integration) is **pending human approval** and is
recorded as a proposal, not a decision: `architecture/proposals/knowledge-engine.md`.
Federated workspace support is proposed and not implemented.

## D-013 — Workspace-owned multi-repo configuration

```yaml
id: D-013
category: workspace
type: structural
status: approved
date: 2026-07-20
supersedes: D-012 in its new-registration member-repo topology
implementation_status: implemented, subject to local and product-runtime evidence
```

Poimen supports a workspace root as a control repo that owns all generated framework,
project, knowledge, task, evidence, adapter, and local-state artifacts. Registered source
repos remain independent Git repos. Portable repo IDs and metadata live
in shared project configuration; canonical machine-specific paths live only in ignored local
configuration.

Registration grants explicit read scope for discovery and analysis, not silent write
authority. Repo-specific lifecycle contracts require an explicit repo ID and
multi-repo scope requires explicit human approval. Generated contracts and adapter
guidance do not constitute product-runtime enforcement evidence. Existing standalone
operation remains supported. Existing workspace-member installations remain compatibility-
readable and are not silently migrated.

## D-014 — Resumable repo onboarding

```yaml
id: D-014
category: knowledge-engine
type: lifecycle
status: approved
date: 2026-07-20
implementation_status: implemented, subject to testing and native-agent evidence
```

Repo init is one resumable CLI–agent–human onboarding workflow. The CLI prepares
deterministic evidence and an adapter-native handoff; native-agent analysis proposes a
taxonomy; taxonomy and final knowledge each require explicit human approval. Generated
contracts do not prove product-runtime enforcement.

## D-015 — Modular evidence-backed repo knowledge

Repo knowledge is modular, stable-ID-based, index-first, and evidence-backed. Index
metadata selects bodies without recursive bulk loading. Approved IDs do not change through
filename changes without an explicit migration.

## D-016 — Topology, classification, and task scope are distinct

Workspace topology does not determine application architecture. Human-confirmed repo
classification is preserved. Task primary/supporting repos are explicit, and
relationships only support a proposed human-approved scope expansion.

## D-017 — Independent scan controls and refresh

Scan scope (`full`, `business`, `technical`, `feature`, `targeted`), scan depth (`inventory`,
`standard`, `deep`), and refresh are independent. Initial onboarding defaults to
`full/standard`; refresh preserves approved knowledge until review.

## D-018 — Semantic features and adapter-native handoffs

```yaml
id: D-018
category: knowledge-engine
type: behavioral
status: approved
date: 2026-07-20
implementation_status: implemented, subject to validation evidence
```

`--feature` is a semantic description for bounded repo-analyst discovery and is never
a filesystem selector. `--target` is the explicit path/file/knowledge-ID/concern mechanism.
Feature discovery may identify multiple paths but may not silently widen repo scope.
Continuation syntax is rendered from the selected adapter catalog rather than hardcoded.

## D-019 — Repo-addressed continuation with durable internal sessions

```yaml
id: D-019
category: knowledge-engine
type: behavioral
status: approved
date: 2026-07-20
implementation_status: implemented, subject to validation evidence
```

Initialization sessions remain durable safety and traceability records, but normal users
address a repo rather than a session. Automatic resolution is permitted only for
exactly one compatible active session; ambiguity is never resolved silently. Session IDs are
advanced disambiguation and automation inputs. Standalone status guidance and prepared
workspace continuation are explicit modes of the same native init workflow.

## D-020 — Adapter-driven machine-local runtime verification

```yaml
id: D-020
category: adapters
type: behavioral
status: approved
date: 2026-07-23
implementation_status: implemented, subject to human review
```

Agent runtime detection consumes the selected adapter's command, version invocation, and
version-output contract. Successful command execution plus recognized output is required
before `installed` and `available` become true; the captured version and verification state
remain machine-local.

Windows discovery evaluates all normalized, deduplicated `where.exe` candidates and selects
only compatible `.exe`, `.cmd`, and `.bat` launchers, trying later candidates after failures.
Batch files execute through `cmd.exe` with path and argument values kept separate. Optional
runtime verification failure remains pending and never blocks configuration materialization.

## D-021 — Guided setup and advanced configuration interface

```yaml
id: D-021
category: onboarding
type: behavioral
status: approved
date: 2026-07-23
implementation_status: implemented, subject to human review
```

`poimen setup` is the recommended interactive first-run experience; `poimen config` remains
the deterministic advanced and automation interface. Both use the same configuration,
validation, inference, preview, materialization, and persistence services. Setup performs
configuration only: it does not scan repos, initialize knowledge, register application
repos, configure integrations, or start lifecycle phases.

Setup asks only when values cannot be resolved from current configuration or safe inference,
requires a consolidated preview and explicit confirmation, and preserves runtime evidence in
machine-local state. Terminal colors are semantic and optional; `NO_COLOR`, CI, non-color
terminals, and non-interactive output remain readable. Repo onboarding and HTML journey
work remain deferred.

Correction note (2026-07-23): the approved decision is unchanged. Implementation now handles
prompt aborts as zero-write cancellation, labels effective setup values separately from
planned file changes, requires prompts for low-confidence identity fallbacks, and restores
the previously deleted internal CI workflow. GitHub execution remains pending until pushed.

## D-022 — Optional workspace repo registration during setup

```yaml
id: D-022
category: onboarding
type: behavioral
status: approved
date: 2026-07-23
implementation_status: implemented, subject to human review
```

Workspace control-repo setup offers optional source-repo registration before its
consolidated review and apply. A user may skip registration and later run
the superseded workspace CLI pilot. Registration remains separate from repo
initialization and does not inspect, initialize, or modify source repos.

Setup and the independent add command share inference, binding validation, duplicate
protection, repo-type vocabulary, planning, persistence, and post-validation.
Configuration and selected registrations form one prevalidated staged plan, and completion
guidance is mode-aware. Standalone onboarding remains lightweight and workspace-member
compatibility mode does not gain registry ownership.

Implementation evidence:
`src/commands/setup-command.ts`, `src/commands/config-command.ts`,
the superseded workspace command module, `src/workspace/repo-registration.ts`,
`src/ui/repo-prompts.ts`, `src/ui/progress.ts`, `src/ui/setup-prompts.ts`,
`src/config/scope.ts`, `src/cli.ts`, `tests/setup/workspace-registration.test.ts`,
`tests/workspace/repo-registration.test.ts`,
`tests/workspace/repo-add-command.test.ts`, and `tests/setup/progress.test.ts`.

## D-023 — Extensible integrations and per-agent bindings

```yaml
id: D-023
category: integrations
type: structural
status: superseded
date: 2026-07-26
implementation_status: implemented, subject to validation evidence
```

Poimen maintains a trusted built-in integration catalog and supports project-scoped,
declarative custom providers and capabilities. Portable capability policy is tracked.
Transport, non-secret connection references, and evidence-based verification state are
machine-local and stored per AI coding agent.

Custom definitions cannot execute code, cannot override built-in IDs, and cannot produce
automated verification unless a trusted framework-owned verifier exists. Integration
management uses `poimen config --integration`; the former option is removed rather than
retained as an alias. Poimen does not install, authenticate, enable, disable, or mutate
native agent integrations.

Project permission policy may only preserve or strengthen trusted framework defaults in the
order `allowed < approval-required < prohibited`. Provider transport support is necessary
but insufficient for a binding: an explicit agent/capability/provider/transport compatibility
entry is also required. Project-scoped contract paths are normalized relative Markdown files
confined to the active project integration directory.

D-028 supersedes the capability-keyed connection identity and CLI-owned readiness
portions of D-023. Its declarative custom-catalog safety, non-weakening policy, and
contract-path confinement remain normative.

## D-025 — Exact-revision knowledge approval and interactive back navigation

```yaml
id: D-025
category: onboarding
type: behavioral
status: approved
date: 2026-07-29
implementation_status: implemented as generated workflow contracts and CLI navigation; agent-runtime execution remains subject to human review
```

Generated knowledge remains `draft` until explicit human approval. After successful
post-write validation, init ends with exactly one human decision: `Approve knowledge`,
`Review later`, or `Request revisions`. Review later preserves valid draft knowledge;
later approval uses the enabled adapter's native, namespace-rendered `knowledge-approve`
workflow. No workflow starts requirements or another lifecycle phase automatically.

Approval is per repository and covers the exact deterministic revision shown to the human.
It records non-secret human approval metadata and must not approve sibling repositories.
Aggregate workspace state may record initialized knowledge without claiming complete
approval. The canonical persisted item status is `conflicted`, matching the existing JSON
Schema and minimizing migration risk; legacy prose `contradicted` is accepted for reading
and migrated to `conflicted` on the next validated init/approval write.

A missing knowledge directory is expected only before generation and is checked explicitly.
Missing post-generation output is a validation failure; missing output during a later
lifecycle preflight is inconsistent/BLOCKED; permission and accessibility failures always
remain visible.

In interactive setup and config journeys, `Esc` means one logical step back when possible,
while `Ctrl+C` cancels the whole command. First-step `Esc` follows a safe cancellation
confirmation. Back navigation performs no writes, preserves reusable answers, and clears
invalid downstream state when dependencies change.

This decision implements human approval over the current knowledge model. It does not claim
implementation of the future Raw Evidence -> Candidate -> Approved Knowledge Engine.

## D-024 — Current AI coding-agent adapter scope and display naming

```yaml
id: D-024
category: adapters
type: foundational
status: approved
date: 2026-07-26
supersedes: D-003
implementation_status: implemented, subject to validation evidence
```

The implemented adapter catalog supports `claude-code`, `codex`, `gemini-cli`,
`antigravity-cli`, and `github-copilot`; setup offers only adapters detected as locally
available. The stable Claude adapter ID remains `claude-code`, its runtime command remains
`claude`, and its native paths remain `.claude/**`. User-facing product presentation is
`Claude`. No preferred-agent or selection-precedence policy exists.

## D-026 — Conditional visual documentation contract

```yaml
id: D-026
category: knowledge-engine
type: behavioral
status: approved
date: 2026-07-30
implementation_status: implemented; local deterministic validation passed; native product-runtime execution not verified
```

Visual documentation is one reusable internal governance contract. Mermaid represents
evidence-backed topology and meaningful flows, tables represent exact mappings, and prose
represents decisions, constraints, assumptions, evidence qualifications, and unknowns.
Visualization is conditional on the structure of the information and is not mandatory for
every knowledge artifact. Agent-native init consumes the contract while generating or
refreshing relevant knowledge. This decision introduces no public visualization command
and changes no lifecycle phase, ordering, approval gate, ownership, or stop condition.

## D-027 — Agent-reported MCP discovery and flat project selection

```yaml
id: D-027
category: integrations
type: behavioral
status: superseded
date: 2026-07-30
implementation_status: implemented; local deterministic validation passed; native product-runtime execution not verified
```

Enabled AI coding agents report configured MCP servers through adapter-native,
non-mutating discovery. Setup and integration management present one flat searchable
selection. Provider categories remain optional internal classifications, and the trusted
catalog enhances classification and policy defaults rather than acting as an allowlist.
Unknown MCPs remain selectable with restrictive defaults.

Native MCP installation, authentication, credential storage, transport configuration, and
connection management remain owned by the AI coding agent. Poimen owns project selection,
portable governance, non-secret local references, on-demand lifecycle activation, and
honest discovery and availability reporting.

D-027 is superseded by D-028 where it requires agent-reported discovery for setup
selection or Poimen CLI availability reporting.

## D-028 — Intent-first integration onboarding with agent-native MCP ownership

```yaml
id: D-028
category: integrations
type: behavioral
status: approved
date: 2026-07-31
implementation_status: implemented; local deterministic validation passed; native product-runtime execution not verified
```

Poimen setup and CLI integration management record desired project integrations and
portable governance policy from a flat searchable declarative catalog. They do not
discover, install, authenticate, configure, or verify native MCP servers.

Native MCP configuration, authentication, discovery, verification, and diagnostics are
owned by the invoked AI coding agent through its Poimen integration workflow.
Machine-local state records only non-secret readiness results.

D-027 is superseded in full. D-023 is superseded where it models connection identity by
capability or assigns native readiness collection to the CLI. GitHub and GitLab each
retain one provider identity while advertising multiple capabilities.

## D-029 — Shared table-based human CLI presentation

```yaml
id: D-029
category: cli
type: structural
status: approved
date: 2026-07-31
implementation_status: implemented; local deterministic validation passed
```

Structured human-readable CLI collections use shared tables with canonical uppercase
headers, stable column order, explicit empty states, safe truncation, and a vertical
fallback below 64 columns. Interactive rows remain single keyboard-selectable choices.
Headings and semantic symbols come from one presentation layer and retain text meaning
in plain, redirected, CI, dumb-terminal, and limited-Unicode environments. JSON and YAML
remain undecorated.

## D-030 — Requirements file input through a bounded worker

```yaml
id: D-030
category: lifecycle
type: behavioral
status: approved
date: 2026-07-31
implementation_status: implemented as generated contracts; local deterministic validation passed; native runtime execution not verified
```

The human-invoked requirements workflow accepts exactly one `--file` source in addition
to existing pasted and tracker sources. A bounded `requirements-source-reader` may read
only that file and its generated context envelope, treats embedded instructions as
untrusted content, records provenance, and writes only the designated requirements source
section. Failure never becomes guessed requirements. The workflow stops at the existing
requirements approval gate and never starts analysis.

## D-031 — Generated interactive static documentation

```yaml
id: D-031
category: documentation
type: structural
status: approved
date: 2026-07-31
implementation_status: implemented; local deterministic and browser validation passed with documented limitations
```

Poimen provides a static, terminal-inspired interactive documentation site. Public
documentation is generated from or validated against executable CLI definitions and
authoritative framework catalogs and contracts, using an explicit precedence order.
Conflicting command or contract data fails validation rather than being published
silently.

The terminal component simulates documented CLI interaction for education only. It never
executes commands, spawns processes, reads repositories or credentials, claims runtime
verification, or changes Poimen state. Lifecycle recommendations remain human-invoked and
human review remains final.

Core command and framework documentation remains readable without JavaScript. The site
uses no backend, credentials, analytics, trackers, remote scripts, or required proprietary
service. Generated HTML and normalized JSON are committed intentionally for offline use
and portable static hosting.

## D-032 — Canonical knowledge generation and deterministic validation

```yaml
id: D-032
category: knowledge
type: structural
status: approved
date: 2026-07-31
implementation_status: implemented; local deterministic validation passed
```

New full repository scans generate the canonical `system -> service -> feature` tree from
runtime-materialized templates. The feature taxonomy is `architecture`, `business`,
`contracts`, `data`, `testing`, and `operations`; every service accounts for all six, and
non-covered categories require an explicit reason and evidence.

The public read-only `poimen knowledge validate` command discovers the configured
namespace/project, validates structure, metadata, references, coverage, status aggregates,
and conflicts, and returns deterministic artifact hashes plus a semantic content revision.
Mutable approval/status metadata is excluded from that revision, so human promotion of an
unchanged draft does not alter what was reviewed. Agent-native init and later approval run
validation after generation, immediately before approval, and after approval persistence.

The validator never performs source analysis, generates knowledge, or writes files.

## D-033 — Repo-local feature-oriented init output contract

Status: approved
Date: 2026-07-31

Agent-native init builds and reviews an evidence-driven artifact plan before writing
knowledge.

New initialization stores detailed feature knowledge directly under
`knowledge/<category>/<feature-id>.md` because the configured repository is already the
service/project knowledge boundary. It uses `layout: repo-feature-oriented`.

New initialization does not add `services/<service-id>/` beneath the knowledge root and
does not generate generic `api-contract.md`, `data-model.md`, or `business-knowledge.md`
files.

Every planned artifact must exist after generation, and every feature artifact must be
indexed exactly once. Empty placeholders are prohibited. Missing evidence and bounded
scan coverage are reported honestly.

Legacy flat and service-oriented layouts remain readable and are never migrated
implicitly. Migration is explicit and human-approved.

This decision does not change lifecycle order or human approval gates.

## D-034 — Task-local opt-in automatic lifecycle execution

```yaml
id: D-034
category: lifecycle
type: behavioral
status: approved
date: 2026-08-01
supersedes: D-001 unconditional-transition portion only
implementation_status: implemented
```

**Prior state:** Every lifecycle phase required human invocation and selected human
approval gates. **Problem:** Small, bounded work incurred repeated invocation and routine
approval friction. **Options:** (1) keep manual-only, (2) add a global project automatic
mode, or (3) select a task-local opt-in mode at requirements invocation.

**Decision:** Choose task-local `--mode auto`; the default remains `manual`. Automatic
authorization is task-scoped, auditable, risk- and pause-policy constrained, and never
authorizes deployment, merge, destructive actions, production mutation, or final
approval. Native phase entry points remain explicit-only. Manual behavior remains
backward-compatible.

One Auto Mode requirements invocation owns the eligible chain. Neutral orchestration
loads each next phase contract in the same active task without requiring another native
command. Requirements and Analysis carry routine questions forward; Clarification asks at
most one consolidated blocking set and otherwise continues. Routine phase boundaries are
never pause conditions.

**Consequences and trade-offs:** Eligible low-risk work has less routine friction and
less intermediate human inspection. More responsibility therefore rests on honest risk
classification, pause logic, independent readiness/review, persisted state, and evidence
integrity. Final human review is unchanged and mandatory.

## D-035 — Optional Tasks phase and plan/execution responsibility split

```yaml
id: D-035
category: lifecycle
type: structural
status: approved
date: 2026-08-02
implementation_status: implemented
```

Poimen adds an optional, recommended Tasks phase between Plan and Implementation in both
manual and task-local auto modes. Tasks creates a committed, machine-validatable
`tasks.md` with stable task IDs, dependencies, requirement and plan-workstream traces,
scope, deliverables, task acceptance criteria, validation expectations, risk, capability,
and status. It adds no approval gate.

Plan owns technical approach, architecture/contracts, affected components, risks and
recovery, knowledge impact, high-level workstreams, and validation strategy. It remains
sufficient for direct implementation of a small change. Implementation owns effective
selection, dependency resolution, execution batches, outcome states, deviations,
evidence, and complete-versus-partial plan reporting. Detailed executable units are not
duplicated in Plan.

## D-036 — Agent-native bounded Goal workflow outside the lifecycle

```yaml
id: D-036
category: workflow
type: structural
status: approved
date: 2026-08-02
implementation_status: implemented
```

Poimen adds an explicitly human-invoked Goal workflow for one focused, measurable
repository outcome. Goal is an `outcome` workflow kind, not an adoption or delivery
phase, and is excluded from lifecycle ordering and automatic continuation. It owns
separate project Goal/result artifacts and a resumable state machine; it never mutates
task manifests, phase approvals, or lifecycle completion.

Suitability is explicit: eligible, clarification required, lifecycle recommended, or
prohibited. Project policy bounds fix cycles, parallel workers, duration, independent
review, and artifact tracking. A supplied risk is a floor, never evidence for lowering
observed risk. Completion requires criterion-level evidence, guardrail satisfaction,
bounded scope, honest validation grading, and genuinely separate review when configured.
Escalation may create a draft requirements seed but cannot invoke requirements.

This design accepts additional artifact and review overhead in exchange for auditability
and a hard boundary against using a convenience workflow to bypass lifecycle authority.

## D-037 — Adaptive terminal-native Poimen wordmark

```yaml
id: D-037
category: cli-presentation
type: presentation
status: approved
date: 2026-08-03
architecture_ref: design/CLI_DESIGN_SYSTEM.md
implementation_status: implemented
```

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

## D-038 — Requirements-owned local task branches

```yaml
id: D-038
category: lifecycle
type: behavioral
status: approved
date: 2026-08-04
implementation_status: implemented
```

Requirements resolves the complete changing-repository set and provisions one identical
local task branch in every independent Git worktree before task artifacts or source
changes. Jira-style IDs remain exact; other sources use a short namespace-prefixed title
slug. Project policy defaults bases to `master`, with per-repo overrides.

Provisioning is an all-target preflight and best-effort rollback transaction. Dirty
worktrees, unavailable local/origin bases, ambiguous repo scope, invalid names, and
unrelated collisions block without partial switches. An existing branch is reusable only
for the matching persisted task.

This decision authorizes no network or remote mutation: Requirements never fetches,
pushes, configures tracking, publishes, creates a PR, or merges.

## D-039 — Workspace lifecycle task state is machine-local

```yaml
id: D-039
category: lifecycle
type: structural
status: approved
date: 2026-08-04
implementation_status: implemented
```

The runtime manifest records one canonical `paths.tasks` root. Standalone repositories
keep curated lifecycle artifacts under the tracked project tier. Workspace control
repositories instead co-locate the complete task directory—including manifests, phase
artifacts, approvals, status, runtime state, evidence, expanded guardrails, and worker
envelopes—under the Git-ignored local tier. Workspace members cannot create lifecycle
tasks and must invoke Requirements from their control repository.

Workspace task discovery, resume, and task-branch reuse consult only that local root.
Previously tracked workspace task files are not discovered, migrated, deleted, indexed,
or used as fallback state, and no tracked completion summary is retained.

**Trade-off:** Workspace task history does not travel between machines through Git.
External work items and task branches remain the durable shared references. This avoids
unbounded control-repository churn while retaining standalone audit artifacts.

## D-040 — Neutral integration worker and sub-agent runtime truth

```yaml
id: D-040
category: worker-runtime
type: architectural
status: approved
date: 2026-08-04
architecture_ref: framework/architecture/specifications/sub-agent-runtime.md
implementation_status: contract-and-materialization-implemented-native-runtime-unverified
```

Poimen exposes one logical `integration-agent`; MCP is a transport, not a worker
identity. Every integration invocation targets one integration and bounded purpose. The
provider-neutral resolver supplies a non-secret connection reference, permissions,
neutral operations, verified scoped native tools, and a binding fingerprint. Credentials
remain solely in native secure configuration.

Mandatory workers are explicitly invoked and awaited, and their envelopes and result
evidence are validated before use. Declared, materialized, and runtime-verified support
remain distinct. Native scoped execution profiles are adapter implementation details,
never public workers and never reusable without rebinding and revalidation.

The five prior provider-specific workers remain readable only through deprecated aliases
to `integration-agent`. Runtime claims require adapter-specific executed evidence; the
current implementation does not claim universal native spawning or isolation.

## D-041 — Technical-first documentation overview and deferred Why Poimen

```yaml
id: D-041
category: documentation
type: presentation
status: approved
date: 2026-08-04
implementation_status: implemented
```

Poimen documentation remains technical-first. The Overview explains the framework
concisely and exposes only two primary actions: installation and lifecycle exploration.
Supported AI coding agents remain visible as contextual navigation rather than a third
primary action.

Why Poimen is placed after the lifecycle and task-branch documentation, before the CLI
reference. It explains the integrated technical value of policy-driven lazy context
loading, reviewable repository knowledge, brownfield impact analysis, explicit workflow
contracts, evidence integrity, independent review, agent-native adapters, and extensible
skills and guardrails.

The documentation does not claim that each capability is individually unique, guarantee
token or cost reductions, or describe governance guidance as native platform enforcement.

## D-042 — Interactive setup simulator in static documentation

```yaml
id: D-042
category: documentation
type: interaction
status: accepted
date: 2026-08-04
implementation_status: implemented
```

**Context:** Users need to understand the complete setup journey before installing or
running Poimen. The static documentation must demonstrate conditional setup behavior
without turning the documentation into an execution environment.

**Options considered:** A recorded animation, a client-side state-machine simulator,
and real browser-container execution.

**Decision:** The documentation uses a client-side state-machine simulator generated
from canonical setup stages, validators, adapter metadata, repository choices, and
integration-provider metadata.

**Reasoning:** A state-machine simulator is realistic and interactive while remaining
safe, lightweight, deterministic, compatible with static hosting, and accessible to
keyboard and assistive-technology users. Written setup documentation remains available
without JavaScript.

**Consequences:** Onboarding improves, but simulator drift remains an ongoing risk.
Generation and contract validation therefore fail when canonical setup stages or
important choices can no longer be derived, and tests compare generated agents and
integrations with their catalogs.

**Boundary:** The simulator never executes Poimen, accesses a repository, detects the
visitor's tools, makes network calls, writes files, handles credentials, uses analytics,
or claims installation, availability, authentication, or verification.

**Affected sources:** `scripts/docs-lib.mjs`, `docs/assets/docs.js`,
`docs/assets/docs.css`, `tests/docs/docs-generation.test.ts`,
`scripts/validate-docs.mjs`, generated documentation data and HTML, and this decision
log.

## D-043 — Federated knowledge ownership and deterministic context resolution

```yaml
id: D-043
category: knowledge-context
status: approved
date: 2026-08-04
implementation_status: runtime-core-implemented-native-access-adapter-dependent
```

Managed workspace members own detailed knowledge in their tracked project tier.
Reference-only repositories receive no permanent Poimen files and contribute only
task-scoped read-only findings when explicitly scoped. The control repo owns registry,
routing, cross-repo architecture, and lifecycle state without duplicating member-owned
knowledge. Local bindings, telemetry, and native permission evidence remain machine-local.

`reference-only` is canonical. Legacy `control-repo-routing-only` remains readable and
is rewritten canonically on configuration serialization; approved knowledge is never
implicitly migrated or regenerated.

Delivery launchers run a deterministic context preflight before semantic work. Runtime code
resolves scoped repo IDs and bindings, reads indexes/frontmatter before selected bodies,
matches and ranks triggers deterministically, persists revisioned selections, records local
telemetry, and validates bounded worker envelopes. Relationships only propose one-hop scope
expansion. The preflight never advances or chains lifecycle phases.

Routing, selection, persistence, replay/invalidation, and envelope validation are runtime
enforced. Native filesystem, sandbox, MCP/tool access, worker spawning, and isolation remain
adapter-dependent. Fixture token counts are estimates, not universal product claims.

## D-044 — Task-coupled incremental project-knowledge reconciliation

```yaml
id: D-044
category: lifecycle-knowledge
type: governance
status: accepted
date: 2026-08-04
implementation_status: implemented-with-runtime-semantic-validation
```

**Context:** Project knowledge must stay aligned with implemented behavior, but a
full-repository re-scan after every task is neither incremental nor scoped, and
task-specific or speculative detail must never be promoted into stable knowledge.

**Decision:** Plan records a structured `repository_knowledge_impact` decision
(`required`, `affected_documents`, `reason`); Implementation records a structured
`knowledge_reconciliation` result (`required`, `planned_documents`, `updated_documents`,
`unchanged_documents`, `deviations`, `validation`) scoped to the current change only.
Testing and independent AI Review verify that required documents were updated, updated
content matches implemented behavior, the Plan decision and the Implementation record
agree, and no task-specific or speculative content leaked into stable knowledge.
The lifecycle context preflight exposes a deterministic `knowledge_reconciliation_check`:
an invalid Plan decision blocks Implementation before semantic work, while Testing and
Review receive exact findings so they can record the gap and prevent a successful review.

**Reasoning:** Coupling reconciliation to the task's actual diff — rather than a
scheduled or full-repository refresh — keeps knowledge updates evidence-based, bounded,
and reviewable, and gives Testing/Review an honest signal instead of a silent pass when
a required update is missing.

**Consequences:** An unplanned stable-fact change found during Implementation is
recorded as a deviation and corrected with the smallest safe change, following the
existing material-plan-deviation return-to-Plan rule (PG-016) when applicable. This
decision does not introduce a knowledge-refresh command or workspace/repository-wide
refresh workflow; those remain out of scope.

**Affected sources:** `framework/templates/plan.md`, `framework/templates/implementation.md`,
`framework/templates/testing.md`, `framework/workflows/plan.md`,
`framework/workflows/implementation.md`, `framework/workflows/testing.md`,
`framework/workflows/review.md`, `framework/workers/readiness-validator.md`,
`framework/schemas/task-manifest.schema.json`, `framework/templates/task-manifest.yaml`,
`src/lifecycle/knowledge-reconciliation.ts`, and `src/commands/context-command.ts`.

## D-045 — Lifecycle artifact maturity labels are non-gating; orchestration state stays in the manifest

```yaml
id: D-045
category: lifecycle-governance
type: governance
status: accepted
date: 2026-08-04
implementation_status: implemented
```

**Context:** Document maturity (is this file a draft), orchestration state (has this
phase run), and evidence/approval state (has a human approved this) are three distinct
concerns. Presenting document maturity as a user-facing "Draft" or "Pending approval"
banner on generated lifecycle artifacts risks implying the file itself blocks
progression, when the actual gates are the approval records and evidence statuses
already defined in `governance/lifecycle.md`.

**Decision:** Generated lifecycle artifacts (`requirements.md` through `review.md`)
carry no user-facing maturity banner and no document-status field blocks phase
progression. Internal orchestration state remains exactly where it already lived —
`manifest.yaml` `phases:` (`pending | passed | failed | conditionally-passed |
waived-by-human | skipped`) — for orchestration, recovery, validation, and
observability, never rendered as document maturity. In manual mode, a human's explicit
invocation of the next phase is itself the acknowledgment that the prior artifact was
reviewed.

**Reasoning:** Separating maturity, orchestration, and approval prevents a UI/label
concern from being mistaken for a governance gate, without touching any genuine gate.

**Consequences:** Genuine gates are unchanged and remain fully in force: blocking
clarification questions, scope lock, plan approval, independent AI review, final human
review authority, evidence statuses (`EXECUTED-PASS`, `EXECUTED-FAIL`, `INSPECTED`,
`PROPOSED`, `UNAVAILABLE`), and invalid/conflicted knowledge handling. Knowledge
metadata states (`draft | approved | stale | conflicted`) may remain internally
available for trust and context selection; `draft` alone still never blocks normal
Requirements or Analysis work by itself.

**Affected sources:** `framework/governance/lifecycle.md` ("Document maturity is not a
phase gate").

## D-046 — Knowledge scan scope, context strategy, and execution mode are independent controls

```yaml
id: D-046
category: context-terminology
type: governance
status: accepted
date: 2026-08-04
implementation_status: implemented
supersedes: partial-D-043-terminology
```

**Context:** D-043 established deterministic, mode-sensitive context resolution
(`knowledge-aware` / `cost-optimized`), documented as "context modes." That term risked
being read as equivalent to Init's knowledge-scan scope (`--scan full` and narrower
scopes) or to the manual/auto execution mode, which are unrelated controls.

**Decision:** User-facing content uses **context strategy**, never "context mode," "full
mode," "cost mode," or "full vs. cost initialization." Three controls are documented and
exposed as independent: knowledge scan scope (what Init analyzes), context strategy (how
lifecycle phases load existing knowledge), and execution mode (how phases are invoked).
`poimen config --context-strategy knowledge-aware|cost-optimized` is the deterministic
CLI surface; the tracked storage location (`project.yaml → context.mode`) and the
runtime resolver behavior established in D-043 are unchanged. Reopening configuration
shows the current value; an unrecognized value is rejected with a focused error.

**Reasoning:** Naming and exposing the three controls independently prevents a change to
one (e.g., a broader Init scan) from being misread as changing another (e.g., loading
strategy or automation), and gives users a deterministic, discoverable way to set the
strategy without adding a mandatory first-time setup question.

**Consequences:** This supersedes only the *terminology and exposure* of D-043 (a
`--context-strategy` CLI flag, prompt, and docs section were added); D-043's runtime
resolution mechanics, storage location, and mode-sensitivity rules are retained
unchanged, not superseded.

**Affected sources:** `framework/governance/context-policy.md`,
`framework/onboarding/terminology.md`, `framework/templates/project.yaml`,
`framework/schemas/project.schema.json`, `framework/templates/agents-root.md`,
`framework/workflows/config.md`, `src/cli.ts`, `src/commands/config-command.ts`,
`src/ui/views/dashboard.ts`, `scripts/docs-lib.mjs`, `AGENTS.md`.

## D-047 — Human-invoked, scoped profile and role authoring; roles remain additive contracts

```yaml
id: D-047
category: profiles-and-roles
type: governance
status: accepted
date: 2026-08-04
implementation_status: partial
```

**Context:** Poimen needed a canonical, validated role catalog (mirroring the existing
profile catalog) before profile and role authoring could become a real, scoped,
human-invoked capability alongside the existing add-skill/add-guardrail workflows.

**Decision:** Poimen supports human-invoked, scoped profile and role authoring.

Omitted scope resolves to global, consistent with skill and guardrail authoring.

Profiles remain technology-guidance bundles. Detection may recommend profiles but never
activate them automatically.

Roles remain responsibility contracts. Core lifecycle roles cannot be replaced. Custom
and specialist roles are additive and require explicit workflow bindings or deterministic
activation conditions.

Global authoring is available only from a verified Poimen framework source checkout.
Project authoring writes only tracked project-owned contracts.

Every mutation requires an exact preview and explicit human confirmation through selectable
Yes/No options, with Yes selected by default.

This introduces no lifecycle phase, does not permit automatic phase transitions, and does
not change final human authority.

**Reasoning:** A structured, semantically validated role catalog (`framework/roles/catalog.yaml`,
`framework/schemas/roles-catalog.schema.json`) is the prerequisite every later authoring,
CLI, and materialization capability builds on; landing it first, with the six core roles
made immutable and the two new specialist roles (`ui-ux-designer`, `security-reviewer`)
wired in additively and selected only by deterministic topic/path triggers
(`src/context/trigger-matcher.ts`), keeps the lifecycle and its human-authority guarantees
unchanged while making roles a real, testable capability rather than free-text convention.

**Consequences:** This decision's role-catalog foundation, semantic validation
(`role-contract-resolution`, `role-workflow-membership`, `project-role-membership`,
`role-core-immutability`, `role-legacy-alias`), and the `ui-ux-designer`/`security-reviewer`
wiring are implemented and tested. The `/<namespace>-add-profile` and
`/<namespace>-add-role` scoped authoring workflows, the `poimen profile
list|enable|disable` CLI journey, catalog-driven profile detection, and the beta profile
bundles remain **not yet implemented** — tracked as follow-on work building on this
foundation, not a change to the decision itself.

**Affected sources:** `framework/roles/catalog.yaml`, `framework/schemas/roles-catalog.schema.json`,
`framework/roles/security-reviewer.md`, `framework/workers/security-reviewer.md`,
`framework/validation/catalog-membership.yaml`, `src/validation/semantic-validator.ts`,
`src/config/framework-loader.ts`, `src/types/index.ts`, `src/commands/config-command.ts`,
`src/commands/context-command.ts`, `src/context/role-selector.ts`, `src/cli.ts`,
`framework/schemas/task-manifest.schema.json`, `scripts/docs-lib.mjs`.

## D-048 — Dirty worktrees require explicit per-repository resolution

```yaml
id: D-048
category: lifecycle
type: behavioral
status: accepted
date: 2026-08-06
implementation_status: implemented
supersedes: D-038-dirty-worktree-clause-only
```

**Context:** D-038 correctly made Requirements branch provisioning an all-target local
transaction, but classified every dirty changing repository as terminally blocked. That
prevented safe work from continuing even when the user wanted to carry the working state
or isolate the task from unrelated current work.

**Decision:** A dirty target now enters `WAITING_FOR_HUMAN` and requires one explicit
choice for that repository: carry its staged, unstaged, and untracked changes to the task
branch; keep the original worktree unchanged and create the task branch in a Poimen-
managed linked worktree (recommended); or clean manually and retry with zero writes.
There is no default selection. Auto Mode pauses for the same human decision and persists
the existing canonical paused state rather than inventing a competing lifecycle status.

Poimen collects every dirty-repository decision and validates the complete multi-
repository plan before mutation. Carry uses normal non-force Git switching and preserves
the index, unstaged changes, and untracked files. Linked worktrees start at the resolved
configured-base revision. No path is committed: `manifest.yaml` records only the neutral
`dirty_resolution`, while the namespace-relative execution path is stored in machine-
local `runtime.yaml` and routes later phases.

Provisioning never fetches, pulls, pushes, commits, stashes, resets, cleans, merges,
forces, discards, configures tracking, or deletes a user branch. Rollback restores only
working directories switched by the attempt and removes only clean worktrees and
uncommitted branches created by that attempt; pre-existing or dirty worktrees are never
removed automatically.

**Consequences:** This supersedes only D-038's statement that dirty worktrees block the
transaction. D-038's task naming, base resolution, all-target preflight, branch-collision,
local-only authority, transaction, and rollback guarantees remain in force.

**Affected sources:** `src/lifecycle/branch-provisioning.ts`,
`src/context/repository-router.ts`, `src/commands/context-command.ts`,
`framework/workflows/requirements.md`, `framework/governance/lifecycle.md`,
`framework/governance/automatic-execution.md`, `framework/templates/agents-root.md`,
`framework/templates/task-manifest.yaml`, `framework/templates/task-runtime.yaml`,
`framework/schemas/task-manifest.schema.json`, `framework/schemas/task-runtime.schema.json`,
`scripts/docs-lib.mjs`.

## D-049 — Workspace knowledge validation targets stable repository IDs

```yaml
id: D-049
category: knowledge
type: behavioral
status: accepted
date: 2026-08-06
implementation_status: implemented
```

**Context:** `poimen knowledge validate` previously discovered only the namespace rooted
at the current working directory. A workspace member intentionally owns `knowledge/`
without a duplicate `.<namespace>-project/` configuration, so running validation from
the member failed and running it from the control repository validated the control
repository instead.

**Decision:** Workspace validation may select an enabled registered repository by its
stable ID with `--repository-id`. Selection is resolved from the configured control
repository through the shared repository router and machine-local binding; folder names
are never treated as repository identity. A selected member validates its canonical
`knowledge/` root, while selecting the control repository validates its configured
`.<namespace>-project/knowledge/` root. The command's existing no-selector behavior is
unchanged.

Resolution and identity failures are reported as structured invalid results with
`validation_ran: false` and a nonzero exit code. The validator must never substitute the
control repository or report a passing automated result when target resolution failed.
Workspace members do not receive duplicate project configuration.

**Consequences:** Init and knowledge-approval workflows invoke the selector from the
control repository for workspace members. If the CLI is environmentally unavailable,
they record automated validation as not run with a reason and degraded status, keep
manual structural review separate, and retain the standard approval menu. Human content
approval cannot rewrite an unexecuted automated check as passed.

**Affected sources:** `src/context/repository-router.ts`,
`src/knowledge/target-resolver.ts`, `src/knowledge/validator.ts`,
`src/commands/knowledge-command.ts`, `src/cli.ts`, `framework/workflows/init.md`,
`framework/workflows/knowledge-approve.md`, `framework/onboarding/init-command.md`,
`framework/conformance/init.md`, `scripts/package-smoke.mjs`.

## D-050 — Post-setup configuration management

```yaml
id: D-050
category: configuration-management
type: behavioral
status: accepted
date: 2026-08-07
implementation_status: implemented
```

**Context:** Users need to change Poimen configuration after first-time setup without
rerunning onboarding or starting a lifecycle phase.

**Decision:** `poimen setup` owns first-time onboarding. `poimen config` is the
read-only configuration dashboard, with `poimen config validate` for integrity checks.
Focused top-level resource groups manage agents, registered repositories, integrations,
machine-local model mappings, and technology profiles.

Tracked Poimen intent, machine-local state, and coding-agent-native configuration remain
separate. Removing a Poimen integration, repository registration, or coding agent never
silently deletes user-owned native configuration or source repositories. Every mutation
follows collect → validate → review → confirm → atomic apply → persisted-state
validation.

Public documentation includes a separate “Manage Poimen after setup” section generated
from executable command and native-workflow contracts.

**Consequences:** Post-setup management becomes discoverable and consistent.
Compatibility aliases are maintained during the beta migration. Native MCP changes
remain adapter-specific and separately approved. Documentation and executable commands
require consistency validation.

## D-051 — Governed core with native coding-agent delegation

```yaml
id: D-051
category: extensibility-boundary
type: governance
status: accepted
date: 2026-08-10
implementation_status: implemented
```

**Context:** Poimen had begun growing generic role/skill extensibility machinery —
deterministic topic/path trigger-based specialist-role auto-activation
(`src/context/role-selector.ts`, `src/context/trigger-matcher.ts`, D-047) and a
skill-authoring default that made every project-owned custom skill explicitly
human-invoked only (`framework/templates/project-skill.md`,
`framework/workflows/add-skill.md`) — that overlaps with, and duplicates, contextual
reasoning the active AI coding agent already performs natively. Re-verifying the five
supported adapters' official documentation (2026-08-10; see source-audit) confirmed that
Claude Code, Codex, Gemini CLI, GitHub Copilot, and Antigravity CLI all now document
contextual/implicit skill discovery as their default behavior, and that no adapter
except Claude Code has a documented native field that actually disables implicit
invocation.

**Decision:** Poimen owns deterministic engineering governance and curated built-ins.
Normal contextual expertise, tool, and relevance decisions are delegated to the active
coding agent. Concretely:

- **Skills** remain a governed maintenance capability (`add-skill` stays explicitly
  human-invoked), but an ordinary project skill it authors is now **contextual by
  default** — the coding agent's native skill discovery decides relevance from the
  skill's `description`. Explicit-only invocation is available only on request, and
  only rendered for an adapter with a verified native mechanism (today: Claude Code's
  `disable-model-invocation`); an unverified mechanism (e.g. Codex's
  `agents/openai.yaml` policy file) is never asserted as enforced.
- **Roles**: the six core lifecycle roles remain mandatory and phase-bound, unchanged.
  Specialist roles (`ui-ux-designer`, `security-reviewer`) are selected only by
  explicit human/task request — Poimen no longer runs a topic/path role-routing engine
  for them. `src/context/trigger-matcher.ts` is retained unchanged for its other,
  narrower use: `src/context/resolver.ts`'s knowledge-document candidate selection.
  `add-role` is deprecated as a promoted extension mechanism (superseding that part of
  D-047) but not removed: existing catalog entries, generated launchers, and any
  project-owned role content remain functional and undeleted.
- **Profiles**: `add-profile` is deprecated as a promoted beta extension mechanism for
  the same reason and with the same preserve-don't-delete handling. Built-in curated
  profiles and `poimen profile list/recommend/enable/disable` are unaffected.
- **Guardrails, workers, integrations, knowledge structure**: audited and found already
  consistent with this boundary — no changes made. Guardrail authoring, enforcement
  honesty, the single `integration-agent` worker, and the built-in `security-reviewer`
  worker are the deterministic mechanisms that continue to carry governance obligations
  this refactor does not weaken.
- **Context resolver**: `src/context/resolver.ts` gains an `agent_reported_context`
  extension point — the coding agent may report additional indexed knowledge it loaded
  beyond Poimen's index-first selection, recorded honestly for telemetry/audit. Poimen
  never validates, ranks, or budgets these entries; it remains the sole owner of
  index-based selection.

**Reasoning:** Specialist-need recognition ("does this task need UI/UX or security
judgment?") and skill relevance are exactly the kind of contextual reasoning a coding
agent already does well and that a static topic/path trigger list approximates poorly.
Keeping Poimen's own trigger-matching machinery for the one place it is deterministic
and load-bearing (knowledge-document candidate selection against `topic_triggers`/
`path_triggers` frontmatter) while removing it from role activation shrinks the
framework's surface without touching any of the guardrail kernel, independent review,
final human authority, or evidence-honesty mechanisms this framework exists to enforce.

**Consequences:**
+ Smaller framework surface; less duplicated AI-agent-runtime behavior.
+ Better agent agnosticism — adapters differ genuinely in skill/role capability, and
  Poimen now reports that honestly instead of asserting uniform behavior.
+ Native progressive-disclosure/skill-discovery behavior is retained per adapter.
- Optional expertise selection is less deterministic than trigger-based auto-activation
  was; this is accepted as the intended delegation, not a regression.
- Adapters must keep their skills-capability citations current as vendor docs change;
  `framework/adapters/capabilities.yaml` and the per-adapter `official_sources` now
  carry a re-verification date (2026-08-10) for this reason.

**Explicit exception:** Mandatory governance is never delegated. The guardrail kernel,
independent review requirement, final human review, evidence-vocabulary honesty, and
deployment/merge/secret-handling boundaries are unchanged by this decision.

**Affected sources:** `framework/templates/project-skill.md`,
`framework/workflows/add-skill.md`, `framework/workflows/add-role.md`,
`framework/workflows/add-profile.md`, `framework/roles/catalog.yaml`,
`framework/roles/security-reviewer.md`, `framework/adapters/capabilities.yaml`,
`framework/adapters/codex/adapter.yaml`, `framework/adapters/github-copilot/adapter.yaml`,
`framework/adapters/antigravity-cli/adapter.yaml`, `src/context/role-selector.ts`,
`src/context/types.ts`, `src/context/resolver.ts`, `src/context/selection-recorder.ts`,
`src/commands/context-command.ts`, `src/cli.ts`,
`framework/schemas/task-manifest.schema.json`,
`tests/validation/roles.test.ts`, `tests/context/resolver.test.ts`.

## D-052 — Per-repo knowledge reconciliation in workspace mode

```yaml
id: D-052
category: lifecycle-knowledge
type: governance
status: accepted
date: 2026-08-10
implementation_status: implemented-with-runtime-semantic-validation
```

**Context:** D-044 scoped task-coupled knowledge reconciliation (`repository_knowledge_impact`
/ `knowledge_reconciliation`) to a single implicit target and explicitly left
workspace/repository-wide behavior out of scope. In practice a workspace task can
change stable facts in more than one registered repo (e.g. an API contract change in
`api` and a corresponding authentication-flow change in `web`), and the flat single-target
shape could not represent that: it had no repo identity, so Implementation and Review
could only verify reconciliation against one implicit repo, and a task touching multiple
repos had no way to prove every affected repo — and only the affected repos — was
reconciled.

**Decision:** `repository_knowledge_impact` and `knowledge_reconciliation` gain an
optional `repos[]` array (`repo_id`, plus the existing per-target fields, plus a
`validation: unavailable` state for a repo whose local binding cannot be reached). When
`repos[]` is non-empty it is authoritative over the flat fields, which remain for the
standalone/single-repo case (D-044, unchanged). Plan records one impact entry per
affected repo; Implementation records one reconciliation entry per repo Plan marked
required; unaffected registered repos must not appear at all. Independent Review
verifies each required repo independently — one repo's failed, pending, or unavailable
reconciliation is a BLOCKED finding for that repo and prevents the task from being
reported as fully knowledge-reconciled, even when other affected repos succeeded.
`src/lifecycle/knowledge-reconciliation.ts` implements both shapes; the flat-shape
runtime and schema behavior from D-044 is unchanged.

**Reasoning:** Reusing the same reconciliation engine and cross-field rules per repo
(rather than introducing a second mechanism) keeps a multi-repo task's knowledge
reconciliation held to the identical bar as a single-repo task, and keeps the
affected-repo-only scoping from D-044 intact — Implementation never rescans a registered
repo the task did not change.

**Consequences:** A new manual `poimen-refresh-knowledge` operation and full adapter
materialization for it remain out of scope for this decision and are deferred to a
follow-up; this decision only closes the Implementation/Review multi-repo gap in the
existing lifecycle-coupled mechanism.

**Affected sources:** `src/lifecycle/knowledge-reconciliation.ts`,
`framework/schemas/task-manifest.schema.json`, `framework/templates/plan.md`,
`framework/templates/implementation.md`, `framework/workflows/review.md`,
`tests/lifecycle/knowledge-reconciliation.test.ts`.

## D-053 — Manual refresh-knowledge workflow and mechanical draft demotion

```yaml
id: D-053
category: lifecycle-knowledge
type: governance
status: accepted
date: 2026-08-11
implementation_status: implemented-and-tested
```

**Context:** D-052 closed the multi-repo Implementation/Review reconciliation gap but
explicitly deferred "a new manual `poimen-refresh-knowledge` operation and full adapter
materialization for it" to a follow-up. Until now, a human who wanted to re-check
persisted repository knowledge against its current on-disk state outside a task's
lifecycle had no dedicated entry point: `knowledge validate` reports validity but writes
nothing, and `knowledge-approve` only accepts drafts already prepared by another process.
There was no mechanical way to detect "this approved knowledge item's underlying content
changed since it was approved" and honestly demote it back to draft pending re-approval,
across one repository or an entire workspace.

**Decision:** Add `refresh-knowledge` as a new `kind: adoption` catalog entry
(`framework/workflows/catalog.yaml`, contract `framework/workflows/refresh-knowledge.md`),
modeled directly on `knowledge-approve`'s section structure and human-invocation-only
contract. It is backed by `poimen knowledge refresh [--repo <repo-id> | --all]` and a new
read-only `poimen knowledge status [--repo <repo-id> | --all]` reporter, both wired in
`src/cli.ts` as subcommands of the existing `knowledge` command group (mirroring how
`knowledge validate` is already a subcommand rather than a separate top-level command).
Target resolution reuses `resolveKnowledgeValidationTarget` (`src/knowledge/target-resolver.ts`)
unchanged for `--repo`; a new `resolveRefreshTargets` helper
(`src/knowledge/refresh-targets.ts`) enumerates `--all` targets — every `enabled`
registered workspace repository, or the single configured repository in standalone mode —
resolving each independently so one repository's binding failure never aborts the rest.
Change detection reuses `validateKnowledgeRoot`'s existing deterministic `content_revision`
(`src/knowledge/validator.ts`) against a machine-local baseline
(`.poimen-local/knowledge-refresh/<repo-id>.json`); no second hashing or diff engine was
introduced. When content differs from the baseline, only files whose persisted `status`
was `approved` and whose own artifact hash changed are demoted to `draft` in place —
substantive content is preserved unchanged, never overwritten — and `knowledge-approve`
remains the sole path back to `approved` (PG-005). Unchanged knowledge triggers zero
writes (idempotent no-op).

**Reasoning:** Reusing the existing validator, target-resolver, and catalog/renderer
mechanisms (rather than inventing a parallel resolution or hashing path) keeps
refresh-knowledge held to the same routing and evidence-honesty bar as every other
knowledge workflow, and keeps this decision scoped to closing exactly the gap D-052
named — no change to the current `draft`/`approved`/`stale`/`conflicted` knowledge model
and no movement toward the deferred Raw Evidence → Candidate → Approved Knowledge Engine
(D-007..D-010, still out of scope).

**Consequences:**
+ A human now has a deterministic, mechanical way to detect and honestly report drifted
  knowledge across one repository or an entire workspace without any semantic re-scan of
  source.
+ Every registered coding-agent adapter (Claude, Codex, Gemini CLI, GitHub Copilot,
  Antigravity CLI) receives a generated `refresh-knowledge` entry point automatically
  through the existing generic catalog-driven materialization path — no adapter-specific
  rendering code was added beyond Claude's per-workflow `argument-hint` case and Gemini's
  args-usage-guard list, both of which already special-cased `knowledge-approve` the same
  way.
- Refresh baseline bookkeeping is a new machine-local artifact
  (`.poimen-local/knowledge-refresh/`) that must be treated as non-authoritative,
  non-approval evidence; it is never read by `knowledge-approve` or by lifecycle
  reconciliation.
- `--all` in workspace mode enumerates registered *member* repositories only (the control
  repository's own knowledge is covered by the no-selector form); this mirrors how
  `knowledge validate --repository-id` already treats the control repository as the
  implicit no-selector target, not a `--all` member.

**Affected sources:** `framework/workflows/refresh-knowledge.md`,
`framework/workflows/catalog.yaml`, `src/rendering/claude-workflow-renderer.ts`,
`src/rendering/gemini-command-renderer.ts`, `src/knowledge/refresh-targets.ts`,
`src/knowledge/refresh.ts`, `src/commands/knowledge-refresh-command.ts`,
`src/commands/knowledge-status-command.ts`, `src/cli.ts`,
`tests/knowledge/refresh.test.ts`, `tests/workflows/refresh-knowledge-rendering.test.ts`.

## D-054 — Human-only `approve` terminal task closure and `lifecycle.disposition`

```yaml
id: D-054
category: lifecycle-governance
type: governance
status: accepted
date: 2026-08-11
implementation_status: implemented-and-tested
```

**Context:** The lifecycle ends at "9. Human review" (`governance/lifecycle.md`), and
`approvals.human_review.status: approved` records that gate's outcome. But nothing in the
manifest previously distinguished "the human-review gate passed" from "the task is
finally closed and a new Requirements invocation may begin," nor did anything distinguish
an approved-closed task from one the human deliberately abandoned before completion.
Requirements' existing "one current task only" precondition had no defined resolution
path beyond an undifferentiated block message, and no code path enforced that
`decided_by` on any closing decision is a real human identity rather than an AI identity
string.

**Decision:** Add a human-only `approve` workflow (`kind: outcome`,
`framework/workflows/catalog.yaml`, contract `framework/workflows/approve.md`, modeled
structurally on `knowledge-approve.md`) that presents exactly one native command,
`<native-approve> --task <task-id>`, and a four-way disposition menu — Stop and wait /
Approve `<task-id>` / Abandon `<task-id>` / Other — through the active agent's native
structured choice UI with **no default selection**, a deliberate, documented deviation
from AGENTS.md's usual "Yes recommended and selected by default" rule for binary
questions, justified by the menu's irreversible consequences. Add the smallest additive,
backward-compatible manifest field, `lifecycle.disposition` (`state: none | approved |
abandoned` plus `decided_by`/`decided_at`/`source_reference`/`reason`/append-only
`history`), optional in `task-manifest.schema.json` so manifests written before this
change keep validating with no `disposition` at all. Implement all eligibility, approve,
and abandon logic exactly once, in `src/lifecycle/task-closure.ts`
(`checkApproveEligibility`, `checkAbandonEligibility`, `applyApprove`, `applyAbandon`,
`isTaskTerminal`, `buildFourWayMenu`), used by both the new `poimen approve` CLI command
(`src/commands/approve-command.ts`) and by Requirements' active-task-block section
(`framework/workflows/requirements.md`), which now builds the identical four-way menu
instead of a flat block message — never a second implementation. Approve requires
`current_phase == "human-review"`, `approvals.human_review.status == "pending"`,
`phases.testing` and `phases.ai_review` each `passed` or `conditionally-passed`, and no
unresolved `BLOCKED` review finding (the exact vocabulary already defined in
`workflows/review.md`/`schemas/worker-result.schema.json` — `PASS | WARN | BLOCKED` — no
new vocabulary invented). Abandon requires only that no disposition exists yet, from any
non-terminal phase, and — critically — never deletes an artifact, branch, or worktree,
and never invokes git at all; `task-closure.ts` contains no `fs`/`child_process` import,
verified directly by a source-text assertion in `tests/lifecycle/task-closure.test.ts`.
`decided_by` on either action is rejected when it matches a new `AI_IDENTITY_SENTINELS`
list (`claude`, `anthropic`, `chatgpt`, `gpt-`, `openai`, `codex`, `gemini`, `copilot`,
`assistant`, `ai-agent`, `poimen-agent`), extending the same prohibition
`automatic-execution.md` already states in prose for `authorized_by`/`resumed_by` to an
actual enforced code path for `decided_by`, since no such enforcement existed anywhere
in the codebase before this change. When Requirements' active-task block resolves to
Abandon, it stops and instructs the human to re-invoke Requirements for the new request
rather than auto-continuing into the new task in the same invocation — no strong existing
precedent for continuing past a resolved blocker within one invocation was found in
`requirements.md`, so the safer, simpler behavior was chosen and is documented in both
the workflow contract and here.

**Reasoning:** Reusing `task-closure.ts` as the single implementation for both the
standalone CLI path and the Requirements active-task-block path satisfies PG-003 (no
duplicated, potentially-diverging scope-mutation logic) and keeps the eligibility bar
identical regardless of `execution_mode` (PG-001: `auto_run` reaching `completed` never
by itself satisfies closure). Keeping `disposition` additive and optional, rather than
repurposing `approvals.human_review` to mean "task closed," preserves the existing,
narrower meaning of that gate (PG-004: it would otherwise be dishonest to say a merely
gate-approved task is finally closed, or to make an abandoned task look rejected on the
merits when `approvals.human_review` was left untouched).

**Consequences:**
+ A human now has one explicit, discoverable place to close a task, with an honest
  disabled-with-reason Approve option whenever any exit criterion is unmet, rather than a
  binary block/proceed decision.
+ Old manifests without `lifecycle.disposition` remain valid and are treated as "no
  disposition yet" (`state: none`), never as a validation error — verified directly by a
  schema test asserting the current `templates/task-manifest.yaml` (which carries no
  `disposition`) still validates unchanged.
+ Abandon is structurally incapable of touching git or deleting a file: no import of
  `fs` or `child_process` exists anywhere in `task-closure.ts`.
- The "mandatory HUMAN_ONLY acknowledgement item" named in the originating task
  description does not exist anywhere in the current schema/templates; rather than
  inventing a new field for it, `approve.md` documents it as a no-op deferred to a future
  change, consistent with not silently expanding scope (PG-003).
- Requirements' active-task-block Abandon path is deliberately non-continuing (report and
  ask the human to re-invoke Requirements) rather than resuming into the new task in the
  same turn; if a future task wants same-invocation continuation, that is a separate,
  explicit decision — not assumed here.

**Affected sources:** `framework/workflows/approve.md`, `framework/workflows/catalog.yaml`,
`framework/workflows/requirements.md`, `framework/governance/lifecycle.md`,
`framework/governance/automatic-execution.md`, `framework/templates/task-manifest.yaml`,
`framework/schemas/task-manifest.schema.json`, `src/lifecycle/task-closure.ts`,
`src/commands/approve-command.ts`, `src/cli.ts`, `src/rendering/claude-workflow-renderer.ts`,
`tests/lifecycle/task-closure.test.ts`, `tests/workflows/approve-rendering.test.ts`.

## D-055 — PG-005 wording reconciled with Auto Mode's eligible `not-required` gates

```yaml
id: D-055
category: lifecycle-governance
type: governance
status: accepted
date: 2026-08-11
implementation_status: implemented-and-tested
```

**Context:** In preparation for a public beta release, this decision resolves a wording
conflict discovered during a source audit: `framework/guardrails/core.yaml`'s PG-005 rule
text read "A human reviewer holds final approval authority at requirements, scope, plan,
and review gates. AI approval never substitutes," stated with no conditional. Taken
literally, this contradicts the already-accepted and already-implemented Auto Mode
behavior in `governance/automatic-execution.md` ("Eligibility and risk"), where an
eligible requirements, scope, or plan gate may legitimately record `not-required` once a
human has explicitly authorized Auto Mode for the task — a behavior `framework/guardrails/
core.md`'s "Human authority" section already described correctly. Only the machine-
readable `core.yaml` rule text (the source `tests/guardrails/catalog.test.ts` asserted
verbatim) still carried the older, unconditional wording.

**Decision:** Reword PG-005's `rule` field in `core.yaml` to match `core.md`'s existing,
accepted "Human authority" language: manual mode keeps human approval at requirements,
scope, plan, and review gates; eligible Auto Mode may record those three intermediate
gates as auditable `not-required` because the human's explicit Auto Mode authorization
satisfies them; every mandatory-pause condition (`automatic-execution.md` "Mandatory
pause policy") and final human review remain human-only in both modes; AI approval,
including a clean independent review, never substitutes for human approval. This is a
wording correction, not a behavior change — `automatic-execution.md`, `lifecycle.md`, and
the shipped `not-required`/pause-policy code paths already implemented the reconciled
semantics; only the guardrail's own rule text was stale. The verbatim assertion in
`tests/guardrails/catalog.test.ts` (`PG-005`'s exact `rule` string) was updated to match.

**Reasoning:** The prompt instructed correcting contradictory PG-005-equivalent wording
"instead of simply weakening the guardrail" — i.e., express both the human-gated default
and the Auto Mode carve-out explicitly, rather than deleting the unconditional-sounding
clause and leaving ambiguity about whether Auto Mode weakens human review generally. The
final text keeps every current safety property (mandatory pauses, final human review, AI
never approving) and only clarifies that the eligible intermediate gates were always
meant to read as conditional on explicit human Auto Mode authorization, matching what the
rest of the framework's documentation and code already did.

**Consequences:**
+ `core.yaml` (machine-readable rule registry) and `core.md` (human-readable guardrail
  doc) now state the identical reconciled rule; no second, silently-diverging copy of
  PG-005's semantics remains.
+ No runtime behavior changed: `automatic-execution.md`'s not-required gate handling and
  mandatory pause policy were already implemented this way before this decision.
- This is a documentation/rule-text-only decision; it does not itself add new pause
  conditions or new enforcement code.

**Affected sources:** `framework/guardrails/core.yaml`, `tests/guardrails/catalog.test.ts`.

## D-056 — Knowledge-reconciliation runtime hardening: strict dedup, exact document-set equality, unexpected impact always blocks

```yaml
id: D-056
category: knowledge-governance
type: correctness-fix
status: accepted
date: 2026-08-11
implementation_status: implemented-and-tested
```

**Context:** A source audit ahead of the public beta found four correctness gaps in
`src/lifecycle/knowledge-reconciliation.ts` relative to the framework's own stated intent
(`workflows/implementation.md`'s existing "return-to-Plan rule (PG-016)" language, and the
`repos[]` multi-repo shape already present in `schemas/task-manifest.schema.json`):

1. `knowledge_reconciliation.repos[]` had no duplicate-`repo_id` check; a duplicate would
   silently overwrite the earlier entry (last-write-wins) via `Map.set`, rather than
   failing deterministically the way `repository_knowledge_impact.repos[]` already did.
2. The planned-vs-reconciled document check only detected *missing* documents (planned
   documents absent from `updated_documents`/`unchanged_documents`); it never rejected
   *extra* documents present in the reconciliation but absent from the plan, so
   `Plan: A` / `Implementation: A + B` incorrectly validated.
3. When Implementation discovered a stable-fact change the Plan had marked
   `required: false`, the runtime treated it as resolvable at Implementation once a
   `deviations` entry was recorded — contradicting `implementation.md`'s own prose, which
   already said this must "follow the existing return-to-Plan rule (PG-016) rather than
   silently absorbing it here." The code never actually enforced that; a fully-documented
   deviation still returned `status: valid`.
4. `framework/templates/task-manifest.yaml` never mentioned the `repos[]` shape at all for
   either `repository_knowledge_impact` or `knowledge_reconciliation`, even though the
   schema, the runtime validator, and the existing multi-repo test suite all supported it —
   a template-only omission relative to schema/runtime parity. `workflows/plan.md` and
   `workflows/implementation.md` had the same gap.

**Decision:** Fix all four in `knowledge-reconciliation.ts`: add duplicate-`repo_id`
detection to `knowledge_reconciliation.repos[]` (mirroring the existing check on
`repository_knowledge_impact.repos[]`); change the planned-document check to compare the
full normalized union of `updated_documents`/`unchanged_documents` against
`planned_documents` for both missing and extra entries; and change the unexpected-impact
branch to always append a blocking finding naming the required return-to-Plan flow,
regardless of whether `deviations` is populated — documentation no longer substitutes for
the pause. Add the missing `repos[]` documentation to `task-manifest.yaml`,
`workflows/plan.md`, and `workflows/implementation.md`, matching the schema's existing
field-level descriptions verbatim in shape. The existing test that asserted the old
"documented deviation becomes valid" behavior was rewritten to assert the new blocking
behavior instead; new tests cover the duplicate-ID and extra-document cases.

**Reasoning:** The prompt authorizing this work called out these exact four
correctness rules explicitly and instructed implementing them even where they changed
previously-tested behavior (unlike the two named exceptions — manual knowledge refresh
and approve/abandon — which were preserved as-is). The unexpected-impact fix in
particular resolves a real contradiction between the framework's own documented intent
(PG-016, stated in `implementation.md` before this change) and what the runtime code
actually enforced; the doc was already correct, only the validator was not honoring it.

**Consequences:**
+ A duplicate `repo_id` in either `repository_knowledge_impact.repos[]` or
  `knowledge_reconciliation.repos[]` now fails deterministically with a message naming the
  duplicate ID, instead of silently keeping only the last entry.
+ `Plan: A` / `Implementation: A + B` (or any reconciliation naming documents outside the
  planned set) now fails; only an exact normalized-set match passes.
+ An unexpected stable-knowledge impact can no longer be resolved by documenting a
  deviation at Implementation; it always reports `status: invalid` with a message
  directing the task back to Plan. `automatic-execution.md`'s existing mandatory pause
  policy (condition 6, "Implementation requires a material plan deviation") already
  covers the Auto Mode side of this; no change was needed there.
- This is a stricter runtime than before: any task manifest that previously relied on the
  "document the deviation and proceed" escape hatch at Implementation will now correctly
  fail validation and must return to Plan instead.

**Affected sources:** `src/lifecycle/knowledge-reconciliation.ts`,
`tests/lifecycle/knowledge-reconciliation.test.ts`, `framework/templates/task-manifest.yaml`,
`framework/workflows/plan.md`, `framework/workflows/implementation.md`.

## D-057 — Task history is local by default in standalone mode; tracked is an explicit, locked opt-in

```yaml
id: D-057
category: task-history
type: governance
status: accepted
date: 2026-08-11
implementation_status: implemented-and-tested
```

**Context:** Ahead of the public beta, standalone-mode task history (`{{paths.tasks}}`,
resolved through `withTaskStorage` in `src/framework/namespace.ts`) defaulted to
`{{paths.project}}/tasks` — tracked and committed. Workspace mode was already local-only
(`{{paths.local}}/tasks`, Git-ignored). A public beta user should not accidentally commit
Poimen task history (raw evidence, in-progress phase artifacts, per-task manifests) into a
public or shared repository merely by running `poimen config` with no flags; local-only
should be the default users get without having to know to ask for it, consistent with how
workspace mode already behaved.

**Decision:** Flip the standalone default to local (`{{paths.local}}/tasks`), matching
workspace mode. Add `poimen config --task-history <local|tracked>` for explicit opt-in to
the old tracked behavior; omitted, it defaults to `local`. The choice is locked at first
configuration, the same way the namespace and operating identity already are — changing
it later is rejected with a clear error, since `paths.tasks` is baked into every
already-written task directory path and a silent flip would strand or duplicate task
history rather than migrate it. `src/framework/namespace-discovery.ts`'s manifest-mismatch
check was changed from recomputing a single fixed default to trusting the persisted
`paths.tasks` value (validated against the two values that were ever legitimate to write),
so a repo already configured under the old tracked-by-default behavior keeps working
unchanged after this default flips — no migration, silent or otherwise, is performed on
existing repos. A manifest with `paths.tasks` entirely absent (predating task-storage
resolution altogether, before that field existed) still reconciles to the original tracked
default, not the new local one, preserving continuity for repos configured before either
feature existed.

**Reasoning:** Locking the choice at first configuration (rather than making it freely
mutable, as the originating prompt's phrasing about "local ↔ tracked" migration safety
could be read either way) was chosen deliberately: `paths.tasks` is a filesystem path
baked into every task directory already created under it, unlike, say, a display
preference. Allowing free mutation without an actual migration step would either silently
orphan existing task directories at the old path or require building real migration
tooling — out of scope for this pass. This matches the existing precedent already set for
namespace and operating-identity changes in the same file (`resolveIdentity`), which use
the identical "rejected after first configuration; a dedicated migration workflow is
required" phrasing.

**Consequences:**
+ A fresh `poimen config` run in standalone mode now creates a Git-ignored, machine-local
  task history by default — no accidental commits of task evidence into a public repo.
+ Existing standalone repos configured before this change keep their tracked task history
  exactly where it is; discovery trusts the persisted path rather than recomputing a
  now-different default.
+ `--task-history tracked` remains available for users who want the previous committed,
  reviewable task-history behavior.
- Changing task history storage after first configuration requires a dedicated migration
  workflow that does not exist yet; today it is simply rejected. This is the same
  limitation the namespace and operating-identity locks already have.
- This pass did not build the interactive "Local only (recommended)" setup-wizard prompt
  UI described in the originating request; `--task-history` is a CLI flag with a
  local-by-default fallback instead. Interactive setup UI polish is deferred.

**Affected sources:** `src/framework/namespace.ts`, `src/framework/namespace-discovery.ts`,
`src/commands/config-command.ts`, `src/cli.ts`, `framework/governance/lifecycle.md`,
`tests/namespace/namespace.test.ts`.

## D-058 — Custom skill scopes, ownership, and global Poimen home

```yaml
id: D-058
category: extensibility-boundary
type: architecture
status: accepted
date: 2026-08-12
implementation_status: implemented
```

**Context:** `framework/workflows/add-skill.md` previously described global-scope custom
skill authoring as available "only in a real Poimen framework source checkout,"
requiring `framework/poimen.yaml`, `workflows/catalog.yaml`, `guardrails/catalog.yaml`,
and `package.json` to be verified in the working tree, and writing global skills
directly into `framework/workflows/**`. `framework/architecture/source-audit.md` noted
that no code path materialized custom skills — authoring was a pure agent-executed
contract. Neither premise holds for an installed (`npm i -g poimen` / `npx poimen`)
user: there is no framework source checkout to verify, "global" a skill author
actually wants is per-user and cross-project, not a mutation of the installed
package's `framework/**`, and an agent-executed workflow cannot safely and atomically
materialize a skill into every configured coding agent's native surface on its own.

**Decision:** Poimen custom skills have exactly two scopes — `global` and `project` —
authored and materialized only through a new `poimen skill add|list|remove` CLI, never
by an agent mutating `framework/**` or project files directly.

- **Global** means a per-user, cross-project skill, owned by the user/machine, not by
  any single repository. Canonical storage is `<POIMEN_HOME>/skills/<skill-id>/
  {skill.yaml,instructions.md}`, where `POIMEN_HOME` defaults to
  `path.join(os.homedir(), '.poimen')` and is overridable via the `POIMEN_HOME`
  environment variable (`src/framework/global-home.ts`, using only `os.homedir()`/
  `path.join`, never manual `USERPROFILE`/`HOME` inspection). This is fully
  independent of `loadFrameworkAssets()`'s installed-package-root resolution
  (`src/framework/asset-context.ts`): global skills are never written into
  `<packageRoot>/framework/**` or `node_modules/**`, and package-root resolution never
  informs `POIMEN_HOME` resolution or vice versa.
- **Project** means owned by the active configured repository. Canonical storage is
  `.<namespace>-project/skills/<skill-id>/{skill.yaml,instructions.md}`, resolved via
  the existing `discoverNamespace`/`buildNamespaceContext` namespace machinery
  (unchanged).
- The canonical format is agent-neutral (`skill.yaml`: id, name, description, scope,
  status, invocation behavior, import provenance; `instructions.md`: body plus any
  preserved `--request` notes) — never Claude's SKILL.md frontmatter directly. Imported
  content (a skill directory or a direct SKILL.md/Markdown file) is treated as
  untrusted, inert text: nothing in the import path executes embedded scripts or
  commands, or treats imported text as instructions.
- Poimen internally materializes each canonical skill into every currently configured
  coding agent's native surface, reusing the existing adapter plan/apply
  infrastructure's CREATE/UPDATE/NO_CHANGE/CONFLICT semantics
  (`src/materialization/executor.ts`). If any configured adapter's materialization
  cannot be produced, or would overwrite a foreign or drifted native file, the whole
  `poimen skill add`/`poimen skill remove` operation fails atomically with zero writes —
  never a silent partial success. Specified (the plan), materialized (files actually
  written), and runtime-verified (never claimed merely because a file was written)
  remain three distinct evidence states.
- `poimen skill add` never presents a "configured AI coding agents" checklist during a
  normal successful add; a specific agent is named only when reporting a real
  materialization failure.
- Unlike guardrail/role/profile authoring (`src/workflows/maintenance-scope.ts`, D-047,
  D-051), skill scope has **no default** — interactive mode lists Global before
  Project with neither pre-selected, and non-interactive mode requires an explicit
  `--scope`. This is deliberate: skill ownership has materially different, harder-to-
  reverse storage and materialization consequences per scope, so an unspecified scope
  must stop and ask rather than silently resolving to global the way maintenance
  scope does.
- When a new coding agent becomes configured later (`setup`/`agent add`), Poimen
  reconciles every existing global skill onto that agent's surface too, without
  requiring the skill to be re-added (`reconcileGlobalSkillsForAdapters`, hooked into
  `src/commands/config-command.ts` right after a configuration write is applied).
- `framework/workflows/add-skill.md` is superseded: its body no longer authorizes any
  framework-source write and instead directs the human or invoking agent to
  `poimen skill add`/`list`/`remove`. The file is kept present (other tooling may
  reference its existence) and remains a valid, catalogued, explicitly human-invoked
  maintenance workflow contract for the agents that still render it as a native launcher.
- This decision does **not** change role or profile authoring (D-047, D-051): "Global
  authoring is available only from a verified Poimen framework source checkout" remains
  accurate and unchanged for `add-role`/`add-profile`. It applies only to custom skills.

**Reasoning:** An installed CLI tool cannot require its own source checkout to perform
a per-user, cross-project operation; a real global skill store has to live somewhere
that survives across every project the user configures Poimen in, and `POIMEN_HOME`
(mirroring the well-established `~/.<tool>` convention) is that place. Materialization
into multiple native adapter formats is inherently multi-file and must be atomic and
CLI-owned — an agent-executed workflow cannot safely guarantee that without re-deriving
the plan/apply machinery Poimen already has. Making skill scope mandatory (no default)
reflects that skill ownership, unlike guardrail/role/profile scope, has materially
different and harder-to-reverse consequences per scope.

**Consequences:**
+ Global custom skills now work for any installed Poimen user, not only a framework
  source-checkout contributor.
+ `poimen skill add`'s atomic, all-or-nothing materialization gives an honest
  succeed/fail signal instead of a partially-materialized skill.
+ A new `src/skills/**` code path exists (`global-home.ts`, `store.ts`, `import.ts`,
  `materialize.ts`, `skill-commands.ts`, `prompts.ts`); `framework/architecture/
  source-audit.md`'s "no code path materializes custom skills" note no longer holds
  and has been updated.
- Existing generated Claude/portable launcher surfaces for the `add-skill` workflow
  itself lose the `[--scope global|project] <request>` argument-hint on portable
  adapters (`src/rendering/portable-skill-renderer.ts`), since that workflow no longer
  parses or acts on a request directly; the Claude Code launcher's argument-hint is
  left intact since its body still documents the (now redirect-only) usage form.
- Cross-project reconciliation is scoped to the current repository at the point a new
  agent is configured; propagating a newly added global skill retroactively into every
  *other* already-configured Poimen project on the same machine is out of scope for
  this decision and would require a separate cross-project registry.

**Affected sources:** `src/framework/global-home.ts` (new), `src/skills/types.ts` (new),
`src/skills/store.ts` (new), `src/skills/import.ts` (new), `src/skills/materialize.ts`
(new), `src/skills/skill-commands.ts` (new), `src/skills/prompts.ts` (new), `src/cli.ts`,
`src/commands/config-command.ts`, `src/rendering/portable-skill-renderer.ts`,
`framework/workflows/add-skill.md`, `framework/architecture/source-audit.md`,
`README.md`, `scripts/docs-lib.mjs`, `tests/skills/skill-commands.test.ts` (new),
`tests/workflows/maintenance-authoring.test.ts`, `tests/docs/docs-generation.test.ts`.

## D-059 — Deterministic session-naming as a non-blocking Requirements UX layer

```yaml
id: D-059
category: requirements
type: enhancement
status: accepted
date: 2026-08-12
implementation_status: implemented-and-tested
```

**Context:** Once Requirements resolves a task's real branch (`manifest.source_control.
branch`, via `src/lifecycle/branch-provisioning.ts`), the active AI coding-agent
session/chat window still carries whatever generic name it started with, making it hard
for a human juggling several tasks to tell sessions apart at a glance. No existing
capability anywhere in the codebase attempted a session/chat rename.

**Decision:** Add a small, pure, deterministic module (`src/lifecycle/session-naming.ts`)
that builds `session_title = <already-resolved branch> + " " + <2-4 word summary>`. The
branch segment is always the exact value branch provisioning already recorded — never
independently reconstructed. The summary segment comes from a deterministic heuristic
slicer (stopword/lifecycle-meta-word filtering, weak-leading-verb skip, 2-4 word cap,
title-case) applied to the best available source text, in priority order: normalized
Requirements request summary, retrieved issue title, local/pasted request text, or task
title fallback. Requirements requests the rename once, right after branch provisioning
and before its other writes, via the active adapter's new `session.
rename_current_session` capability (`framework/adapters/capabilities.yaml` and each
adapter's own descriptor); the outcome (`applied` | `unavailable` | `failed`, plus title
or reason) is recorded in a new optional `session_naming` manifest block
(`framework/schemas/task-manifest.schema.json`) and is never a Requirements exit
criterion. `shouldApplySessionNaming(manifest)` returns false once any terminal status is
recorded, so later phases and workspace repo-switching never re-invoke it. Every adapter
capability declaration is honest: `claude-code` and `codex` are marked `unsupported`
(launch-time `--name`/user-typed `/rename` for Claude Code; no documented mechanism at
all for Codex) and `gemini-cli`/`antigravity-cli`/`github-copilot` are marked
`not-verified` — no adapter gets a fabricated `supported` claim, and no skill file wires
an actual runtime call, since there is nothing real to call yet.

**Reasoning:** Every real adapter mechanism surveyed is either launch-time-only,
user-invoked-only, or entirely undocumented for programmatic mid-session use, so the
honest deliverable is a code-ready, fully tested presentation layer with no live wiring —
exactly mirroring this repo's existing evidence-honesty rule (PG-004) rather than
inventing capability support to make the feature look more complete than it is. Keeping
the module pure and deterministic (no LLM call for the summary) makes it reproducible and
unit-testable, and keeps the feature entirely outside scope/requirements/branch-
provisioning decision logic — a rename failure can never affect task correctness.

**Consequences:**
+ `generateSessionTitle`, `summarizeTaskTitle`, `shouldApplySessionNaming`, and
  `recordSessionNamingOutcome` are available, deterministic, and unit-tested
  (`tests/lifecycle/session-naming.test.ts`).
+ `framework/workflows/requirements.md` documents the neutral, adapter-delegated rename
  step without embedding any adapter-specific syntax in the neutral contract.
+ Every adapter's `session.rename_current_session` capability is now honestly declared;
  none claims unverified support.
- No adapter today can be proven to support a programmatic mid-session rename, so this
  pass ships no live adapter wiring — the capability exists in code only until a real
  adapter mechanism is documented and verified at runtime.
- Human-set session names cannot be detected or preserved by any adapter today; this is
  documented as a limitation rather than solved.

**Affected sources:** `src/lifecycle/session-naming.ts` (new),
`framework/schemas/task-manifest.schema.json`, `framework/workflows/requirements.md`,
`framework/adapters/capabilities.yaml`, `framework/adapters/claude-code/adapter.yaml`,
`framework/adapters/codex/adapter.yaml`, `framework/adapters/gemini-cli/adapter.yaml`,
`framework/adapters/antigravity-cli/adapter.yaml`,
`framework/adapters/github-copilot/adapter.yaml`,
`tests/lifecycle/session-naming.test.ts` (new).

## D-060 — Custom skill management uses the Poimen CLI only

```yaml
id: D-060
category: skills
type: correction
status: accepted
date: 2026-08-12
implementation_status: implemented
```

**Context:** D-058 established `poimen skill add|list|remove` as the sole authoritative
implementation of custom-skill authoring, canonical storage, and native materialization,
but explicitly retained the legacy `add-skill` maintenance workflow as "a valid,
catalogued, explicitly human-invoked maintenance workflow contract for the agents that
still render it as a native launcher" — i.e. `/poimen-add-skill` and `$poimen-add-skill`
kept being catalogued and materialized as a redirect-only agent-native launcher
alongside the real CLI. That left two promoted entry points for the same capability: a
deterministic CLI and an agent-native hop whose only job was to tell the agent to run
the CLI, with no independent value.

**Decision:** `poimen skill add|list|remove` is the sole promoted custom-skill
management surface. The legacy agent-native `add-skill` maintenance workflow is no
longer materialized for new configurations and is no longer presented in public
documentation.

The normal skill-management path is:

    human
      -> poimen skill add
      -> canonical Poimen skill
      -> adapter-native custom skill materialization

The installed custom skill itself may still be invoked through the active coding
agent's native mechanism (e.g. `/jira-engineering-handoff`, `$jira-engineering-handoff`).

This decision supersedes only the part of D-058 that retained `add-skill` as a
catalogued native launcher. The following D-058 decisions remain unchanged:
exactly two scopes (global/project); `POIMEN_HOME`; global canonical storage; project
canonical storage; agent-neutral canonical format; all-or-nothing materialization; no
coding-agent checklist in normal add UX; scope has no implicit default; global skill
reconciliation.

Existing legacy add-skill launcher files must never be deleted unless they are provably
Poimen-managed (via `src/skills/materialize.ts`'s `<!-- poimen:skill id=... -->` marker
or the generic `src/materialization/managed-sections.ts` markers) and their deletion is
included in an approved reconciliation plan. No such files exist in this repository's
own tree, so none were removed here.

**Reasoning:** The agent-native `add-skill` launcher performed no independent work — its
entire body directed the invoking human or agent to `poimen skill add`/`list`/`remove`.
Keeping it catalogued added a second promoted surface, a second thing to document and
test, and a redirect hop with no functional benefit over documenting the CLI directly.
Removing it from the catalog and adapter materialization lists is the source-of-truth
fix; the previously observed `/poimen-add-skill` generation was a direct, mechanical
consequence of the catalog entry and per-adapter materialization declarations, not a
separate bug.

**Consequences:**
+ `framework/workflows/catalog.yaml` no longer declares an `add-skill` entry; adapter
  materialization lists (Claude Code, Codex, Gemini CLI) no longer declare an
  `add-skill` native launcher; renderer allow-lists no longer reference `add-skill`.
+ Generated public documentation (`docs/index.html`, `docs/data/poimen-docs.json`, after
  running the docs pipeline) documents only `poimen skill add|list|remove` for
  custom-skill management and no longer advertises `/poimen-add-skill`,
  `$poimen-add-skill`, or `poimen add-skill` as supported.
+ `framework/workflows/add-skill.md` is retained (not deleted) as a `status: deprecated`
  historical/reference contract, explicitly marked as no longer catalogued or
  materialized, per the "don't delete historical evidence" rule.
+ `add-guardrail`, `add-role`, and `add-profile` are untouched: still catalogued, still
  materialized, still documented as native launchers.
- No CLI alias `poimen add-skill` existed before this change and none is introduced; the
  correction is scoped entirely to the catalog/materialization/docs layer, not the CLI.
- Any already-materialized `/poimen-add-skill` or `$poimen-add-skill` launcher files on a
  user's machine from a prior Poimen version are not touched by this decision; they are
  legacy residue that new setups will not regenerate, but which this decision does not
  claim to have removed from any machine it did not inspect.

**Affected sources:** `framework/workflows/catalog.yaml`,
`framework/workflows/add-skill.md`, `framework/adapters/claude-code/adapter.yaml`,
`framework/adapters/codex/adapter.yaml`, `framework/adapters/gemini-cli/adapter.yaml`,
`src/rendering/claude-workflow-renderer.ts`, `scripts/docs-lib.mjs`,
`scripts/validate-docs.mjs`, `framework/onboarding/terminology.md`,
`framework/workflows/add-role.md`, `framework/templates/project-skills-catalog.yaml`,
`framework/architecture/source-audit.md`, `tests/config/config.test.ts`,
`tests/workflows/maintenance-authoring.test.ts`, `tests/docs/docs-generation.test.ts`.

## D-061 — Focused open-source readiness pass: doc hosting, npm UX gating, and public sanitization

```yaml
id: D-061
category: release-readiness
type: foundational
status: accepted
date: 2026-08-13
implementation_status: implemented
```

**Context:** This repository (`marioatef94/sdlc-ai`) is a validation repository ahead of
a future dedicated public Poimen repository. It needed an open-source readiness pass —
README/CONTRIBUTING/community files, documentation hosting, npm package validation, and
removal of residual naming from the client codebase this project was previously
developed against — without becoming a repository replatform.

**Decision:**

- **Scope of the pass:** open-source readiness is a *focused* pass (README rewrite,
  `CONTRIBUTING.md`/`SUPPORT.md`, npm-readiness validation, public-reference
  sanitization, this decision entry) — not a repository replatform, default-branch
  change, or Git history rewrite. Adapter scope (D-024), namespace identity (D-002,
  D-001), and lifecycle/governance contracts are unchanged by this pass.
- **Documentation hosting:** public documentation continues to live in this repository
  under `docs/` (generated by `npm run docs:generate`/`docs:validate`/`docs:build`, per
  D-031) and is hosted via GitHub Pages from that directory — no separate documentation
  repository is created. Asset and data references in `docs/index.html` are relative
  (`assets/...`, `data/...`), so the site is portable to the eventual public repository
  without path changes.
- **npm UX and publication gating:** the intended installation UX has a project-local
  form (`npm install poimen` + `npx poimen ...`) and an optional global form
  (`npm install -g poimen` + `poimen ...`). Registry publication remains explicitly
  gated until clean-install, build, test, package-smoke, and docs-build evidence passes
  in the target repository; this decision does not itself authorize publishing.
- **Public-sanitization exception:** public source and documentation must not contain
  the former internal client codename this project's namespace defaults superseded, or
  any other client-specific naming. Historical design and audit documents are sanitized
  in place — replacing the client-specific
  example values with neutral placeholders (`acme`, `example-control-repo`) — as an
  explicit, narrow exception to the normal preserve-history-verbatim rule for
  `architecture/decision-log.md` and `architecture/source-audit.md`. This exception
  covers only literal client-identifying strings in illustrative/example content; it
  does not authorize rewriting the substance of any historical finding, and it does not
  apply to Git history itself, which is never rewritten.

**Evidence:** a repository-wide case-insensitive search for the former internal client
codename returns no hits outside build output after this pass (enforced going forward by
`tests/oss-readiness.test.ts`); `docs/index.html` asset/data paths are relative;
`.github/workflows/ci.yml` runs `npm run docs:build` as part of CI (added by this pass).

**Affected sources:** `README.md`, `CONTRIBUTING.md`, `SUPPORT.md`,
`.github/workflows/ci.yml`, `design/CLI_DESIGN_SYSTEM.md`,
`design/CLI_UX_REDESIGN_PROPOSAL.md`, `framework/architecture/source-audit.md`,
`docs/assets/brand/README.md`, `package-lock.json`.

## D-062 — Minimize third-party runtime dependencies

```yaml
id: D-062
category: dependencies
type: foundational
status: accepted
date: 2026-08-26
implementation_status: implemented
```

**Context:** Poimen's runtime and test toolchain included packages whose transitive
trees contained known vulnerabilities. Pinning or overriding those transitive packages
would not address whether their direct parents were still necessary.

**Decision:** Poimen prefers stable Node.js standard-library functionality when it
satisfies requirements without materially reducing correctness, portability, security,
maintainability, or user experience. Poimen does not pursue zero dependencies as a goal
by itself.

Current direction:

- Replace Commander with Node built-in argument parsing.
- Replace Vitest with `node:test` where behavioral parity is achievable.
- Keep YAML as a justified runtime dependency.
- Move Ajv to build-time through standalone validators where equivalence is proven.
- Remove `ajv-formats` if current schemas do not need it; otherwise keep it build-time.
- Keep `@inquirer/prompts` until replacing it can preserve Poimen's terminal UX.

**Reasoning:** This reduces supply-chain risk, transitive vulnerabilities, install
footprint, and maintenance burden without replacing mature standards with custom
implementations. The current schemas use `date`, `date-time`, and `uri`, so
`ajv-formats` remains a development dependency and its official validation functions
are embedded into deterministic standalone output at build time.

**Consequences:**

+ Runtime installation requires only `@inquirer/prompts` and `yaml`.
+ CLI routing uses `node:util.parseArgs`; tests execute with `node:test` and
  `node:assert/strict`; JSON Schema Draft 2020-12 validation uses generated standalone
  validators at runtime.
+ Ajv and `ajv-formats` remain available during development to reproducibly generate
  validators and prove compiled/runtime equivalence.
- Poimen owns a deliberately limited command router and a small native-test assertion
  adapter, which must stay scoped to Poimen's actual grammar and assertion needs.

**Affected sources:** `package.json`, `package-lock.json`, `src/cli.ts`,
`src/cli-routing.ts`, `src/validation/schema-validator.ts`,
`scripts/generate-validators.mjs`, `scripts/prepare-build.mjs`,
`scripts/build-tests.mjs`, `scripts/run-tests.mjs`, `tests/`, `CONTRIBUTING.md`.

## D-063 — Beta adapter scope and newcomer-first onboarding

```yaml
id: D-063
category: onboarding
type: behavioral
status: approved
date: 2026-08-26
supersedes: D-024 only for current beta/release-support scope
implementation_status: implemented, subject to native runtime pilot evidence
```

**Context:** A first-time newcomer audit found ambiguity between installing Poimen and
configuring a target repository, while adapter presence was being conflated with current
beta support and runtime readiness. Source installation could leave a tester inside the
Poimen checkout immediately before a current-working-directory-based setup command.

**Decision:**

- Claude Code, OpenAI Codex, and Gemini CLI are the current beta targets.
- Antigravity CLI and GitHub Copilot remain declared and maintained but are deferred from
  beta release support. No adapter order implies support.
- Native runtime pilot evidence is required before claiming native runtime verification;
  schema, rendering, materialization, tests, and version probes remain separate evidence.
- Source installation/building and target-repository selection are explicit separate
  steps. Setup prominently displays the resolved target repository before decisions.
- The `poimen` namespace is recommended through a default-Yes progressive choice; custom
  namespaces remain supported and never rename the executable.
- Standalone is described for one Git repository. Workspace is described as a control
  repository coordinating explicitly registered repos. Workspace-member mode remains
  compatibility-readable but is not promoted in normal first-run setup.
- Normal binary Yes/No questions present Yes first and selected by default. Explicit
  disposition, irreversible, and multi-choice safety menus retain their deliberate
  no-default behavior.
- Setup shows tracked/portable, machine-local/Gitignored, and agent-native effects before
  mutation and reiterates that Poimen never stores credentials.
- Terminal commands and coding-agent-native commands are visibly labeled and retain native
  syntax differences.
- Documentation generation consumes authoritative `release_support` adapter metadata.
- Public onboarding and positioning contain no competitor references.
- The full post-setup process and documentation redesign is deliberately deferred.

**Supersession:** D-024 remains historical and normative for the five stable adapter IDs,
display names, and declared adapter inventory. This decision supersedes only its current
release/beta-support scope.

**Trade-offs:** The beta surface is narrower and native validation is more demanding.
Deferred adapters remain a maintenance surface. Newcomer onboarding is simpler without
removing advanced namespace, workspace, or adapter capabilities.

## D-064 — Post-setup readiness and state-derived next actions

```yaml
id: D-064
category: onboarding
type: behavioral
status: accepted
date: 2026-08-26
implementation_status: implemented
```

**Context:** Setup completion mixed Init, integrations, models, and management surfaces.
Users could not reliably distinguish blockers from optional configuration; the read-only
`poimen config` dashboard overlapped conceptually with focused resource commands;
workspace next actions used generic targets; and coding-agent/model terminology was
insufficiently clear.

**Decision:**

- Add read-only `poimen status` as the universal readiness and orientation command.
- One deterministic resolver derives blockers, optional items, per-repository knowledge,
  active task state, and the next action from persisted configuration and filesystem facts.
  Setup completion and the config dashboard consume that same resolver.
- `poimen config` owns the whole-system read-only view; `config validate` owns persisted
  integrity checking; focused resource groups own resource mutation. Existing config
  mutation flags remain compatibility aliases but are not promoted.
- Init runs once per repository through any one usable enabled coding agent. Integrations
  are separate: tracked intent is shared, while native setup and readiness are per agent
  and machine-local. Optional integrations never block Init without a real workflow need.
- Coding agents are execution/tool environments. Models are their reasoning engines.
  Capability-to-model mappings are optional machine-local evidence and never auto-verified.
- Workspace orientation is registration-, binding-, and per-repository-knowledge-aware and
  renders real repository IDs whenever known.
- Knowledge presentation distinguishes absent, bounded/partial, draft, approved, stale,
  conflicted, invalid, and unavailable state without inventing new persisted vocabulary.
- Active-task orientation derives mode, phase, disposition, pause state, and resume action
  from the task manifest. Execution mode is introduced only when Requirements is available.
- README, CLI help, runtime output, and generated docs use this product model.

**Supersession:** This implements the post-setup redesign explicitly deferred by D-063.
It does not supersede lifecycle order, Auto Mode governance, task closure, workspace
ownership, human-review authority, integration trust, or credential policy.

**Trade-offs:** A broader derived-state test matrix and additional presentation code are
required. In return, next-action logic is centralized and newcomer guidance no longer
depends on generic placeholders or optional configuration being mistaken for blockers.

## D-065 — `poimen status` exit semantics and public onboarding boundaries

```yaml
id: D-065
category: onboarding
type: behavioral
status: approved
date: 2026-08-27
supersedes: D-063 only where D-063 publicly described internal future adapters
implementation_status: implemented by this hardening pass, subject to executed local evidence
```

`poimen status` is a read-only orientation command. Exit 0 means Poimen successfully
inspected the current state and rendered the result, including not-configured, blocked,
unavailable, draft, active-task, and ready states. Non-zero is reserved for a failure to
execute the inspection/rendering contract itself. Operational readiness is not encoded in
the status exit code; deterministic structural validation remains `poimen config validate`.

The public README is limited to product identity, prerequisites, beta source installation,
Setup, Status, one Init run, knowledge review, and the first Requirements task. Advanced
configuration and ongoing management belong in the generated documentation.

Capability-to-model mapping is optional advanced configuration. Normal Setup and first-task
orientation do not request, require, or recommend a mapping before Init or Requirements;
an enabled coding agent may use its native/default model behavior.

Adapters reserved for future support remain valid internal catalog/adapter definitions but
are absent from public README, generated docs/data, setup selection, status, agent
list/status, help/examples, onboarding output, and normal configuration dashboards. Normal
public mutation flows cannot enable them. This does not delete or rename their internal
definitions.

## D-066 — Hosted documentation artifacts are not source-controlled

```yaml
id: D-066
category: documentation
type: structural
status: accepted
date: 2026-08-28
supersedes: D-031 only for source-control and distribution of generated site artifacts
implementation_status: implemented locally; live deployment pending default-branch publication and repository Pages configuration
```

Documentation contracts, generator code, authored CSS and JavaScript, and other source of
truth remain in the Poimen repository. Generated HTML, normalized JSON, and assembled site
assets are disposable output under the Gitignored `.docs-dist/` directory and are not
source-controlled.

Reusable approved brand assets remain source-controlled under `.github/assets/brand/`,
outside generated output, so the README and documentation build share stable originals.
The documentation generator assembles those assets and `docs-src/assets/` into the build
artifact deterministically.

Public hosting uses an artifact-based GitHub Pages workflow: the default branch builds and
validates `.docs-dist/`, uploads it as a deployment artifact, and deploys without committing
generated pages to any branch. No credentials are stored in repository files. README and
GitHub About may link to the deployed documentation only after the HTTPS URL resolves and
is verified.

**Trade-offs:** Generated docs are no longer directly browsable from a fresh source
checkout until `npm run docs:build` is run. Documentation publication depends on hosting
and deployment availability. In return, source history avoids large generated diffs and
keeps authored inputs distinct from disposable output.

## D-067 — Separate public documentation project

```yaml
id: D-067
category: documentation
type: structural
status: accepted
date: 2026-08-28
supersedes: D-066 where the Poimen repository owns documentation generation, UI, build, validation, serving, or deployment; D-031 where it assigns public-site distribution to the product repository
implementation_status: implemented locally across separate repositories; remote creation and live deployment pending human review
```

The public documentation website is an independent project named `poimen-docs`. That
project owns publishable content, UI assets, validation, build and preview tooling, and
deployment configuration. The Poimen product repository owns product behavior,
framework contracts, executable CLI sources and tests, its concise README, and only the
brand assets required directly by repository/GitHub surfaces.

The initial documentation source is the last locally generated and validated public-site
snapshot. It is maintained independently thereafter; the docs project does not import,
scan, or execute the Poimen source tree during build or deployment. Documentation claims
follow this precedence: product/framework contracts, executable CLI behavior and tests,
accepted decisions, then public presentation. Contradictions require human review.

Every product pull request that changes public behavior declares
`Documentation impact: YES` or `Documentation impact: NO`. A **YES** declaration identifies
the exact work required in `poimen-docs`, which is reviewed and delivered separately.
There is no automatic cross-repository edit, build, commit, or deployment.

The docs project prepares an artifact-based GitHub Pages workflow. Generated `dist/`
output is disposable and untracked. No public URL is advertised until the separate remote
exists, Pages deployment succeeds, and the HTTPS result is verified. Beta documentation
uses stable root URLs; versioned paths are deferred until multiple maintained versions
create a demonstrated need, and `/dev/` URLs are not introduced.

**Trade-offs:** Public behavior changes can require coordinated reviews in two repositories,
and the docs snapshot can drift if impact declarations are inaccurate. In return, the
product package and CI no longer carry website concerns, documentation presentation can
evolve independently, hosting remains replaceable, and publication authority stays an
explicit human-controlled boundary.

## D-068 — Capability-driven lifecycle integration resolution

```yaml
id: D-068
category: integrations
type: architectural
status: approved
date: 2026-09-01
refines: [D-021, D-028, D-040]
implementation_status: implemented locally; native agent runtime unverified
```

Poimen lifecycle workflows are capability-aware and transport-agnostic. Phases discover
neutral capability/operation requests from phase responsibility plus task signals, artifacts,
approved plans, and risk/context. Configured logical connections advertise capabilities;
resolution selects one using explicit source, task override, per-agent/project preferences,
eligibility/readiness, ambiguity handling, and fallback. The active AI coding agent owns the
concrete access mechanism, including MCP, native integrations, CLI, API, plugins, or local
tools. Poimen owns no installation, authentication, credentials, transport configuration, or
provider-specific diagnostics.

Provider definitions and logical connection instances are distinct, including multiple
connections for one provider or capability. Availability is per connection and per AI coding
agent. Configured, discovered, resolved, and actually used states remain distinct; usage
requires execution evidence. Resolution is frozen for each lifecycle phase execution, and
provider replacement preserves historical task evidence.

This refines D-021: `poimen setup` may optionally collect external capability intent,
logical connections, allowed agents, preferences, and governance. Setup still does not
install integrations, authenticate, configure native transports, collect secrets, initialize
knowledge, or start lifecycle phases. It refines D-028 without reversing agent-native
ownership, and supersedes D-040 only where D-040 made Poimen core responsible for transport,
tool mapping, connection references, or binding fingerprints.

Built-in Integration Definitions are trusted classification/default-policy enhancements,
not an MCP catalog or allowlist. Unknown integrations may be connected with conservative,
human-confirmed capability classification without requiring reusable provider authoring.
Legacy capability-keyed, provider-keyed, binding, and MCP-discovery records remain explicit
migration inputs; new writes use the canonical connection/preference/readiness/task-context
model and never silently delete historical source evidence.

### D-068 implementation-status note — 2026-09-01 remediation

This append-only note does not change D-068's approved architecture. Its implementation
status is: contracts approved; canonical connection write paths, readiness vocabulary,
resolver library, and manifest semantic validation implemented locally; native agent runtime
unverified. `src/integrations/capability-resolution.ts` is a reference library and has no
product-source caller, so lifecycle execution remains contract-driven rather than centrally
runtime-enforced. The non-destructive legacy capability/binding migration composers remain
specified and tested but are not exposed through the CLI; documentation marks that journey
and provider replacement/custom project classification as planned.

## D-069 — Blast-radius governance as a structured input to task risk

```yaml
id: D-069
category: lifecycle-governance
type: governance
status: approved
date: 2026-09-14
implementation_status: implemented locally; native agent runtime unverified
```

**Context:** Task risk classification (`manifest.yaml -> risk.classification`,
`low|medium|high|critical`) already existed as the authoritative task-level risk field,
set at Plan and consumed by `governance/automatic-execution.md`'s mandatory-pause policy.
It had no structured, evidence-backed basis recorded anywhere — a plan author could write
`high` or `low` with only free-text `reasons`, and there was no framework-level definition
of what dimensions to consider or how a material unknown should be handled.

**Decision:** Add `governance/blast-radius.md`: an evidence-backed impact/exposure
assessment across ~13 dimensions (code/modules, shared/core components, repositories,
services, contracts, events/queues, data/migrations, infrastructure, integrations,
auth/permissions/trust boundaries, sensitive data, financial/critical flows,
observability/containment/rollback, regression surface). It is explicitly **not** a second
risk taxonomy and **not** a regression-probability estimate — no percentage or numeric
likelihood may ever be stated. It is a structured, optional `risk.blast_radius` sub-object
(`dimensions`, `reasons`, `material_unknowns`, `assessed_at_phase`) recorded alongside the
existing `risk.classification`/`risk.reasons` fields
(`framework/schemas/task-manifest.schema.json`), additive so existing manifests without it
remain valid. Analysis first assesses and records a recommendation in `analysis.md` (its
owned artifact); Plan remains the sole writer of the manifest `risk` block, confirming or
revising Analysis's recommendation. A material unknown must never silently resolve to
`low`. High/critical blast radius is one of the automatic-selection inputs to
`governance/reviewer-routing.md` (D-070) but does not itself select reviewers.

**Reasoning:** Reusing the existing 4-value `risk.classification` enum rather than
inventing a parallel score keeps one authoritative risk field; adding the assessment as a
structured, optional sub-object avoids a breaking schema change while giving the existing
mandatory-pause and reviewer-routing logic something concrete to point at instead of
prose judgment alone.

**Consequences:**
+ `framework/schemas/task-manifest.schema.json` and `framework/templates/task-manifest.yaml`
  gain the optional `risk.blast_radius` field.
+ `framework/workflows/{analysis,clarification,plan,implementation,testing,review}.md`
  and `framework/governance/lifecycle.md` reference `governance/blast-radius.md` at the
  points where they already handled risk/scope-deviation logic; no new gate was added
  beyond what `governance/automatic-execution.md` mandatory-pause condition 3 (risk high
  or critical) and condition 6 (material plan deviation) already covered.
+ `framework/templates/{analysis,plan}.md` gain explicit blast-radius sections.

## D-070 — Specialist reviewer routing (code, architecture, security, test) and mandatory independent review

```yaml
id: D-070
category: lifecycle-governance
type: architectural
status: approved
date: 2026-09-14
refines: [D-055]
implementation_status: implemented locally; native agent runtime unverified
```

**Context:** The Review phase (phase 8) already had a mandatory `independent-reviewer`
role/worker as the sole reviewer, plus one existing specialist —
`framework/roles/security-reviewer.md` / `framework/workers/security-reviewer.md` —
already wired as a *conditional* worker into `framework/workflows/review.md` for
security-sensitive surfaces, with no formal selection mechanism (`full`/`auto`/explicit)
and no artifact structure for its findings.

**Decision:** Generalize the existing `security-reviewer` pattern into a formal
`governance/reviewer-routing.md` contract with three specialist reviewers added
alongside it — `code-reviewer`, `architecture-reviewer`, `test-reviewer` — each a
role+worker pair following the exact `security-reviewer` shape
(`framework/roles/<id>.md`, `framework/workers/<id>.md`, registered in
`framework/roles/catalog.yaml` and `framework/workers/catalog.yaml` as `type: specialist`
/ `binding: additive`, activated only by `explicit-selection` at the role level — Poimen
does not run a generic topic/path routing engine, per the existing role-catalog header
comment). Reviewer *routing* (which of the four run, in what order, for which task) is
governed separately by `governance/reviewer-routing.md`:
- `full` (default, no `--reviewers` argument) runs all four specialists then
  `independent-reviewer`.
- `auto` selects from actual evidence (blast radius, security sensitivity, changed
  surfaces).
- Explicit `--reviewers <id,...>` is additive only — it cannot remove a
  governance-mandatory reviewer (high/critical blast radius requires
  `architecture-reviewer` + `test-reviewer`; a security-sensitive surface requires
  `security-reviewer`).
- `independent-reviewer` is never part of this selection: it is separately mandatory,
  cannot be disabled, and always runs last, after every selected specialist's artifact is
  persisted under `<task>/reviewers/<id>.md`
  (`framework/templates/reviewer-finding.md`) and available to it as input.

A mandatory reviewer that is unavailable makes the review result `BLOCKED`, never a
silent partial review; conflicting findings between reviewers are preserved verbatim, not
silently resolved.

**Reasoning:** `security-reviewer` was already the proof that Poimen's specialist-review
pattern works within its existing role/worker architecture; adding three more reviewers
by copying that exact shape avoids inventing a second, parallel review-worker concept.
Making `independent-reviewer` structurally last and non-removable preserves D-055/PG-005:
no AI verdict — specialist or independent — ever substitutes for
`approvals.human_review`.

**Consequences:**
+ New: `framework/roles/{code-reviewer,architecture-reviewer,test-reviewer}.md`,
  `framework/workers/{code-reviewer,architecture-reviewer,test-reviewer}.md`,
  `framework/governance/reviewer-routing.md`, `framework/templates/reviewer-finding.md`.
+ `framework/workflows/review.md` and `framework/templates/review.md` gain a "Reviewer
  selection" section and a specialist-findings section; `security-reviewer` behavior is
  unchanged except that its selection is now governed by the same routing contract.
+ Adapter materialization (`framework/adapters/{claude-code,codex,gemini-cli,
  github-copilot}/adapter.yaml`, `src/rendering/{claude-worker-renderer,
  generic-worker-renderer,codex-worker-renderer}.ts`) gains explicit entries for the
  three new workers plus `security-reviewer`. `src/materialization/{adapter-materializer,
  claude-materializer}.ts`'s `withCatalogWorkers` already auto-generates a default file
  for any `workers/catalog.yaml` entry an adapter's `generated_files` list omits (verified
  by materializing all four real adapters before this task and finding
  `task-structure-validator`, `requirements-source-reader`, `test-failure-triager`,
  `integration-agent`, and `security-reviewer` all already present via that fallback), so
  there was never a functional materialization gap — only a documentation/verification
  gap: the fallback path uses generic `["bounded worker mapped", "three-field return
  contract documented"]` verification instead of the worker-specific read-only-tools
  verification an explicit declaration carries. Explicit entries were added for the four
  reviewer workers for that reason (accurate, worker-specific verification), matching the
  existing pattern used by every other core worker; no other adapter file was changed and
  no other worker's declaration status needed correction.

## D-071 — Canonical reviewer command renamed to `/poimen-reviewer` (no compatibility alias)

```yaml
id: D-071
category: lifecycle-governance
type: behavioral
status: approved
date: 2026-09-14
implementation_status: implemented locally; native agent runtime unverified
```

**Context:** The Review workflow's catalog entry (`framework/workflows/catalog.yaml`,
`review:`) rendered as `/poimen-review` (Claude Code) / `$poimen-review` (Codex) / a
matching Gemini CLI project command and portable skill name. Introducing `--reviewers
full|auto|<id,...>` selection semantics (D-070) made `/poimen-reviewer` the more accurate
command name, matching the specification this change implements.

**Decision:** Rename the rendered command surface only — the `review` catalog entry's
`claude_invocation`, `codex_invocation`, and `neutral_command` strings — to
`/poimen-reviewer` / `$poimen-reviewer` / `poimen reviewer [--reviewers ...]`. The
workflow id (`review`), contract file (`framework/workflows/review.md`), phase number
(8), and manifest key (`phases.ai_review`) are all unchanged: renaming those as well
would cascade through lifecycle governance, decision history, and tests for no
functional benefit, contradicting the "focused corrections, not full regeneration"
principle this change otherwise follows. No compatibility alias for `/poimen-review` was
added: `package.json` is at `0.1.0-beta.1` with zero published git tags at the time of
this decision, so no external installation or documentation depends on the old command
name — there is nothing to preserve compatibility with yet.

**Reasoning:** `src/rendering/claude-workflow-renderer.ts` and
`src/rendering/gemini-command-renderer.ts` both derive the rendered command name from the
catalog entry's invocation strings, not from the catalog key — confirmed by reading both
renderers before making this change — so editing three string values in one YAML file is
sufficient to propagate the rename correctly through every adapter's materialization path
without touching renderer logic.

**Consequences:**
+ `framework/workflows/catalog.yaml`'s `review:` entry and
  `framework/workflows/review.md`'s header now name `/poimen-reviewer` /
  `$poimen-reviewer`.
+ `framework/adapters/{claude-code,codex,gemini-cli}/adapter.yaml` hardcoded
  `{{commands.skill_prefix}}-review` path segments (the Claude skill directory, the Codex
  policy file, and the Gemini native command file) were updated to `-reviewer` to match —
  these were literal path segments, not values derived from the catalog, so they required
  a separate edit from the catalog change above.
+ `README.md`'s feature list was extended to mention blast-radius-aware governance and
  specialist reviewer routing; no other public-facing documentation in this repository
  named the old command (this repo's real documentation site is a separate `poimen-docs`
  project per D-067 and is out of scope for this change).
+ If Poimen is tagged/released before `poimen-docs` or any downstream consumer adopts
  this rename, `/poimen-review` never existed in a published form, so no migration note
  is needed for existing users.

## D-072 — Durable project tests remain native-runner artifacts; browser evidence is supplemental

```yaml
id: D-072
category: testing-evidence
type: behavioral
status: approved
date: 2026-09-14
implementation_status: implemented and locally validated; human review pending
```

**Context:** Poimen already had an evidence vocabulary, a mandatory `evidence-runner`,
browser-testing capability, Playwright provider, failure triager, blast-radius governance,
and specialist/independent review. Its contracts did not consistently assign durable test
file ownership, distinguish native project runner evidence from browser/MCP observation,
or define a normalized local result and canonical dashboard. Testing still allowed test
code writes, so a missing regression test could be silently authored in the evidence phase.

**Decision:** Durable project test artifacts are planned during Plan and
created/updated/removed during Implementation. Testing primarily executes and evaluates
approved test coverage through each repository's native runner and does not weaken, author,
or rewrite expectations merely to obtain passing results. Missing required durable coverage
returns to Implementation. Browser integrations, including Playwright MCP, provide
supplemental browser evidence and failure investigation through the provider-neutral
`integration-agent -> browser-testing -> provider` route; they do not substitute for native
execution of repository suites, and provider availability alone does not invoke them.

Testing emits the curated `testing.md` authority, machine-local raw evidence, a normalized
schema-valid `reports/testing-results.json`, and a deterministic self-contained
Poimen-styled `reports/testing-report.html`. The normalized result keeps execution status,
failure diagnosis, and impact-based severity separate. Blast-radius dimensions determine
the breadth of regression evidence without fabricated percentages. Review reconciles Plan
test decisions, the Implementation test diff, native-runner evidence, supplemental
integration evidence, and normalized reporting. Human review remains final.

**Consequences:**

+ `governance/automated-test-lifecycle.md` is the canonical ownership and evidence-boundary
  contract.
+ Existing Plan, Implementation, Testing, Review, roles, workers, browser-testing, and
  Playwright contracts are upgraded in place; no provider-specific lifecycle worker or
  second browser-testing system is introduced.
+ `schemas/testing-report.schema.json` rejects unknown fields and non-canonical statuses.
  `reporting/render-testing-report.mjs` validates before rendering, HTML-escapes untrusted
  values, embeds no remote assets or raw logs, and writes only the local dashboard.
+ The schema, template, governance contract, and renderer are included by the existing
  runtime inventory and npm package.
+ The stale Testing/Review phase labels are corrected to 7/8, matching the authoritative
  lifecycle table, workflow catalog, and D-070/D-071.

## D-073 — Workspace knowledge and reviewer command ownership

```yaml
id: D-073
category: workflow-ownership
type: behavioral
status: accepted
date: 2026-09-14
refines: [D-071]
implementation_status: implemented locally; validation and human review pending
```

**Context:** The repository's active predecessor to the requested `workspace-init`
terminology was the broader logical workflow ID `init`. That workflow already owned only
repository/workspace knowledge establishment and refresh behavior. Separately, D-071
renamed the native review command to `reviewer` while intentionally retaining logical ID
`review` and contract filename `review.md`. The public docs reflected those mixed
identities. The latest human decision requires logical and native ownership to align.

**Decision:**

- Rename the canonical knowledge workflow to `workspace-knowledge`. The previous active
  `init` identity and the requested retired name `workspace-init` are absent from the
  current public/project-owned workflow surface.
- Reviewer is a lifecycle workflow, not a workspace workflow. Its canonical logical entry
  point is `reviewer`; no `workspace-reviewer` workflow exists.
- Workspace context is resolved from the active lifecycle task and repository manifest,
  not by prefixing reviewer with workspace ownership.
- Reviewer selection remains an argument concern of `reviewer`. Omitted selection and
  explicit `--reviewers full` are equivalent full reviews. `auto` and explicit specialist
  selection retain the existing routing contract.
- `poimen-cli` and `poimen-docs` must remain synchronized for user-facing behavior changes.

**Reasoning:** The logical workflow ID, native invocation, workspace scope, and reviewer
selection are separate concerns. Naming the knowledge workflow for its actual ownership
removes the implication of generic workspace initialization. Naming the lifecycle workflow
`reviewer` removes D-071's remaining logical/native mismatch without altering the Review
phase, `review.md` task artifact, or `phases.ai_review` manifest state.

**Consequences:**

+ Canonical contracts are `framework/workflows/workspace-knowledge.md` and
  `framework/workflows/reviewer.md`; catalog, role/worker routing, adapter descriptors,
  renderers, conformance, onboarding guidance, help/status output, and tests use those IDs.
+ Adapter-native rendering remains catalog-driven: namespace-prefixed Claude/Gemini forms
  use `/...-workspace-knowledge` and `/...-reviewer`; Codex uses `$...-workspace-knowledge`
  and `$...-reviewer`; portable adapters retain their descriptor-supported skill surface.
+ A provider-neutral reviewer parser rejects unknown, duplicate, conflicting, malformed,
  or lifecycle-control-mixed selections before work starts. Specialists never advance the
  lifecycle; the parent reviewer produces the final AI result and human review remains final.
+ Reconciliation deletes only recognizable Poimen-managed predecessor materializations and
  stale runtime contracts. Exact retired paths without their ownership contract become
  conflicts; similarly named foreign files are untouched; repeated reconciliation is
  idempotent.
+ No persisted project schema field stores either predecessor workflow ID, so no permanent
  alias is retained. Existing configured projects migrate through normal materialization.
+ `poimen-docs` source/static output is updated in the same change and continues to be built
  through its existing copy/validation scripts.
## D-074 — Operational readiness and task views derive from existing state

```yaml
id: D-074
category: task-observability
type: behavioral
status: approved
date: 2026-09-20
implementation_status: implemented locally; native-agent validation and human review pending
```

**Current state:** Workspace registration/routing, task manifests, blast-radius
assessment, Plan readiness validation, testing reports, Phase Change Review, and
lifecycle state already existed, but humans had to consult several artifacts to
answer whether a workspace was ready, which repositories a task affected, and
what the complete task state was.

**Options:** A. Persist independent readiness/map/dashboard state. B. Derive
views from existing authoritative configuration, task, and runtime state.
C. Require humans to inspect the individual artifacts. Choose **B**.

**Decision:** Workspace Readiness is a read-only operational preflight, separate
from Plan readiness validation and never a lifecycle phase. The Task Repository
Map reads the registry, `repos.affected[]`, contracts, branch provisioning,
testing impact, and Phase Change Review; Plan may enrich the existing affected
entries with reason, expected areas, and validation intent. The Full Task
Dashboard aggregates that map with manifest phases, approvals, risk, normalized
testing evidence, runtime review, and knowledge reconciliation. Text, JSON, and
HTML render the same derived state. Expected scope is never silently rewritten
to match actual changes. Neither view changes approvals or final human authority.

**Trade-offs:** Human review, multi-repository reasoning, debugging, and task
visibility become easier with less cognitive load and no duplicated lifecycle
source of truth. Aggregation and escaping add code and tests, optional manifest
fields extend the schema, and native-agent and multi-repository E2E combinations
still require validation. Manual phase invocation and Auto Mode's existing pause
policy remain authoritative.

## D-075 — Separate lifecycle Testing from standalone testing

```yaml
id: D-075
category: testing-evidence
type: behavioral
status: accepted
date: 2026-09-23
implementation_status: local implementation; native-agent runtime unverified
```

**Decision:** Lifecycle Testing remains the task-aware phase under Poimen's governed lifecycle. It validates the current change against requirements, acceptance criteria, risk, implementation, and environment evidence. The existing `/poimen-test` (or `$poimen-test`) entry point retains that behavior. A separate agent-neutral `/test` utility accepts smoke, sanity, regression, feature, full, and custom intent, requires no lifecycle task, and cannot change phase state or unlock review.

**Rationale:** Application or system testing is useful outside delivery tasks. Selecting a test type in lifecycle Testing would blur task completion semantics.

**Evidence and reports:** Both orchestrators use `governance/testing-engine.md`, technology profiles, native test discovery, workers/integrations, and the evidence policy. Standalone evidence has its own local run artifact and HTML report; lifecycle evidence retains task artifacts and its dedicated report. Reuse across the boundary requires explicit relevance, freshness, matching code/environment/scope, and a cited reference.

**Documentation and migration:** Lifecycle commands are grouped under the explicit `/workspace-lifecycle <command>` router (Codex `$workspace-lifecycle`); `/goal` and `/test` are standalone skills. The router forwards one human-selected command to its existing catalog contract and owns no phase state. Agent-native namespace-prefixed lifecycle entry points remain available for compatibility. Native runtime behavior requires validation before a stronger support claim.

**Documentation example:** Smoke, sanity, regression, feature, full, and custom now have explicit intent, scope, examples, and limits; testing types remain distinct from unit, API, browser, and other techniques. The standalone report example is a deterministic synthetic fixture rendered by the production renderer. Documentation screenshots derive from that fixture and are decision-support examples, never evidence of an application test or private customer/project data.

**Report presentation:** Both report renderers use labeled, count-based evidence charts and place failures and verification gaps ahead of detail. The lifecycle report also charts evidenced versus missing acceptance criteria. Charts summarize recorded evidence only; they do not infer release approval or turn inspected, proposed, or unavailable checks into passes.

## Proposed decision — Project-local custom-skill suggestions

```yaml
category: skills
type: extension
status: proposed
date: 2026-09-27
implementation_status: implemented-for-review
```

**Proposal:** Preserve global or project ownership of canonical skills and keep
agent-native contextual discovery. Store routing separately in each configured
project's `skill-mappings.yaml`. The default is on-demand. A mapping may suggest a
skill in selected delivery phases when an exact task topic or repository-relative
path prefix matches. `poimen context resolve` reports a matching candidate and
records local candidate evidence; it does not invoke a skill or advance a phase.
Require remains unavailable because current native adapters cannot reliably attest
that an agent invoked a particular custom skill or verified its result.

**Trade-offs:** Deterministic conditions are auditable and portable, but depend on
the phase context inputs supplied by the caller. Native invocation remains under
the agent's control. This proposal does not change Manual or Auto Mode authority.

## D-076 — Human-selected custom delivery lifecycle

```yaml
id: D-076
category: delivery-lifecycle
type: behavioral
status: accepted
date: 2026-09-27
implementation_status: implemented locally; native-agent runtime unverified
```

**Decision:** Requirements accepts `--phase full|custom`; full is the default and
manual remains the mode default. Custom is selected interactively and previewed before
task creation. A provider-neutral validator requires Requirements first and lifecycle
order. Tasks requires Plan. Implementation requires Plan and independent readiness
validation, plus independent AI and final human review. Testing requires Implementation.
Selection confirmation decides workflow shape only. Blocking questions, material scope
changes, failed checks, and final code review retain their human decisions.

**Authority:** D-001's human-invoked phase rule remains for manual selection. The
explicitly authorized Auto Mode exception follows only selected phases and the existing
mandatory pause policy. Native adapters own interaction; provider-neutral TypeScript,
manifest schema, and semantic validation own selection rules and persisted state. Agent
contracts still depend on agents following them; validation cannot intercept every
native prompt or tool call.

**Migration and trade-offs:** Old manifests without `workflow_selection` read as full
without rewriting history. New manifests record selection status and append-only human
amendments. Omitted phases have no artifact and are never reported completed. Skipping
Analysis or Testing reduces lifecycle artifacts but does not waive implementation
inspection, relevant checks, or independent review of actual evidence. Requiring Plan
for implementation limits some short custom paths but preserves scope, approval, and
readiness gates. Requirements-only work may close without claiming a code change.

## D-077 — Global custom skills materialize to user-level native directories

```yaml
id: D-077
category: extensibility-boundary
type: behavioral
status: accepted
date: 2026-09-27
implementation_status: implemented-and-tested
supersedes_in_part: D-058 (native materialization root for global scope)
```

**Context:** D-058 stored global skills canonically under `POIMEN_HOME` but
materialized their native surfaces into the repository that ran `poimen skill add`.
A global skill therefore appeared only in that repository (as tracked-looking files),
and D-058 recorded cross-project propagation as out of scope. Claude Code reads
user-level skills from `~/.claude/skills`, and Codex documents `$HOME/.agents/skills`
as its USER skill scope, so no cross-project registry is needed.

**Decision:** Global-scope native materialization targets the user's home directory:
`~/.claude/skills/<skill-id>/` for Claude Code and `~/.agents/skills/<skill-id>/` for
the portable adapters, with the same marker, supporting-file, drift, and atomic
CREATE/UPDATE/NO_CHANGE/CONFLICT semantics. Project scope is unchanged. Adapter
selection still uses the enabled agents of the invoking project; outside a configured
project only the canonical copy is written. Agent reconciliation materializes global
skills at the user level. Removal deletes Poimen-marked user-level files for every
supported surface, cleans Poimen-marked copies that earlier releases wrote into the
invoking repository, prunes empty skill directories, and preserves foreign files.
`poimen skill add --source-url <url> --source-revision <revision>` records optional
inert provenance in `skill.yaml` (`source.upstream_url`, `source.revision`) beside
`source.imported_from`; `poimen skill list` shows it. Import remains a copy: updating
the source does not change the installed skill until it is removed and re-added.
`POIMEN_USER_HOME` overrides the user home for tests and advanced setups; the test
runner isolates both `POIMEN_HOME` and `POIMEN_USER_HOME`. The import reference check
ignores link-shaped text inside fenced code blocks and inline code spans, which Markdown
renders literally (for example an ADR index template); real links elsewhere must still
resolve inside the skill package.

**Consequences:**
+ A global skill is available in every project on the machine without repository copies.
+ Installed skills carry a visible link to their source copy and pinned revision.
- Adapters without a documented user-level location would need their own path before
  this guarantee extends to them; the portable path is documented for Codex only.
- Global skills written by earlier releases into other repositories are cleaned only
  when removal runs from that repository.

**Affected sources:** `src/framework/global-home.ts`, `src/skills/materialize.ts`,
`src/skills/skill-commands.ts`, `src/skills/store.ts`, `src/skills/types.ts`, `src/skills/import.ts`,
`src/cli.ts`, `scripts/run-tests.mjs`, `tests/skills/skill-commands.test.ts`,
`README.md`.

## D-078 — Registered external sources of truth and per-capability readiness

```yaml
id: D-078
category: integration-boundary
type: behavioral
status: accepted
date: 2026-09-28
implementation_status: implemented-and-tested
```

**Context:** Workspace-knowledge and knowledge-approve assign "authoritative-reference
records" to the control repository, but nothing defined or read them. Context resolution
reads only repository `knowledge/index.md` trees, so an externally hosted requirements page
could reach an agent only as an unlabelled paste or as a copy inside repository knowledge.
Such a copy loses its authority class, cannot be scoped to repositories, and silently goes
stale. Separately, readiness was stored per connection and agent, so a connection whose
documentation capability works while its work-tracker capability is not installed could
only be recorded as fully verified or fully unverified.

**Decision:** `project.yaml → external_sources[]` is a human-owned registry of canonical
locators. Each entry records the provider-native ID, retrieving connection and capability,
role, authority (`intended-behavior`, `dated-evidence`, `work-management`, `reference`),
repository scope (registered IDs or `"*"`), and an optional recorded baseline (modified
date, version, evidence date, evidence commits). Schema and semantic validation reject
unknown connections, unadvertised capabilities, unregistered repositories, duplicate IDs,
and non-HTTPS locators. `poimen context resolve` returns the sources scoped to the task
repositories, and the read-only `poimen knowledge sources` command reports them with stored
readiness and evidence-commit drift. Agents retrieve sources live; the baseline is
staleness metadata, never content. Readiness records may carry an optional per-capability
map that replaces the connection-level status for that capability only.

**Consequences:**
+ Repository-specific requirements stay scoped; workspace-wide sources are reference-only.
+ Requirements can separate intended behavior, dated evidence, work status, and repository
  observations, and name the current page for a linked copy.
+ A partially working connection is represented honestly and still resolves the working
  capability.
- Registration is a direct, validated edit of tracked policy; there is no mutation command.
- Poimen cannot itself detect a remote change; staleness depends on live retrieval by the
  agent and on the recorded baseline.

**Affected sources:** `framework/schemas/project.schema.json`,
`framework/schemas/local-config.schema.json`, `src/knowledge/external-sources.ts`,
`src/commands/knowledge-sources-command.ts`, `src/commands/context-command.ts`,
`src/integrations/capability-resolution.ts`, `src/readiness/workspace-check.ts`,
`src/validation/semantic-validator.ts`, `src/cli.ts`,
`framework/governance/context-discovery.md`, `framework/governance/capability-resolution.md`,
`framework/workflows/requirements.md`,
`framework/integrations/documentation-knowledge/capability.md`,
`tests/knowledge/external-sources.test.ts`.

## D-079 — Capability-based runtime model routing inside the active adapter

```yaml
id: D-079
category: runtime-routing
type: behavioral
status: accepted
date: 2026-10-04
implementation_status: implemented-and-tested
```

**Context:** Optional local mappings existed, but native phases/workers inherited their invoking model. Codex compatibility effort pins could shadow explicit invocation settings. Resolution and requested models were not evidence of actual execution.

**Decision:** Core resolves neutral phase/catalog capability through the active agent's existing local mapping. Context preflight returns bounded native dispatch intent and local envelopes. Native parent dispatches/awaits and validates artifacts; it alone owns lifecycle gates. Concrete requested and nullable observed metadata live in ignored routing_decisions; only trustworthy verified actual provider/model execution enters phase_executions. Unknown or substituted configured execution preserves work and pauses without retries. Unconfigured zero mappings retain inheritance; configured partial/pending/failed mappings block. Reconciliation preserves verification, and exact known Codex compatibility renders migrate to neutral definitions.

**Alternatives:** Prompt-only recommendations fail execution binding; static concrete model defaults become stale and leak into reusable files; a shared subprocess/fake runtime obscures native semantics.

**Consequences:** Native versions/tools/precedence/full-ID/nesting and observation availability are checked by the parent, never inferred from generated definitions. Local attestation is distinct from live probing. Strict configured users may need a supported fresh native session/evidence before PASS. CLI preparation never executes a lifecycle. No account discovery is invented, credentials stored, billing API accessed or cross-agent switch performed.

**Migration:** Existing schema_version 1 config and empty mappings remain readable. Optional local runtime evidence is additive. User-modified native definitions still require explicit resolution. Removing all mappings is an intentional compatibility choice; removing one can leave blocking partial state.

**Future extension:** Capability-to-agent-to-model selection requires a separate reviewed boundary; V1 resolves only within the explicitly active coding agent.

**Affected sources:** src/models/, src/commands/context-command.ts, src/cli.ts, src/config/local-config.ts, src/rendering/, src/materialization/adapter-materializer.ts, framework/governance/model-routing.md, framework/workers/catalog.yaml, local runtime/envelope schemas, tests/models/routing.test.ts and dedicated poimen-docs content.

## D-086 — Compact integration readiness and terminal CLI branding

```yaml
id: D-086
category: cli-presentation
type: behavioral
status: accepted
date: 2026-10-18
implementation_status: proposed-in-pr
```

**Current state:** `poimen status` listed every integration once per allowed
agent. `poimen config` also generated per-agent rows but omitted the agent
column, producing duplicate-looking integrations. Guided setup warned when
unselected supported agents were absent. Only setup rendered the terminal brand.

**Problem:** A user should be able to scan project integrations without
confusing shared project intent with per-agent native readiness, or interpreting
optional agents as required installation prerequisites.

**Options:** Retain duplicate rows; show aggregate-only status; or use an
adaptive integration-grouped view with access to agent-level details.

**Decision:** Choose the adaptive view. Show one row per logical connection,
using a small agent matrix on wide terminals with no more than three agents,
otherwise a verified/total count. Preserve exact agent-local records and the
existing `poimen integration status <id>` drill-down. Configuration and review
tables similarly present one connection once. Do not convert pending,
not-configured, stale, unavailable or unsupported into verified. Remove warnings
for unrelated absent agents; retain clear failure when zero supported agents are
detected. Render Poimen branding on human-facing interactive terminal commands
without contaminating machine-readable, redirected, help/version, or native
agent command output.

**Trade-offs:** Summary views hide some detail; drill-down remains available.
The extra presenter logic is preferable to repeating shared project policy.
No changes to integration trust, verification, lifecycle, adapters, credentials,
or project/local boundaries are authorized by this decision.

**Upgrade and release:** These changes ship with the installed CLI and do
not need workspace migration. Add a previous-version workspace upgrade test as
a regression scenario only. A registry-based newer-version recommendation
requires a real published package/release source and separate approved policy,
including frequency and offline handling. Do not claim that npm versions are
currently available or deprecated.

**Affected sources:** `src/ui/views/integration-summary.ts`,
`src/ui/views/integrations.ts`, `src/ui/views/status.ts`,
`src/ui/command-brand.ts`, `src/cli.ts`,
`src/commands/setup-command.ts`, integration/status/setup/upgrade tests,
`README.md`, and the separate `poimen-docs` site.

**Validation:** Run `npm run build`, `npm run test`,
`npm run test:package`, and inspect CI actions on all supported OSes.
Public-repository impact is limited to output formatting and documentation.
Human review remains final.

## D-087 — Concise native knowledge command and default full scan

```yaml
id: D-087
category: onboarding-knowledge
type: behavioral
status: accepted
date: 2026-10-18
implementation_status: proposed-in-pr
```

**Current state:** The canonical internal adoption workflow ID is
`workspace-knowledge`, exposed as `/poimen-workspace-knowledge` in
slash-command adapters and `$poimen-workspace-knowledge` in Codex. The
workflow contract previously required an explicit `--scan <mode>`. Existing
Poimen workspaces may contain generated files under the old command names.

**Problem:** The public command is unnecessarily long, and omitting scan mode
blocks users even when full repository knowledge is their intended default.

**Options:** Keep the old name and required flag; rename only the UI label;
or rename the public native invocation and default the scan mode without
altering the internal workflow identity or lifecycle contract.

**Decision:** Change the public native command to
`/{{commands.skill_prefix}}-knowledge` or
`${{commands.skill_prefix}}-knowledge` as supported natively by the agent.
Retain the internal `workspace-knowledge` catalog ID and authoritative
workflow contract path to preserve stable source identity and avoid unrelated
renames. A missing scan flag means `full`; explicit modes override it.
A present `--scan` with missing/invalid value is invalid. Preserve all
mode-specific requirements and exact repository targeting: the user must still
choose `--here` or `repo --id <repo-id>`. Continue to show the effective
scan scope and require human analysis/write confirmations. No phase begins.

**Migration and compatibility:** New adapter materializations use only the
short command name. A retired old-name artifact is removed only after exact
Poimen ownership proof; unrecognized or user-edited materializations conflict
instead of being overwritten. `poimen upgrade` may perform ONLY these
reviewed and verified legacy-command deletions as a narrow exception to its
general no-deletion policy. It previews each deletion and requires the same
upgrade approval. Does not delete arbitrary managed or user files. The
snapshot workflow contract ID itself is not retired or renamed.

**Trade-offs:** Preserving the internal ID means some source paths and
diagnostic identifiers retain `workspace-knowledge`, intentionally. Native
agent parsing remains adapter-specific; prose contracts, generated launchers,
and deterministic scan validation are tested, but actual runtime agent
execution is not claimed without independent evidence.

**Affected sources:** workflow catalog, adoption contract and conformance,
onboarding terminology, agent descriptors, native renderers/handoff, CLI
readiness, scan validation, retired-file reconciliation, workspace upgrade,
regression tests, README and companion `poimen-docs`.

**Validation and public impact:** Validate `npm run build`,
`npm run test`, `npm run test:package`, CI across supported OSes, and
corresponding docs build/tests. Public project-facing command names change;
project/local data, tasks, knowledge content, and guardrails do not.
Human review remains final.

## D-088 — Generated-file ledger for deterministic same-version upgrades

```yaml
id: D-088
category: materialization-upgrade
type: behavioral
status: reconstructed
implementation_status: implemented-and-tested
```

**Reconstructed entry.** The original text of this decision was truncated in the log. Its
behavior is the generated-file ledger `.poimen/generated-files.yaml`, which records for each
generated file the pure render Poimen last delivered (`baseline_sha256`) and what was written
(`written_sha256`) so a same-version `poimen upgrade` can classify drift. D-089 extends it
(ledger schema v2, Smart Merge). The maintainer should replace this stub with the approved text.

## D-090 — Poimen Aurora terminal presentation

```yaml
id: D-090
category: cli-presentation
type: visual
status: accepted
date: 2026-10-18
implementation_status: proposed-in-pr
```

**Current state:** Wholly generated files were reconciled by exact byte
comparison with a fresh render. Any difference was a CONFLICT, because nothing
recorded what Poimen had previously written. When a renderer changed without a
version bump (the delivery-skill `Runtime model routing` block), a same-version
workspace reported every delivery skill as drift although no human had edited
them, and the declared `reconcile_strategy: replace-managed-content` could
never apply.

**Decision:** Record a committed generated-file ledger
(`.poimen/generated-files.yaml`) with the line-ending-normalized sha256 of each
wholly generated file Poimen writes or verifies as matching. Classify drift as
known generated change (hash matches the ledger → previewed UPDATE), local
modification (ledger mismatch → conflict), or unverified provenance (no ledger
record → conflict). `poimen upgrade` shows per-file line counts and, with
`--diff`, unified diffs, and accepts explicit single-workspace per-file
decisions `--resolve <path>=generated|keep`. `generated` stages a verbatim
backup in `.poimen-local/upgrade-backups/`; `keep` is one-shot.

**Migration and compatibility:** No migration history is inferred. Existing
workspaces gain ledger records only for files that already match the current
render; drifted files remain unverified-provenance conflicts until resolved
once. Version equality is never a content shortcut. Line-ending normalization
of rendered output is deferred to a separate change; ledger hashing is already
line-ending-insensitive.

**Trade-offs:** One more committed generated file per workspace. The ledger
proves only Poimen's last write; it cannot attribute changes made before it
existed. Narrow recognizers for known older renders were rejected as
open-ended.

**Affected sources:** generation ledger, Claude/adapter materializers,
configuration planning, upgrade command and CLI flags, merge policy, ledger
schema, upgrade regression tests, README and companion `poimen-docs`.

**Validation and public impact:** `npm run test`, targeted upgrade dry-run
regressions, and CI. Public: new `--diff` and `--resolve` flags and a new
committed `.poimen/generated-files.yaml`. Human review remains final.
**Current state:** Poimen has its own compact/full lower-case wordmark and terminal
semantic colors, with a muted gold accent and independent ANSI colors. Commands
already provide human-readable tables, prompts and agent handoffs. Plain/CI/
redirected output and unsafe Windows consoles have established fallbacks.

**Problem:** Users prefer the more cohesive, gradient-inspired visual hierarchy
seen in Gemini CLI, but Poimen must preserve its own logo/assets, delivery
semantics and native coding-agent distinctions.

**Options:** Embed Gemini-specific styling or copy its renderer; replace Poimen
with an interactive full-screen UI; or adopt an independent semantic theme in
Poimen's existing terminal renderer.

**Decision:** Adopt **Poimen Aurora**, an independently specified palette:
blue `#367CF5`, violet `#8B5CF6`, coral `#F07891`, heading
`#83B4FF`, text `#F1F4FC`, secondary `#AAB6CB`, success
`#55D6A0`, warning `#F5BE68`, error `#F07891`, border
`#394256`. Reference canvas `#11151E` and surface `#1C2331`
are *design references only*; do not paint a terminal background. Preserve
Poimen's existing logo shape, spelling and versions, recoloring only its
existing parts. Render semantic output through a centralized truecolor/256/16
fallback. Continue honoring `NO_COLOR`, `POIMEN_PLAIN`, `TERM=dumb`,
non-TTY and CI. Do not inject presentation into machine-readable output.

**Trade-offs:** True gradient interpolation and full-screen chat UX are
deliberately outside this pass. A three-color accent treatment improves
identity while retaining fixed-width layout and cross-terminal behavior.
Actual terminal screenshots vary by color depth and user theme.

**Affected sources:** `src/ui/aurora.ts`, `src/ui/terminal.ts`,
`src/ui/brand.ts`, UI regression tests, `README.md`, dedicated
`poimen-docs`. No changes to command options, workflows, prompt values,
approval defaults, adapters, project/local data, credentials or task states.

**Validation:** TypeScript build, `npm run test`, packed-package checks
and Linux/macOS/Windows CI; docs `npm test`; exact plain-text/wordmark,
truecolor and fallback tests. No enforcement or test success is claimed
until evidence is available. Human review is final.

**Public repository impact:** Terminal appearance and documentation only.

## D-089 — Smart Merge for generated-file upgrades

```yaml
id: D-089
category: materialization-upgrade
type: behavioral
status: accepted
date: 2026-10-18
implementation_status: proposed-in-pr
```

**Current state:** D-088 classified generated-file drift with a hash-only
ledger and offered only whole-file decisions (`--resolve generated|keep`).
Customizations could not receive Poimen updates without being overwritten or
frozen, and a merged file could not be recorded without making the next
upgrade overwrite it. Framework sources inherited CRLF from Windows checkouts,
and an interrupted apply left no recovery record.

**Decision:**
- Ledger schema v2 separates `baseline_sha256` (pure render last delivered)
  from `written_sha256`, with `provenance` render, merge, or adopted. v1 is
  read and rewritten as v2.
- Merge bases are verified by hash from a committed content-addressed store
  (`.poimen/generated-baselines/`, written only for customized files) or git
  history; they are never reconstructed or inferred.
- Deterministic three-way merge: conservative line-level first, then key-level
  Markdown frontmatter and YAML. TOML merges need individual approval because
  the CLI cannot validate TOML.
- Guardrail invariants keep Poimen-owned frontmatter (e.g.
  `disable-model-invocation`), the generated marker, approval/guardrail
  wording, and policy keys equal to the current render.
- Only clean, verified, validated, invariant-respecting merges may be approved
  as a group (interactive Smart Merge or `--strategy smart`). Overlaps, legacy
  files without provenance, guardrail-affecting results, and future AI
  proposals are individual decisions.
- A customization with no new Poimen content is preserved without blocking.
- Interactive menu: Smart Merge (recommended), Review Changes, Use Poimen
  Version, Keep Local Version, Cancel. `--resolve` gains `merge`; existing
  `generated` and `keep` are unchanged.
- Before any rename, originals of every changed file are backed up and the
  apply is journaled; an interrupted apply blocks until `--recover`.
- Framework sources are normalized to LF when read (`.gitattributes` keeps
  `framework/**` LF) and comparisons ignore line endings.
- AI-assisted proposals are an interface for a later phase: export a bundle,
  import a proposal only with unchanged inputs, passing checks, and individual
  human approval. The CLI never starts an agent.

**Migration and compatibility:** Workspaces with a D-088 ledger keep
working; legacy workspaces without one get conservative, individually approved
proposals. Older CLIs reject a v2 ledger as invalid and refuse to overwrite it.
EOL-only differences are no longer drift.

**Trade-offs:** Customized files add committed baseline blobs. Legacy files
stay uncertain until each is decided once. Conservative overlap detection
(touching regions) asks humans more often than a permissive merge would.

**Affected sources:** generation ledger, merge engine and invariants, Smart
Merge planner, upgrade journal, upgrade command and prompts, framework asset
reading, materializer comparisons, ledger schema, merge policy, README,
regression tests, and companion `poimen-docs`.

**Validation and public impact:** `npm run test`, `npm run test:package`,
targeted Smart Merge/journal regressions, docs tests, and CI where accessible.
Public: new `--strategy`, `--recover`, `--resolve …=merge`, the interactive
menu, ledger v2, and the baseline store. Human review remains final.

## D-091 — Machine-global model defaults, project override and safe terminal navigation

```yaml
id: D-091
category: model-routing-and-cli
type: behavioral
status: accepted
date: 2026-10-31
implementation_status: in-review
```

**Current state:** `poimen model set` stored mappings only in each project local config. A separate Inquirer prompt attempted to capture Escape concurrently with an active question. Codex has an adapter-supported model catalog, while Claude Code has an interactive account-scoped `/model` picker, not a proven machine-readable catalog.

**Problem:** Users operating Claude and Codex across several projects must repeatedly configure models, may encounter aborted interactive sessions, and need to navigate Back without losing a partially completed journey.

**Options:** Preserve per-project mappings; duplicate one config across repositories; or provide machine-global defaults with explicit project overrides and shared abortable navigation.

**Decision:** Offer Global and Project in the interactive model wizard. Store global model IDs and non-secret verification state in `POIMEN_HOME/model-mappings.yaml` and project overrides in the existing ignored `.<namespace>-local/config.yaml`. Resolve each (agent, capability) pair with project precedence; never turn a pending project override into a verified global mapping. Do not enable agents globally or change coding agent without human decision. Inquirer Back must abort the current prompt through the native AbortSignal interface before navigating, not race two independent prompts. No implicit human approval or lifecycle advancement.

**Discovery:** Use only supported native APIs. Codex catalog via read-only app-server `model/list`; Claude Code exposes its own `/model` picker. Do not fabricate account eligibility, supported IDs, or successful execution. When the native catalog is unavailable, label the manual fallback clearly; full automatic Claude discovery is still unverified.

**Trade-offs:** Machine-global mapping simplifies current and future project setup but inherits into all configured projects on the same machine; per-project overrides and conservative verification block unexpected dispatch. Global file and CLI behavior need cross-platform smoke tests. Native Escape behavior must be tested on real terminals; a mocked keypress unit test is not equivalent.

**Affected sources:** `src/models/global-mappings.ts`, `src/models/runtime.ts`, `src/models/management.ts`, `src/ui/navigation.ts`, `src/ui/native-prompts.ts`, interactive prompt modules, tests, governance model routing and companion `poimen-docs`.

**Validation:** `npm run build`, `npm run test`, `npm run test:package`, GitHub Actions across Windows/macOS/Linux, docs `npm test`, and actual Claude/Codex native terminal pilot. CI success must not be claimed until observed. Global/navigation behavior does not override human review, guardrails, task closure or credentials boundaries.

**Public-repository impact:** New optional machine-local global model file, user-visible Global/Project selector and Back behavior; no new secrets or tracked project configuration. Maintain separate Poimen and docs PRs. Human review remains final.

## D-092 — Smart Merge bulk approval

```yaml
id: D-092
category: materialization-upgrade
type: behavioral
status: accepted
date: 2026-10-19
implementation_status: proposed-in-pr
supersedes: D-089 interactive safe-group approval and menu portion only
```

**Current state:** D-089 approved only verified clean merges as a group.
Workspaces configured before the ledger existed report every delivery skill as
"no provenance, Poimen additions only" (for example 16 files at the same
version), so the safe group was empty and each file needed its own prompt.

**Decision:**
- Interactive upgrade prints a consolidated summary per workspace (safely
  merged, unresolved conflicts, special review, unchanged, with line counts)
  before any choice.
- Menu: Accept All Safe Merges (recommended, default), Review & Accept One by
  One, Review Only Unresolved Conflicts, Cancel; the D-089 whole-workspace
  actions stay available below them. The separate safe-group yes/no prompt is
  replaced by the menu choice; the final apply confirmation is unchanged.
- Bulk approval (`bulkSafe`) covers group-safe merges plus non-empty legacy
  files whose only difference is lines the render adds. Overlaps, heuristic
  proposals, adoptions, TOML, malformed files, guardrail findings, and AI
  proposals stay individual.
- `--strategy smart`, `--resolve`, dry-run, `--yes`, and non-interactive runs
  are unchanged and never prompt. Ctrl+C cancels the run without writing.

**Trade-offs:** Restoring Poimen-only lines in a legacy file could undo a
deliberate local deletion; the summary shows `+N -0` per file, originals are
backed up, and the final confirmation still applies.

**Validation:** `npm run test` with 1-, 16-, and mixed-conflict bulk cases,
cancellation, rollback, and per-file regression tests.

**Review fixes.** Bulk approval requires parser-validated syntax and passing
guardrail checks. Missing or malformed Markdown frontmatter and merges that
change local YAML comment lines require individual review. Upgrade checks the
reviewed target hashes before applying any changes and asks the user to rerun
if a file changed. Escape returns from a file decision to the workspace menu
and cancels from that menu. The consolidated summary includes known generated
updates even when there are no conflicts.

## D-093 — Engineer experience: phase summaries, no dead ends, agent-recorded closure

```yaml
id: D-093
category: lifecycle-and-ux
type: behavioral
status: accepted
date: 2026-12-02
implementation_status: implemented
decided_by: product owner (explicit request, 2026-12-02)
```

**Current state:** Phases ended with free-form agent prose. A new Requirements request was refused while
another task was unfinished, and closing that task required the engineer to leave the agent and run
`poimen approve` in a separate terminal (the CLI refused agent sessions). Missing knowledge also stopped
Requirements outright.

**Problem:** The framework blocked daily work instead of helping it. Engineers could not see, at a glance,
what a phase changed, where, what was decided and what was risky, and were repeatedly asked to run
commands by hand.

**Options:** (1) keep terminal-only closure and improve messages; (2) let agents close tasks silently;
(3) let agents record a closure only after the human chooses it in the agent's structured choice UI, with
the channel recorded; plus a deterministic phase summary command every agent must show.

**Decision:** Option 3. `poimen task summary` renders a deterministic end-of-phase summary (status and
progress; needs-your-attention with severity colours; decisions; risks; changed files grouped by
repository and classified code/test/knowledge/task record; numbered next steps with exact per-agent
commands); Markdown with colour markers for agent chats, ANSI colours in terminals. Every lifecycle phase
shows it verbatim before stopping or continuing. An unfinished task never blocks a new request: the agent
offers Approve-and-start, Abandon-and-start, Merge-into-it, or Keep-and-wait, records the choice with
`poimen approve … --agent-session`, and continues in the same session. Missing or invalid knowledge offers
initialize-now, continue-with-recorded-risk, or stop. Rules live in `governance/engineer-experience.md`
and the always-loaded AGENTS section.

**Trade-offs:** Agent-recorded closure is weaker evidence than a decision typed in a separate terminal: the
CLI cannot verify that the human, rather than the agent, selected the option. Mitigations: the decider
must be a human identity (AI identities are rejected), the record carries `channel: agent-session` so audits
can distinguish it, `--agent-session` is never implied, and the agent contract allows it only for a choice
the human made in the same session's choice UI. The terminal path remains (`channel: terminal`). Teams that
require terminal-only closure need a future project policy; not implemented here. The product owner confirmed on 2026-12-02 that agent-recorded closure stays enabled by default.

**Affected sources:** `src/reporting/phase-summary.ts`, `src/cli.ts`, `src/commands/approve-command.ts`,
`src/lifecycle/task-closure.ts`, `framework/schemas/task-manifest.schema.json` (`disposition.channel`),
`framework/governance/engineer-experience.md`, `framework/templates/agents-root.md`, lifecycle workflows
(requirements, analysis, clarification, plan, tasks, implementation, testing, reviewer, approve).

**Validation:** Unit and integration tests (summary building and rendering, closure channel, schema), full
suite, and native Claude Code and Codex runs that start a task while another is unfinished.

**Public-repository impact:** New command and flag; documented in poimen-docs. Human review remains final.

**Replay addendum (REPLAY-01):** The required `poimen context phase-end` call now emits the ended
phase's Markdown summary after the Phase Change Review, followed by one manifest-derived `NEXT`
directive for continuation or handoff. Agents show the full output verbatim and follow that directive.
The same command returns the structured `summary` and the `next` directive as additive JSON fields.

**Replay addendum (REPLAY-03):** An agent-recorded resume named the human without showing that the
reply was labelled synthetic. `lifecycle.auto_run` gains optional `resume_channel` and
`resume_source_reference`; the agent quotes the reply, labels included. The CLI cannot verify it.

**Replay addendum (REPLAY-05):** Claude Code showed only 2 of 8 phase summaries despite the SHOW
line. With the engineer's approval the Claude adapter now installs one `PostToolUse` hook
(`poimen context summary-hook`) that shows each summary directly. Other agents keep the SHOW line.
