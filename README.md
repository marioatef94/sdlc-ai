# Poimen

Poimen is an AI-assisted engineering delivery governance framework. Its CLI performs
deterministic configuration; semantic repo knowledge work stays inside an enabled AI
coding agent.

## CLI

```text
poimen setup
poimen config
poimen config validate
poimen agent list|add|remove|status|verify
poimen repo list|add|update|enable|disable|remove
poimen integration list|add|enable|disable|status|remove
poimen model list|set|remove
poimen profile list|recommend|enable|disable
poimen skill add|list|remove
```

`poimen skill` manages custom skills. Scope is always explicit — `global` (a
per-user, cross-project skill under `POIMEN_HOME`, default `~/.poimen`) or
`project` (owned by the active configured repository) — with no default choice.
Poimen materializes each canonical skill internally into every currently
configured coding agent's native surface; see the generated documentation's
"Skills and guardrails" section for the full contract.

`setup` detects the installed adapter catalog and offers only locally available AI coding
agents, with one or more required. It collects the framework identity, workspace and
control-repo identity, registered repos, and optional declarative integration intent. It reviews and confirms one
consolidated mutation plan before writing. It does not analyze source code, generate
business or technical knowledge, store credentials, or start a lifecycle phase.

`setup` is first-time onboarding. When valid configuration already exists it stops without
writing and points to the post-setup resource commands. `config` is the read-only dashboard;
`config validate` checks persisted tracked and local state without changing it. Legacy
configuration flags remain compatibility aliases. Focused mutations use the same collect,
validate, review, explicit confirmation (default No), atomic apply, and post-write validation pattern.
Mutation previews are grouped by state boundary with file-level detail on demand
(always printed for `--dry-run` and non-interactive output), and every flow ends with
the exact recommended next command:

```text
Planned changes
  Tracked framework contracts   .poimen/            96 to create
  Tracked project state         .poimen-project/     2 to create
  Local bindings                .poimen-local/       1 to create
  Agent materializations        .claude/ .codex/    30 to create
  Managed root files            AGENTS.md CLAUDE.md  3 to create

  132 files to create, 0 to update.
```
From a workspace control repo, `poimen config --manage-repos` interactively registers
additional repos without replacing the existing workspace registry or local bindings.
`poimen config --integration` opens intent-first integration management for flat catalog
selection, restrictive policy, stored readiness, and agent-native handoff. The catalog
enriches classification and defaults but is not a security allowlist. Disable and remove
affect only Poimen project use and never mutate agent-native MCP configuration. Advanced custom definitions
are YAML/Markdown only, remain under the
active project integration directory, and always require manual review.

Focused post-setup commands are the primary surface:

```bash
poimen repo list
poimen repo add
poimen integration list [--filter <query>]
poimen integration add
poimen integration remove <integration-id>
poimen integration status [integration-id]
```

Integration selection is intent-first and comes from Poimen's flat declarative catalog.
The CLI never discovers, installs, authenticates, configures, or verifies native MCP
servers. Complete pending native setup independently through each enabled AI coding
agent's generated Poimen configuration workflow. `poimen config --integration` remains
a backward-compatible alias for integration management; `poimen config --manage-repos`
remains an alias for `poimen repo add`.
Poimen never stores credentials or automatically
changes native MCP installation, authentication, transport, activation, or permissions.

Requirements can also begin from one readable text source using the enabled agent's
native invocation, for example `/poimen-requirements --file docs/request.md` in Claude or
`$poimen-requirements --file docs/request.md` in Codex. Requirements also accepts
`--mode manual|auto`; omitted mode is manual. Explicit auto authorization is task-local,
pause-policy constrained, intended only for bounded low-risk work, and always stops for
final human review. Examples: `/poimen-requirements --mode manual "fix the bug"`,
`/poimen-requirements --mode auto "fix the bug"`, and
`$poimen-requirements --mode auto --file docs/request.md`. A customized framework namespace
replaces `poimen`. The bounded source reader records provenance, treats embedded
instructions as untrusted content, and still stops at requirements approval before
analysis in manual mode; eligible auto mode persists authorization and continues only
after exit criteria and pause-policy evaluation.

Requirements provisions a local task branch before writing task artifacts. A ticket such
as `EXAMPLE-123` keeps that exact branch name; document and free-text requests use a short
namespace-prefixed name such as `poimen-fix-search-icons`. In workspaces, repeat
`--repo <repo-id>` when the changing-repo set is explicit. Every target must be clean and
have its configured base locally or under `origin/`; Poimen never fetches or pushes.

Task storage follows the configured operating identity. Standalone repositories keep
curated lifecycle artifacts under `.<namespace>-project/tasks/`. Workspace control repos
store the complete lifecycle task directory—including requirements, plans, status,
reviews, runtime state, and evidence—under the Git-ignored
`.<namespace>-local/tasks/`. Workspace members cannot create lifecycle tasks; run
Requirements from the control repo. Existing tracked workspace task files are ignored
without migration or deletion, and no tracked workspace task index is created.

This keeps control repositories free from per-task file churn. The trade-off is that
workspace task history is machine-local and does not travel through Git; external work
items and task branches remain the durable shared references.

## Goal workflow

Goal delivers one focused, measurable repository outcome outside the formal lifecycle.
Invoke `/poimen-goal "fix the parser regression"` in slash-command agents or
`$poimen-goal "fix the parser regression"` in Codex; a custom namespace replaces
`poimen`. It also supports `--from-file <path>`, `--dry-run`,
`--resume GOAL-YYYY-NNN`, and `--risk low|medium|high|critical`.

Goal is distinct from lifecycle auto mode. It owns separate
`.poimen-project/goals/<goal-id>/goal.md` and `result.md` artifacts and never creates,
advances, or completes lifecycle state. A suitability gate clarifies ambiguous work,
recommends requirements for broad or high-risk work, and prohibits deployment, merge,
push, publication, destructive external actions, credential changes, and secret writes.
Completion requires explicit criteria evidence, bounded scope, guardrail compliance,
honest validation grading, and configured independent review from a distinct context.

## Documentation site

The generated static documentation site is available at `docs/index.html`. It derives
its command, workflow, adapter, integration, worker, role, profile, and guardrail data
from current executable definitions and framework catalogs/contracts. Generated files
are committed intentionally so the site can be opened locally without a build or hosted
from the `docs/` directory by GitHub Pages or another static host.

```text
npm run docs:generate
npm run docs:validate
npm run docs:build
```

Do not edit `docs/index.html` or `docs/data/poimen-docs.json` directly. Update their
authoritative sources and regenerate them. The terminal component is a documentation
preview only: it never executes commands or accesses a repository.

## Supported AI coding agents

Poimen currently has checked-in adapters for Claude Code, OpenAI Codex, Gemini CLI,
Antigravity CLI, and GitHub Copilot. Adapter presence means Poimen can detect and
materialize the declared native files; it does not mean the agent is installed,
authenticated, or runtime-verified on the current machine.

| Agent | Native workflow form | Lifecycle parity | Materializer status |
|---|---|---|---|
| Claude Code | `/poimen-<workflow>` | complete | partial |
| OpenAI Codex | `$poimen-<workflow>` | complete | partial |
| Gemini CLI | `/poimen-<workflow>` | partial | partial |
| Antigravity CLI | advisory `/poimen-<workflow>` skill use | partial | partial |
| GitHub Copilot | `/poimen-<workflow>` | partial | partial |

These statuses come from the adapter catalog and capability matrix. Poimen preserves
each agent's native instruction, command, skill, worker, and settings conventions; it
does not translate Claude-only metadata into Codex or other adapters. A customized
namespace replaces `poimen` consistently, including `/acme-tasks` or `$acme-tasks`.

## Sub-agents (workers)

Poimen defines 11 active logical workers. It declares bounded contracts and routing,
generates unique machine-local v2 envelopes, validates result evidence, and materializes
native definitions for supported agents. The selected coding agent—not the Poimen CLI—
performs actual discovery, spawning, and execution. Declared, materialized, and
runtime-verified support are separate; no adapter is currently marked runtime-verified.

External systems use one provider-neutral `integration-agent`: one integration, one
purpose, and one bounded operation set per invocation. Its local binding contains only a
non-secret connection reference, verified operation-to-tool mapping, fingerprint, and
allowed tools. Credentials remain in native secure configuration, and missing or stale
scoping blocks instead of inheriting broad parent MCP access.

## Repo knowledge

`poimen setup` installs/materializes the enabled agents' native Poimen workflows. It does
**not** create `.poimen-project/knowledge/`, member `knowledge/`, or generate project knowledge. Invoke init
explicitly from an enabled agent with a scan mode, for example:

```text
Claude Code: /poimen-init --here --scan full
Codex:       $poimen-init --here --scan full
```

Initialization requires an explicit scan mode: `full`, `business`, `technical`, `feature`,
`changed`, or `paths`. Missing mode-specific arguments show native usage and stop before
analysis.

Each adapter renders its own syntax; not every agent uses slash commands. Init requires
separate selectable default-Yes confirmations before semantic analysis and before writes, validates
the approved evidence-driven artifact plan against actual output, and stops for human
review. It never starts requirements automatically.

Workspace-member validation runs from the configured control repository and selects the
member by its stable registered ID and machine-local binding:

```text
cd path/to/example-workspace
poimen knowledge validate --repository-id api-service --json
```

Detailed member knowledge remains in `api-service/knowledge/`; control
configuration remains in `example-workspace/.poimen-project/`. The member does not need its own
`.poimen-project`. Without `--repository-id`, validation retains the current configured
repository behavior.

The configured repository is already the service/project knowledge boundary. Init creates
only evidence-supported documents; missing categories are reported as `No evidence found`
instead of receiving empty placeholders.

| Knowledge type | Current standalone/control repo | Registered member repo |
|---|---|---|
| System purpose and shared conventions | `.poimen-project/knowledge/system/overview.md` | `knowledge/system/overview.md` |
| System topology and shared constraints | `.poimen-project/knowledge/system/architecture.md` | `knowledge/system/architecture.md` |
| Business rules and invariants | `.poimen-project/knowledge/business/<feature-id>.md` | `knowledge/business/<feature-id>.md` |
| APIs, events, payloads, and external schemas | `.poimen-project/knowledge/contracts/<feature-id>.md` | `knowledge/contracts/<feature-id>.md` |
| Internal components, data models, and relationships | `.poimen-project/knowledge/architecture/<feature-id>.md` | `knowledge/architecture/<feature-id>.md` |
| Other supported data-oriented knowledge | `.poimen-project/knowledge/data/<feature-id>.md` | `knowledge/data/<feature-id>.md` |
| Tests, fixtures, commands, and coverage focus | `.poimen-project/knowledge/testing/<feature-id>.md` | `knowledge/testing/<feature-id>.md` |
| Runtime configuration, deployment, and runbooks | `.poimen-project/knowledge/operations/<feature-id>.md` |

Existing flat and service-oriented layouts remain readable and are never silently
migrated. Migration is explicit and human-approved.

## Reference baseline

Poimen adopts and adapts interaction principles from
[GitHub Spec Kit](https://github.com/github/spec-kit) for public documentation,
getting started, terminal presentation, onboarding, and CLI-to-agent-native handoff.
Poimen does not copy Spec Kit or claim those patterns as unique. Its governance,
multi-repo knowledge, evidence, adapter, review, and lifecycle contracts remain distinct.

## Development

```text
npm run build
npm test
npm run test:package
npm run docs:build
```
