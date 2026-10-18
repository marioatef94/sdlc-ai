---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Poimen Terminology (locked)

Locked vocabulary for all Poimen documentation and configuration. Do not use the word
`harness` in user-facing Poimen documentation.

## Terms

| Term | Meaning |
|---|---|
| **AI coding agent** | A product that performs engineering work in a repo (user-facing term). |
| **Agent adapter** | Internal mapping of neutral Poimen behavior onto one AI coding agent's native files, invocation syntax, and capabilities. |
| **Provider** | Supplies models or model access (Anthropic, OpenAI, Google, GitHub). Never used as a model name. |
| **Model** | The concrete model ID or alias selected by the AI coding agent. Model names live only in machine-local state: mappings in `{{paths.local}}/config.yaml`, per-task execution history in `{{paths.local}}/tasks/<task-id>/runtime.yaml`; never in neutral governance or provider-neutral task artifacts. |
| **Capability** | Poimen's provider-neutral model recommendation: `frontier-long-horizon`, `deep-reasoning`, `balanced-engineering`, `fast-bounded-worker`. An adapter maps it to a concrete model. |
| **Integration capability** | External-system category: `issue-tracker`, `source-control`, `cloud`, `design`, `browser-testing`. Providers implement capabilities (atlassian, github, aws, figma, playwright). |
| **Provider** | A reusable integration definition such as Atlassian or Figma. It is not a project connection identity. |
| **Logical connection** | A named project source such as Corporate Jira or Client Jira. Multiple connections may share one provider. |
| **Capability request** | A task-relevant neutral capability plus operations and reason, discovered before connection resolution. |
| **Integration classification** | Trusted capability/default-policy metadata. The catalog is an enhancement layer, not an allowlist; unknown integrations begin conservatively. |
| **Subagent / worker** | A bounded child agent with scoped context, such as a Claude subagent, Codex custom agent, Gemini CLI subagent, or Copilot custom agent. |
| **Context strategy** | How lifecycle phases load existing project knowledge, stored at `project.yaml → context.mode`: `knowledge-aware` (default; completeness > relevance > trustworthiness > freshness > cost) or `cost-optimized` (optional context reduced; kernel-protected concerns never reduced). Set with `poimen config --context-strategy <value>`. Changes apply at the next explicit lifecycle execution, never to a running phase. Distinct from **knowledge scan scope** (what Workspace Knowledge analyzes, e.g. `--scan full`) and **execution mode** (`manual`/`auto`, how phases are invoked). Avoid the ambiguous terms "context mode", "full mode", or "cost mode". |
| **Mandatory / dynamic discovery** | The hybrid context-discovery split (`governance/context-discovery.md`): a small always-loaded mandatory set, plus dynamic candidate identification over indexes/manifests/metadata/headings/changed paths — never full documents. |
| **Root knowledge index / feature metadata** | Canonical discovery uses `knowledge/index.md` followed by frontmatter from referenced `knowledge/<category>/<feature-id>.md` documents. A service index is a legacy compatibility hop only. |
| **Trust** | First-class context attribute on every knowledge reference: `verified · approved · draft · stale · contradicted · external-untrusted` (integration-fetched content is always `external-untrusted`, PG-014). |
| **Integration intent** | Portable project selection and policy; it does not imply native configuration or availability. |
| **Integration readiness** | Per-agent, machine-local, non-secret status: pending, configured, verified, unavailable, or unsupported. |
| **Context envelope** | The generated, per-invocation, machine-local data structure a worker receives instead of the framework (`governance/worker-envelope.md`; `{{paths.local}}/tasks/<task-id>/envelopes/`). Workers request additional context via escalation, never self-serve. |
| **Guardrail category** | A reusable concern file in the categorized catalog (`guardrails/catalog.yaml` index → `core.yaml` + five category files). Categories are concerns, never lifecycle phases; profiles and projects tag onto the canonical categories, never invent new ones. |
| **Core Guardrail Kernel** | `guardrails/core.yaml` — the rules protecting human authority, safety, scope, evidence, and mandatory governance. Included in every Effective Guardrail Set unconditionally, in every context strategy. |
| **Effective Guardrail Set** | The resolved guardrails in force for one explicit lifecycle execution, selected per `guardrails/selection.md` from phase, task state, risk, operation, profiles, integrations, environment, and project rules — never phase alone. |
| **Task guardrail references** | The storage-neutral selection record in the task manifest (`guardrails` block): categories, rule ids, reasons, conflicts, exceptions, catalog version/hash — references only, never rule bodies. |
| **Runtime expanded guardrails** | The machine-local resolved-text expansion of the Effective Guardrail Set (`{{paths.local}}/tasks/<task-id>/effective-guardrails.yaml`, `guardrails/injection.md`) — regenerated per execution, never committed. |

## Supported AI Coding Agents

| Agent ID | Product | Provider |
|---|---|---|
| `claude-code` | Claude | Anthropic |
| `codex` | OpenAI Codex | OpenAI |
| `gemini-cli` | Gemini CLI | Google |
| `antigravity-cli` | Antigravity CLI | Google |
| `github-copilot` | GitHub Copilot | GitHub |

Current beta release support is `claude-code`, `codex`, and `gemini-cli`. The
`antigravity-cli` and `github-copilot` adapters remain declared but are deferred. Release
support never substitutes for specification status, materialization status, local
availability, or executed native runtime verification.

The legacy `openai` adapter ID is not accepted; OpenAI Codex uses `codex`.
The legacy `antigravity` adapter ID is intentionally rejected because it combined two
different Google coding agents; choose `gemini-cli` or `antigravity-cli` explicitly.

## Neutral Commands And Native Invocation

Neutral Poimen operations, in two groups that together form the complete Poimen flow:

```text
Framework adoption (once per repo, not repeatable task phases):
  poimen config - adapter-native workspace-knowledge handoff

Per-change delivery lifecycle (repeatable per software change):
  poimen requirements - poimen analysis - poimen clarify - poimen plan -
  poimen implement - poimen test - poimen review

Project maintenance (human-invoked framework upkeep):
  poimen skill add - poimen add-guardrail
```

| Neutral operation | Claude | OpenAI Codex | Gemini CLI | Antigravity CLI | GitHub Copilot |
|---|---|---|---|---|---|
| `poimen config` | `/{{commands.skill_prefix}}-config` | `${{commands.skill_prefix}}-config` | `/{{commands.skill_prefix}}-config` | shared skill guidance | shared skill guidance |
| Workspace Knowledge | `/{{commands.skill_prefix}}-knowledge` | `${{commands.skill_prefix}}-knowledge` | `/{{commands.skill_prefix}}-knowledge` | shared skill guidance | shared skill guidance |
| `poimen skill add` | `poimen skill add` (CLI, no native launcher) | `poimen skill add` (CLI, no native launcher) | `poimen skill add` (CLI, no native launcher) | `poimen skill add` (CLI, no native launcher) | `poimen skill add` (CLI, no native launcher) |
| `poimen add-guardrail` | `/{{commands.skill_prefix}}-add-guardrail` | `${{commands.skill_prefix}}-add-guardrail` | `/{{commands.skill_prefix}}-add-guardrail` | shared skill guidance | shared skill guidance |
| `poimen requirements` | `/{{commands.skill_prefix}}-requirements` | `${{commands.skill_prefix}}-requirements` | `/{{commands.skill_prefix}}-requirements` | shared skill guidance | shared skill guidance |
| `poimen analysis` | `/{{commands.skill_prefix}}-analysis` | `${{commands.skill_prefix}}-analysis` | `/{{commands.skill_prefix}}-analysis` | shared skill guidance | shared skill guidance |
| `poimen clarify` | `/{{commands.skill_prefix}}-clarify` | `${{commands.skill_prefix}}-clarify` | `/{{commands.skill_prefix}}-clarify` | shared skill guidance | shared skill guidance |
| `poimen plan` | `/{{commands.skill_prefix}}-plan` | `${{commands.skill_prefix}}-plan` | `/{{commands.skill_prefix}}-plan` | shared skill guidance | shared skill guidance |
| `poimen implement` | `/{{commands.skill_prefix}}-implement` | `${{commands.skill_prefix}}-implement` | `/{{commands.skill_prefix}}-implement` | shared skill guidance | shared skill guidance |
| `poimen test` | `/{{commands.skill_prefix}}-test` | `${{commands.skill_prefix}}-test` | `/{{commands.skill_prefix}}-test` | shared skill guidance | shared skill guidance |
| `poimen review` | `/{{commands.skill_prefix}}-review` | `${{commands.skill_prefix}}-review` | `/{{commands.skill_prefix}}-review` | shared skill guidance | shared skill guidance |

Codex skills are explicitly referenced with `$skill-name` or selected through `/skills`.
Gemini CLI owns `GEMINI.md` and `.gemini/**` command files. Antigravity CLI is
currently a shared-skill/MCP adapter without `.gemini/**`. Never document
`/{{commands.skill_prefix}}-*` as Codex-native syntax, and never document
`${{commands.skill_prefix}}-*` as slash-command-agent syntax.

## Manual Lifecycle Control

All Poimen workflows are human-invoked, always:

- Claude Code: every generated skill must set `disable-model-invocation: true`.
- OpenAI Codex: every generated shared skill must include `agents/openai.yaml` with
  `policy.allow_implicit_invocation: false`.
- Gemini CLI: generated commands and shared skills state explicit-only invocation and
  no phase auto-starts another phase.
- Antigravity CLI: shared skills are advisory/manual-only until official runtime docs
  expose a stronger project command or skill mechanism.
- GitHub Copilot: shared skills and custom agents are advisory/manual-only; repo
  instructions must preserve human phase-gate control.

These are binding contracts on adapter materializers.

## Directory Tiers

Poimen separates reusable framework from project content from machine-local state
across three top-level directories:

| Tier | Directory | Git | Contents |
|---|---|---|---|
| **Framework** | `.poimen/` | committed | Project-independent reusable framework, with neutral core contracts and optional coding-agent, provider, integration, and technology adapters: governance, guardrails, roles, integrations, adapters, onboarding, templates, profiles, `poimen.yaml`. |
| **Project** | `{{paths.project}}/` | committed | The adopting repo's content: `project.yaml`, project `guardrails.md`, approved `knowledge/**`, and standalone-mode task artifacts. |
| **Local** | `{{paths.local}}/` | gitignored | Machine-local, never committed: `config.yaml`, workspace-control task artifacts, per-task runtime records, and raw evidence. No secrets. |

Nothing project-specific lives in `.poimen/`; nothing committed-worthy lives in
`{{paths.local}}/`.

## Configuration Scopes

| Scope | File | Contents |
|---|---|---|
| Tracked project | `{{paths.project}}/project.yaml` | Logical connections, capability preferences and policy, selected agents, onboarding state |
| Local (gitignored) | `{{paths.local}}/config.yaml` | Agent detection, model mappings, per-connection/per-agent readiness evidence |
| Native secure | Each agent/provider's own configuration | Credentials and authentication; never in Poimen files |

## Adapter Status Vocabulary

Reusable descriptors carry three distinct status axes; never a single flag, and never
project or machine facts:

```text
specification_status:       draft | reviewed | verified
materializer_status:        not-implemented | partial | implemented
runtime_validation_status:  not-applicable-at-framework-source-stage
```

Runtime validation is recorded per adopting repo/machine
(`{{paths.local}}/config.yaml`) only after an agent is selected.
# Workspace control-repo terms

- **Control repo:** a workspace root that owns all Poimen-generated artifacts.
- **Registered repo:** an explicitly allowlisted, independent Git source repo.
  Registration grants read scope for discovery, not silent write authority.
- **Local binding:** an ignored, machine-specific mapping from repo ID to canonical
  filesystem path. Its observed state is unbound, missing, unreadable, not-git, or available.
- **Repo classification:** human-asserted repo type, architecture type, business
  role, and deployment model. Workspace topology does not infer architecture.
- **Initialization session:** a stable persisted record of an initial or refresh onboarding
  attempt, including source snapshot, scan controls, handoff, approvals, and results.
- **Scan scope / scan depth:** independent controls for subject breadth and inspection
  detail during Workspace Knowledge (`<native-knowledge> [--scan full|business|technical|feature|changed|paths]`).
  The scan defaults to `full` when omitted. `--scan full` means Workspace Knowledge analyzes the complete allowed repository scope; it is not a
  context strategy, and a repository initialized with any scan scope may later use
  either context strategy.
- **Knowledge ID:** stable identity independent of a knowledge item's current file path.
