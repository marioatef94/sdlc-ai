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
implementation_status: not-implemented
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
