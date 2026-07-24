# Onboarding and Agent Adapters Snapshot
> Source snapshot generated from the uploaded framework archive. Each section preserves its original relative path.

The approved journey is Namespace → Workspace → AI coding agents → Repos → Integrations →
Review and apply. Config shows current workspace, agent, model, repo, integration, and
verification state before management. Only `poimen setup` and `poimen config` are public
CLI commands.

Agent-native init requires an explicit `full`, `business`, `technical`, `feature`,
`changed`, or `paths` scan mode. Bounded scans never produce full-repo coverage. Generated
skills show task-scoped MCP readiness and contextual next steps without preferred-agent
state.

---

## Accepted onboarding contract — 2026-07-24

This contract supersedes conflicting command-surface and agent-selection details in the
older snapshot sections below.

### Public CLI

```text
poimen setup
poimen config
```

`poimen setup` is the guided first-run journey. It configures:

1. Framework namespace/brand identity.
2. Workspace ID and role.
3. One or more enabled AI coding agents and their local verification state.
4. Control repo identity.
5. Registered repos: ID, display name, portable type, and machine-local path binding.
6. Knowledge placement policy where the target repo cannot store Poimen files.

The setup review previews every tracked and local mutation before one explicit apply
confirmation. Setup registers and configures repos; it does not inspect source code,
infer business or technical facts, or generate repo knowledge.

`poimen config` shows or changes setup-owned configuration. From a workspace control
repo, `poimen config --manage-repos` can register repos later, including when registration
was skipped during setup. It does not initialize repo knowledge or start a lifecycle
phase.

No other command or repo-initialization operation is exposed through the CLI. Repo
registration remains part of the setup/configuration surface only.

### Agent-native repo initialization

Semantic analysis belongs to the configured AI coding agent. From an enabled agent, the
user invokes the Poimen init skill using either:

```text
<native-poimen-init> repo --id <registered-repo-id>
<native-poimen-init> --here
```

Examples shown by an adapter must use that agent's native syntax. The skill:

1. Resolves the workspace and target repo.
2. Shows target, scope, enabled current agent, read boundaries, exclusions, and write
   locations.
3. Requires confirmation before analysis.
4. Generates draft authoritative knowledge in the target repo when its placement policy
   allows it.
5. Updates only the workspace catalog, relationships, routing metadata, verification
   state, and authoritative references in the control repo.
6. Shows an exact mutation plan and requires a separate confirmation before writing.
7. Validates output and stops for human review.

The skill may accept adapter-neutral arguments such as `--scan full`,
`--scan technical`, `--scan business`, `--scan feature`, or bounded path inputs, but
exact supported arguments must come from the neutral init-skill contract.

### Agent selection

There is no selection precedence, implicit agent, per-repo selection precedence, or command-time
agent switcher. Setup/config may enable and verify multiple agents. The active agent is
unambiguous because the user invokes the skill inside that agent's native session.

### Terminology

Use `repo` only. The removed term is not retained in commands, source identifiers,
schema keys, filenames, role names, help, compatibility aliases, fixtures, or tests.

### Output contract

Human-readable collections use real headers. The registered-repo table is:

```text
REPO ID                 NAME                   TYPE               BINDING
apollo-external-api     Apollo External API    Service            Available
partner-portal-fe       Partner Portal FE      Web application    Available

2 repos
```

The exact required headers across CLI tables are defined in
`CLI_DESIGN_SYSTEM.md`. Machine-readable output must remain clean and must not include
banners, progress spinners, color codes, or explanatory prose.

---

## Source: `.konovo/onboarding/config-command.md`

```markdown
---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# `konovo config` — neutral contract

Configures which AI coding agents, models, and integrations a project uses. It is a
configuration workflow only — it never analyzes the repo and never begins a task.

Native invocation: Claude Code `/konovo-config` · Codex `$konovo-config`.

## Subcommands

```text
konovo config                       # show current configuration and status
konovo config agent list            # list catalog agents + enabled/verification state
konovo config agent add <id>        # enable an agent (claude-code | codex)
konovo config agent remove <id>     # disable an agent (files previewed before removal)
konovo config agent verify [<id>]   # verify agent installation/materialization
konovo config model list            # show capability → model mappings per enabled agent
konovo config model set <agent> <capability> <model>   # update local model mapping
konovo config integration list      # list integration capabilities + states
konovo config integration add <capability>             # configure/enable an integration
konovo config integration verify [<capability>]        # verify connection (no secrets)
konovo config verify                # full verification pass (agents + integrations)
```

## Where each change lands

| Change | File |
|---|---|
| Agent enabled/disabled, integration policy | `.konovo-project/project.yaml` (tracked) |
| Model mappings, detection results, connection references, verification status | `.konovo-local/config.yaml` (local, gitignored) |
| Adapter-native files (skills, agents, settings) | Per the agent's adapter descriptor (`.konovo/adapters/<id>/adapter.yaml`) |

## Rules (binding)

1. **Preview, then apply.** Every run first shows the exact tracked-file changes it would
   make; apply only after explicit human approval.
2. **Never store credentials.** Konovo files hold only non-secret connection references
   and verification status; authentication stays in each agent/provider's native secure
   configuration.
3. **Never initialize automatically.** `konovo config` does not run `konovo init` and
   does not create tasks.
4. **Never analyze the repo.** Config loads only configuration, the selected
   adapter descriptors, relevant integration definitions, and native agent settings — no
   business knowledge, no source code.
5. **Never activate every integration.** Integrations follow the activation policy in
   `verification.md`; enabling a capability does not connect or invoke it.
6. **Materialize only selected adapters.** Enabling an agent materializes that agent's
   files per its adapter descriptor. Descriptors existing in the catalog is not, by
   itself, a reason to generate files.
7. **Preserve current Claude Code files.** Reconcile; never regenerate correct files.
8. **Generate Codex files** (`.codex/**`, `.agents/skills/**`) **only when Codex is
   enabled or the human explicitly requests it.**
9. **Idempotent.** Rerunning with no configuration change makes no file changes.

## Verification semantics

`verify` distinguishes the states defined in `verification.md`
(configured / enabled / connected / authenticated / available / verified / invoked).
If an agent's runtime is not locally installed (e.g. Codex is not installed), its runtime
verification is **pending**, never PASS.
```

---

## Source: `.konovo/onboarding/existing-project-migration.md`

```markdown
---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Existing-Project Migration

Rules for onboarding a repo that already has a working Konovo baseline (as this
project does). Migration is additive and idempotent.

## Preserve — never regenerate

- **Project knowledge**: `.konovo-project/knowledge/**` (verified or human-reviewed
  content is authoritative; reconcile, never overwrite).
- **Task history**: `.konovo-project/tasks/**` and `.konovo-local/tasks/**`.
- **Existing AI coding agent behavior**: for this project, the Claude Code adapter —
  `.claude/skills/konovo-*`, `.claude/agents/**`, `.claude/settings.json`.
- **Guardrails**: `.konovo/guardrails/**`, `.konovo-project/guardrails.md`, profile
  guardrails, and permission deny/allow rules.
- **MCP restrictions** and scoped integration permissions.
- **Existing lifecycle skills** — reconcile in place (e.g. add the lightweight
  preflight); do not rewrite working content.

## Add

- Onboarding documents: `.konovo/onboarding/**`.
- Adapter contract, catalog, and descriptors: `.konovo/adapters/**`.
- Onboarding state and `ai_agents` selection in `.konovo-project/project.yaml`.
- Local configuration: `.konovo-local/config.yaml` (gitignored, no credentials).
- Native config/init workflows for enabled agents (Claude Code:
  `.claude/skills/konovo-config/`, `.claude/skills/konovo-init/`).

## Codex on an existing Claude Code project

Codex stays **disabled** (`project.yaml` `ai_agents.codex.enabled: false`) unless a
human explicitly selects it. The descriptor `.konovo/adapters/codex/adapter.yaml` exists,
but no `.codex/**` or `.agents/skills/**` files are generated until then.

Enabling Codex later (`konovo config agent add codex`) previews before applying:

```text
.codex/config.toml
.agents/skills/konovo-*/SKILL.md + agents/openai.yaml
.codex/agents/*.toml
AGENTS.md managed-section changes, if required
```

Apply only after human approval.

## Idempotency

- Rerunning migration/init on a migrated project with no configuration change produces
  **zero file changes**.
- Reconciliation compares existing files against the descriptor and reports drift;
  fixes are previewed, not silently applied.
- Conflicts between repo state and framework expectations: preserve valid existing
  behavior, record the conflict, make the smallest safe correction.

## Migration record — panelist-api-cdk

- Migrated: 2026-07-06, as part of the onboarding/adapter refactor.
- Baseline preserved: full `.konovo/**` framework + knowledge, 7 Claude lifecycle
  skills, 11 Claude subagents, `.claude/settings.json` deny rules.
- Added: onboarding docs, adapter contract/catalog/descriptors, `ai_agents` +
  onboarding state in `project.yaml`, `.konovo-local/config.yaml`,
  `/konovo-config` + `/konovo-init` skills, lifecycle preflight.
- Codex: descriptor only; disabled; runtime verification pending.
```

---

## Source: `.konovo/onboarding/init-command.md`

```markdown
---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# `konovo init --here` — neutral contract

Onboards the current repo into Konovo: detects state, materializes selected agent
adapters, reconciles configuration, and generates or reconciles **draft** project
knowledge. It never creates a task and never starts the requirements phase.

Native invocation: Claude Code `/konovo-init --here` · Codex `$konovo-init --here`.

## Flags

```text
--here      # operate on the current repo (required form in this phase)
--dry-run   # report everything init would create/change; write nothing
--refresh   # re-run discovery on an already-initialized project; reconcile rather than
            # regenerate; never overwrite human-approved knowledge silently
```

## Preconditions

`konovo config` must have selected at least one AI coding agent. If configuration is
missing: **BLOCKED** — recommend the native config workflow and stop.

## Procedure

1. **Detect** repo state and existing Konovo state: `.konovo/**`, adapter files,
   `.konovo-local/config.yaml`, selected agents, prior initialization.
2. **Discover progressively** (staged; bounded child agents; artifact-first output):

   ```text
   metadata → technology → entry points → infrastructure → tests → docs → draft knowledge
   ```

   Each stage loads only what the stage needs; detailed findings go to artifacts, and
   child agents return concise summaries.
3. **Recommend profiles** from `.konovo/profiles/` matching detected technologies; the
   human confirms.
4. **Materialize selected adapters** per `.konovo/adapters/<id>/adapter.yaml` — only for
   agents enabled in `project.yaml`.
5. **Reconcile configuration**: `project.yaml` onboarding state,
   `.konovo-local/config.yaml`, `.gitignore` (ensure `.konovo-local/` is ignored).
6. **Generate or reconcile draft knowledge** under `.konovo-project/knowledge/` with an
   index. On an already-initialized project, reconcile only — verified knowledge is
   never regenerated.
7. **Validate paths**: every referenced file/directory exists; report broken references.
8. **Report** what was created, changed, skipped, and left pending, then **stop for
   human review** of the draft knowledge and configuration.

## Rules (binding)

- Must not create a task or start requirements.
- Must be **idempotent**: rerunning on an initialized project with no changes produces no
  file changes; `--refresh` reconciles instead of regenerating.
- `--dry-run` writes nothing anywhere, including `.konovo-local/`.
- All generated knowledge is **draft** until a human approves it.
- Existing-project runs follow `existing-project-migration.md`.
```

---

## Source: `.konovo/onboarding/terminology.md`

```markdown
---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Konovo Terminology (locked)

Locked vocabulary for all Konovo documentation and configuration. Do not use the word
`harness` in user-facing Konovo documentation.

## Terms

| Term | Meaning |
|---|---|
| **AI coding agent** | A product that performs engineering work in a repo (user-facing term). |
| **Agent adapter** | Internal mapping of neutral Konovo behavior onto one AI coding agent's native files, invocation syntax, and capabilities. |
| **Provider** | Supplies models or model access (Anthropic, OpenAI). Never used as a model name. |
| **Model** | The concrete model ID or alias selected by the AI coding agent. Model names live in local configuration (`.konovo-local/config.yaml`), never in neutral governance. |
| **Capability** | Konovo's provider-neutral model recommendation: `frontier-long-horizon`, `deep-reasoning`, `balanced-engineering`, `fast-bounded-worker`. An adapter maps it to a concrete model. |
| **Integration capability** | External-system category: `issue-tracker`, `source-control`, `cloud`, `design`, `browser-testing`. Providers implement capabilities (atlassian, github, aws, figma, playwright). |
| **Subagent / worker** | A bounded child agent with scoped context (e.g. Claude `context-validator` subagent, Codex `context_validator` custom agent). |

## Supported AI coding agents (this phase)

| Agent ID | Product | Provider |
|---|---|---|
| `claude-code` | Claude Code | Anthropic |
| `codex` | OpenAI Codex | OpenAI |

No other agent (including Gemini CLI) is supported in this phase.

## Neutral commands and native invocation

Neutral Konovo operations:

```text
konovo config · konovo init · konovo requirements · konovo analyze · konovo clarify ·
konovo plan · konovo implement · konovo test · konovo review
```

| Neutral operation | Claude Code | OpenAI Codex |
|---|---|---|
| `konovo config` | `/konovo-config` | `$konovo-config` |
| `konovo init` | `/konovo-init` | `$konovo-init` |
| `konovo requirements` | `/konovo-requirements` | `$konovo-requirements` |
| `konovo analyze` | `/konovo-analyze` | `$konovo-analyze` |
| `konovo clarify` | `/konovo-clarify` | `$konovo-clarify` |
| `konovo plan` | `/konovo-plan` | `$konovo-plan` |
| `konovo implement` | `/konovo-implement` | `$konovo-implement` |
| `konovo test` | `/konovo-test` | `$konovo-test` |
| `konovo review` | `/konovo-review` | `$konovo-review` |

Codex skills are explicitly referenced with `$skill-name` or selected through `/skills`.
Never document `/konovo-*` as Codex-native syntax, and never document `$konovo-*` as
Claude-native syntax.

## Manual lifecycle control

All Konovo workflows are human-invoked, always:

- Claude Code: every skill sets `disable-model-invocation: true`.
- Codex: every skill ships `agents/openai.yaml` with
  `policy.allow_implicit_invocation: false`.

## Directory tiers

Konovo separates *reusable framework* from *project content* from *machine-local state*
across three top-level directories:

| Tier | Directory | Git | Contents |
|---|---|---|---|
| **Framework** | `.konovo/` | committed | Provider/project-neutral, reusable: governance, guardrails (catalog/core), roles, integrations, adapters, onboarding, templates, profiles, `konovo.yaml`. Portable across repos. |
| **Project** | `.konovo-project/` | committed | This repo's content: `project.yaml`, project `guardrails.md`, `knowledge/**`, and task artifacts `tasks/<task-id>/**` (`requirements.md`, `analysis.md`, `clarification.md`, `plan.md`, `implementation.md`, `testing.md`, `review.md`, `manifest.yaml`). The auditable SDLC trail — reviewed in PRs. |
| **Local** | `.konovo-local/` | **gitignored** | Machine-local, never committed: `config.yaml` (agent detection, model mappings, connection references, verification status) and raw evidence `tasks/<task-id>/raw/**`. No secrets — those stay in native secure config. |

Nothing project-specific lives in `.konovo/`; nothing committed-worthy (knowledge, task
artifacts) lives in `.konovo-local/`.

## Configuration scopes

| Scope | File | Contents |
|---|---|---|
| Tracked project | `.konovo-project/project.yaml` | Neutral capability config, selected agents, onboarding state |
| Local (gitignored) | `.konovo-local/config.yaml` | Agent detection, model mappings, connection references, verification status |
| Native secure | Each agent/provider's own configuration | Credentials and authentication — never in Konovo files |

## Adapter status vocabulary

```text
verified · experimental · planned · unsupported
```
```

---

## Source: `.konovo/onboarding/verification.md`

```markdown
---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Konovo Verification and Activation States

Configuration, connection, verification, and invocation are separate facts. Never
collapse them into one flag, and never report one as another.

## Integration states

| State | Meaning |
|---|---|
| `configured` | Konovo has a definition/reference for it (tracked config exists) |
| `enabled` | The project allows its use (`project.yaml`) |
| `connected` | A transport (native integration, CLI, MCP, API) currently reaches it |
| `authenticated` | The native credential store has working authentication |
| `available` | Usable right now (connected + authenticated + not policy-blocked) |
| `verified` | A verification pass confirmed availability, with a timestamp |
| `required-by-current-phase` | The active lifecycle phase needs it for this task |
| `invoked` | Actually used during the current phase |

Tracked state lives in `.konovo-project/project.yaml`; runtime/verification state lives
in `.konovo-local/config.yaml`. Credentials live only in native secure configuration.

## Per-integration configuration (required fields)

```yaml
configured: true | false
enabled: true | false
activation: on-demand | manual-only | disabled
required: true | false
```

- `on-demand`: the phase may activate it when the phase's activation policy allows.
- `manual-only`: activation needs explicit per-task human approval (e.g. cloud evidence).
- `disabled`: never activated, even if configured.

## Unavailability behavior

| Situation | Result |
|---|---|
| Optional integration unavailable, fallback exists (e.g. pasted ticket content) | **WARN** — continue with the fallback, record it |
| Required integration unavailable, no fallback | **BLOCKED** — stop, report, recommend the config workflow |

## Default phase activation matrix

Default behavior per lifecycle phase. Project policy (`project.yaml` permissions) may be
stricter; it may never be looser.

| Phase | Issue tracker | Source control | Cloud | Design | Browser testing |
|---|---|---|---|---|---|
| Requirements | On demand | No | No | On demand | No |
| Analysis | Rare | On demand | Normally no | On demand | No |
| Clarification | On demand | Rare | No | On demand | No |
| Plan | Normally no | On demand | Normally no | On demand | No |
| Implementation | Normally no | On demand | No deployment | On demand | Targeted |
| Testing | Normally no | On demand | Approval-gated | On demand | On demand |
| Review | Traceability | On demand | Evidence only | Evidence only | Evidence only |

Do not verify every integration in every phase — verify only what the phase actually
needs (`required-by-current-phase`).

## Agent adapter verification

| Check | PASS condition |
|---|---|
| Descriptor | `.konovo/adapters/<id>/adapter.yaml` exists and lists generated files |
| Materialization | All generated files for enabled agents exist and match the descriptor |
| Manual-only policy | Claude skills carry `disable-model-invocation: true`; Codex skills carry `agents/openai.yaml` with `allow_implicit_invocation: false` |
| Runtime | The agent runtime is installed and can list the Konovo skills |

If the runtime is not locally installed, runtime verification is **pending**, not PASS.
Record verification results (status + timestamp) in `.konovo-local/config.yaml`.

## Lifecycle preflight (lightweight)

Every lifecycle skill runs this cheap check before its phase — configuration reads only,
no integration verification:

1. `.konovo-project/project.yaml` missing or has no enabled agent → **BLOCKED**;
   recommend the native config workflow (`/konovo-config` on Claude Code,
   `$konovo-config` on Codex) and stop.
2. Onboarding not initialized (`project.yaml` onboarding state) → **BLOCKED**; recommend
   the native init workflow and stop.
3. Loaded project knowledge is draft → **WARN**; requirements and analysis may proceed,
   but the human must be made aware before plan approval.
```

---

## Source: `.konovo/adapters/adapter-contract.md`

```markdown
---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Agent Adapter Contract

An **agent adapter** maps neutral Konovo behavior onto one AI coding agent's native
files and capabilities. Konovo owns one neutral lifecycle and governance model; adapters
may differ in files and invocation syntax but must preserve identical semantics.

## What every adapter descriptor defines

Each `.konovo/adapters/<agent-id>/adapter.yaml` describes:

1. Product, provider, agent ID, and status (`verified | experimental | planned | unsupported`)
2. Official documentation sources
3. Root/instruction files and how neutral `AGENTS.md` reaches the agent
4. Skill/workflow file paths and native invocation syntax
5. Manual-only invocation mechanism
6. Subagent / custom-agent paths and format
7. Settings and permission/sandbox mappings
8. MCP configuration paths and verification commands
9. Hooks support
10. Model configuration behavior (capability → model mapping location)
11. Context-loading behavior
12. Generated files (the exact set materialization produces)
13. Known limitations

## Shared semantic contract (binding on every adapter)

1. Human invocation of each lifecycle phase — no automatic phase transitions.
2. One phase at a time.
3. Each phase recommends, but never starts, the next phase.
4. Durable task artifacts under `.konovo-project/tasks/<task-id>/`.
5. On-demand integrations per `.konovo/onboarding/verification.md`.
6. Progressive project-knowledge loading via `knowledge/index.md`.
7. Honest evidence (`.konovo/governance/evidence-policy.md`).
8. Independent AI review before human review.
9. Explicit enforcement status — never claim native enforcement that is not configured.
10. Credentials only in the agent/provider's native secure storage.

## Materialization rules

- Only adapters for agents **enabled** in `.konovo-project/project.yaml`
  (`ai_agents.<id>.enabled: true`) are materialized. A descriptor in the catalog is not
  a reason to generate files.
- Materialization is **previewed** and applied only after human approval
  (`.konovo/onboarding/config-command.md`).
- Materialization is **idempotent**: existing correct files are preserved, drift is
  reported, nothing is silently regenerated.
- Neutral content is never duplicated per agent: both agents share
  `.konovo-project/knowledge/`, `.konovo-project/tasks/`, `.konovo/templates/`, and `AGENTS.md`.
- Never translate native fields blindly between agents (e.g.
  `disable-model-invocation` is Claude-only; `agents/openai.yaml` /
  `allow_implicit_invocation` is Codex-only; `/konovo-*` is Claude invocation;
  `$konovo-*` is Codex invocation).

## Catalog

`catalog.yaml` in this directory is the authoritative list of supported adapters. This
phase supports exactly two: `claude-code` and `codex`.
```

---

## Source: `.konovo/adapters/catalog.yaml`

```yaml
# Konovo agent adapter catalog — authoritative list of supported AI coding agents.
# Status vocabulary: verified | experimental | planned | unsupported
# Descriptors: .konovo/adapters/<id>/adapter.yaml
# A catalog entry alone never causes file materialization; only agents enabled in
# .konovo-project/project.yaml (ai_agents.<id>.enabled: true) are materialized.

catalog_version: 1

adapters:
  claude-code:
    product: Claude Code
    provider: anthropic
    status: verified            # implemented and validated against this project
    descriptor: .konovo/adapters/claude-code/adapter.yaml
    native_invocation_prefix: "/"

  codex:
    product: OpenAI Codex
    provider: openai
    status: experimental        # built from official formats; runtime validation pending
    descriptor: .konovo/adapters/codex/adapter.yaml
    native_invocation_prefix: "$"

# No other adapters in this phase. Gemini CLI is explicitly excluded.
```

---

## Source: `.konovo/adapters/claude-code/adapter.yaml`

```yaml
# Claude Code agent adapter descriptor.
# Contract: .konovo/adapters/adapter-contract.md · Terminology: .konovo/onboarding/terminology.md
# No credentials in this file, ever.

adapter:
  id: claude-code
  product: Claude Code
  provider: anthropic
  status: verified                 # implemented and validated against this project
  official_sources:
    - https://code.claude.com/docs/en/overview
    - https://code.claude.com/docs/en/memory
    - https://code.claude.com/docs/en/skills
    - https://code.claude.com/docs/en/sub-agents
    - https://code.claude.com/docs/en/settings
    - https://code.claude.com/docs/en/mcp
    - https://code.claude.com/docs/en/hooks

instructions:
  native_root: CLAUDE.md           # Claude Code does not read AGENTS.md directly
  neutral_root_via: "CLAUDE.md imports the neutral root with @AGENTS.md"
  other_native_files:
    - .claude/CLAUDE.md
    - CLAUDE.local.md
    - .claude/rules/**/*.md        # path-scoped rules load selectively
  context_notes:
    - Root and ancestor CLAUDE.md files load into context at startup.
    - Imported files load at startup; imports organize content but do not reduce startup context — keep both roots concise.
    - Nested CLAUDE.md files load when files in those directories are read.

skills:
  path: .claude/skills/<skill-name>/SKILL.md
  invocation: "/<skill-name>"
  manual_only_field: "disable-model-invocation: true"   # user can invoke; model cannot; description excluded from normal context; body loads on invocation
  notes:
    - allowed-tools grants without per-use approval; it does not restrict other tools — use disallowed-tools or permission settings for restrictions.

subagents:
  path: .claude/agents/**/*.md     # recursively discovered
  format: yaml-frontmatter-markdown
  tools_field: allowlist
  mcp_reference: "mcpServers: named references share the parent connection; never inline credentials"
  return_contract: "STATUS / SUMMARY / DETAILS (3 lines)"

settings:
  project: .claude/settings.json
  local: .claude/settings.local.json
  notes:
    - Permission rules merge across managed/CLI/local/project/user scopes.
    - Permissions are partial controls, not complete security isolation; hooks are stronger for deterministic enforcement.

mcp:
  project_config: .mcp.json
  user_config: ~/.claude.json
  verification:
    - claude mcp list
    - claude mcp get <server-name>
    - /mcp
  tool_search:
    default: enabled               # MCP tool definitions deferred; discovered on demand
    control: ENABLE_TOOL_SEARCH=true|auto|false
    policy:
      - Keep Tool Search enabled.
      - Do not set large servers to alwaysLoad.
      - Do not deny ToolSearch.
      - Record connection and invocation separately.

hooks:
  supported: true
  location: .claude/settings.json
  policy: Add only verified syntax when deterministic enforcement is needed.

model:
  neutral_field: required_capability          # capability profile, never a vendor model name
  mapping_location: .konovo-local/config.yaml # agents.claude-code.model_mapping
  default_mapping:                            # aliases; availability checked at runtime
    frontier-long-horizon: fable
    deep-reasoning: opus
    balanced-engineering: sonnet
    fast-bounded-worker: haiku

generated_files:                   # what materialization produces/maintains
  - CLAUDE.md                      # thin; imports @AGENTS.md
  - .claude/settings.json
  - .claude/skills/konovo-config/SKILL.md
  - .claude/skills/konovo-init/SKILL.md
  - .claude/skills/konovo-requirements/SKILL.md
  - .claude/skills/konovo-analyze/SKILL.md
  - .claude/skills/konovo-clarify/SKILL.md
  - .claude/skills/konovo-plan/SKILL.md
  - .claude/skills/konovo-implement/SKILL.md
  - .claude/skills/konovo-test/SKILL.md
  - .claude/skills/konovo-review/SKILL.md
  - .claude/agents/core/context-validator.md
  - .claude/agents/core/readiness-validator.md
  - .claude/agents/core/evidence-runner.md
  - .claude/agents/core/independent-reviewer.md
  - .claude/agents/core/external-repo-explorer.md
  - .claude/agents/core/cross-repo-impact-analyst.md
  - .claude/agents/integrations/atlassian-context-agent.md
  - .claude/agents/integrations/github-repo-agent.md
  - .claude/agents/integrations/aws-evidence-agent.md
  - .claude/agents/integrations/figma-design-agent.md
  - .claude/agents/integrations/playwright-test-agent.md

known_limitations:
  - Does not read AGENTS.md natively; requires the @AGENTS.md import in CLAUDE.md.
  - Permission rules are prefix-matched and bypassable; not a security boundary.
  - Project-scoped MCP servers require approval/trust.
```

---

## Source: `.konovo/adapters/codex/adapter.yaml`

```yaml
# OpenAI Codex agent adapter descriptor.
# Contract: .konovo/adapters/adapter-contract.md · Terminology: .konovo/onboarding/terminology.md
# Codex is DISABLED for this project (.konovo-project/project.yaml ai_agents.codex.enabled: false).
# This descriptor alone must not cause .codex/** or .agents/** files to be generated.
# No credentials in this file, ever.

adapter:
  id: codex
  product: OpenAI Codex
  provider: openai
  status: experimental             # built from official formats; runtime validation pending (Codex not installed locally)
  official_sources:
    - https://developers.openai.com/codex/guides/agents-md
    - https://developers.openai.com/codex/skills
    - https://developers.openai.com/codex/subagents
    - https://developers.openai.com/codex/config-basic
    - https://developers.openai.com/codex/config-advanced
    - https://developers.openai.com/codex/mcp
    - https://developers.openai.com/codex/hooks

instructions:
  native_root: AGENTS.md           # Codex reads AGENTS.md natively; no Codex-specific root file
  other_native_files:
    - ~/.codex/AGENTS.md           # global
    - AGENTS.override.md
    - nested AGENTS.md / AGENTS.override.md (closer to the working directory = higher practical priority)
  context_notes:
    - Default combined project-instruction limit is 32 KiB — keep AGENTS.md concise.
    - Use nested instruction files only for genuine directory-specific rules.

skills:
  path: .agents/skills/<skill-name>/SKILL.md
  invocation: "$<skill-name> or selection through /skills"   # never /konovo-* on Codex
  manual_only_mechanism: |
    Per-skill .agents/skills/<skill-name>/agents/openai.yaml:
      policy:
        allow_implicit_invocation: false
    Explicit $skill-name invocation stays available; implicit selection is blocked.
  context_notes:
    - Progressive disclosure — initial list holds name/description/path only, budgeted to
      2% of context or 8,000 characters; full SKILL.md loads on selection.

subagents:
  path: .codex/agents/*.toml       # project scope; personal scope is ~/.codex/agents/*.toml
  format: toml
  required_fields: [name, description, developer_instructions]
  optional_fields: [model, model_reasoning_effort, sandbox_mode, mcp_servers, skills.config, nickname_candidates]
  built_ins: [default, worker, explorer]
  sandbox_policy: |
    Subagents inherit the parent sandbox/approval policy; a custom agent may be stricter.
    Konovo validators, explorers, and reviewers default to sandbox_mode = "read-only".

settings:
  project: .codex/config.toml      # loads only for trusted projects
  user: ~/.codex/config.toml
  prohibited_in_project_config:    # sensitive fields stay user-level/native
    - model_provider
    - model_providers
    - openai_base_url
    - chatgpt_base_url
    - profiles
  safe_project_baseline: |
    [agents]
    max_threads = 6
    max_depth = 1

mcp:
  project_config: .codex/config.toml   # [mcp_servers.<server-name>]; trusted projects only
  user_config: ~/.codex/config.toml
  verification:
    - codex mcp
    - /mcp
  policy:
    - Scope integrations narrowly; do not give every custom agent every MCP server.
    - Do not assume Claude's Tool Search deferral behavior applies to Codex.

hooks:
  supported: true
  location: .codex/hooks.json or .codex/config.toml
  policy: Optional; add only after deterministic-hook approval; project hooks require trust.

model:
  neutral_field: required_capability          # capability profile, never a vendor model name
  mapping_location: .konovo-local/config.yaml # agents.codex.model_mapping
  policy:
    - Project config may set a model where appropriate; provider auth stays user-level.
    - Do not hardcode an unavailable model.

generated_files:                   # materialized ONLY when Codex is enabled or explicitly requested
  - .codex/config.toml
  - .agents/skills/konovo-config/{SKILL.md,agents/openai.yaml}
  - .agents/skills/konovo-init/{SKILL.md,agents/openai.yaml}
  - .agents/skills/konovo-requirements/{SKILL.md,agents/openai.yaml}
  - .agents/skills/konovo-analyze/{SKILL.md,agents/openai.yaml}
  - .agents/skills/konovo-clarify/{SKILL.md,agents/openai.yaml}
  - .agents/skills/konovo-plan/{SKILL.md,agents/openai.yaml}
  - .agents/skills/konovo-implement/{SKILL.md,agents/openai.yaml}
  - .agents/skills/konovo-test/{SKILL.md,agents/openai.yaml}
  - .agents/skills/konovo-review/{SKILL.md,agents/openai.yaml}
  - .codex/agents/context-validator.toml
  - .codex/agents/readiness-validator.toml
  - .codex/agents/evidence-runner.toml
  - .codex/agents/independent-reviewer.toml
  - .codex/agents/external-repo-explorer.toml
  - .codex/agents/cross-repo-impact-analyst.toml
  - .codex/agents/atlassian-context-agent.toml
  - .codex/agents/github-repo-agent.toml
  - .codex/agents/aws-evidence-agent.toml
  - .codex/agents/figma-design-agent.toml
  - .codex/agents/playwright-test-agent.toml

materialization_rules:
  - Skill content is generated from the same neutral contracts the Claude skills follow
    (.konovo/onboarding/*.md, .konovo/governance/lifecycle.md) — semantics identical,
    invocation documented as $konovo-*.
  - Every generated skill ships agents/openai.yaml with allow_implicit_invocation: false.
  - Preview all files and AGENTS.md managed-section changes; apply only after human approval.
  - Preserve any existing .codex/ configuration when adding Konovo settings.

known_limitations:
  - Runtime validation requires local Codex installation and project trust — pending for this project.
  - Project config cannot override provider/auth fields.
  - Claude-native fields (disable-model-invocation, .claude/agents/, CLAUDE.md) do not apply.
```
