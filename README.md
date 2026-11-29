<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/brand/poimen-wordmark-on-dark.png">
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/brand/poimen-wordmark-on-light.png">
    <img alt="Poimen" src=".github/assets/brand/poimen-wordmark-on-light.png" width="560">
  </picture>
</p>

<h1 align="center">Poimen</h1>

<p align="center">Agent-agnostic governance for AI-assisted engineering delivery.</p>

## What is Poimen?

Poimen is an open-source, agent-agnostic governance framework for AI-assisted software
engineering delivery. It gives coding agents reviewable repository knowledge, explicit
workflow contracts, scoped context, evidence rules, and clear human decision points.

🧭 The newcomer path is intentionally short:

```text
Install Poimen → poimen setup → poimen status → run Workspace Knowledge once
→ review knowledge → poimen status → start Requirements
```

## Why Poimen?

- 🤖 **Agent independence:** use the same governance model across supported AI coding agents.
- 🛡️ **Explicit delivery governance:** Manual and Auto modes have documented boundaries,
  approvals, and stop conditions.
- 🧠 **Reviewable repository context:** project knowledge is evidence-supported, scoped, and
  available for human review.
- 🔎 **Evidence-backed decisions:** executed, inspected, proposed, and unavailable results
  remain distinct.
- 🧪 **Durable test ownership:** adopting projects keep their own tests and native runners;
  browser integrations provide separate supplemental evidence, and Testing generates a
  deterministic local Poimen dashboard without committing raw evidence.
- 🧪 **Independent AI review:** implementation review is separated from the agent doing the
  delivery work.
- 🎯 **Blast-radius-aware governance:** risk classification is backed by an explicit
  impact/exposure assessment, not a guess, and scales the controls a task must satisfy.
- 🕵️ **Specialist reviewers:** code, architecture, security, and test reviewers run with
  `full` (default), `auto`, or explicit selection — always followed by the mandatory,
  non-removable independent review.
- 👤 **Final human authority:** humans retain approval, scope, and final-review decisions.
- 🗂️ **Workspace support:** one control repository can govern explicitly registered source
  repositories without silently expanding scope.

## Table of Contents

- [What is Poimen?](#what-is-poimen)
- [Why Poimen?](#why-poimen)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Setup](#setup)
- [After Setup](#after-setup)
- [Start Your First Task](#start-your-first-task)
- [Supported AI Coding Agents](#supported-ai-coding-agents)
- [Skills and lifecycle commands](#skills-and-lifecycle-commands)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Model routing](#model-routing)
- [Upgrade existing Poimen workspaces](#upgrade-existing-poimen-workspaces-beta)
- [CLI presentation and integration readiness](#cli-presentation-and-integration-readiness)
- [Poimen Aurora terminal appearance](#poimen-aurora-terminal-appearance)
- [Skill listing and Claude model choices](#skill-listing-and-claude-model-choices)
- [License](#license)

## Prerequisites

- 🟢 Node.js 22.13 or newer
- 🔀 Git
- 🤖 One [supported AI coding agent](#supported-ai-coding-agents) installed locally

## Installation

🧰 Poimen is currently installed from its public source checkout; npm registry publication
is not claimed for this beta.

```bash
git clone https://github.com/marioatef94/sdlc-ai.git poimen
cd poimen
npm ci
npm run build
npm link
```

To update a linked checkout later, rebuild in place; the `poimen` link keeps working:

```bash
cd poimen
git pull
npm ci
npm run build
```

Then refresh repositories you already configured, for example `poimen upgrade --root ~/code`
(or `poimen upgrade --workspace /path/to/your-project`). See
[Upgrade existing Poimen workspaces](#upgrade-existing-poimen-workspaces-beta).

Then leave the Poimen checkout and enter the Git repository you want to configure:

```bash
cd /path/to/your-project
```

## Setup

⚙️ Run first-time configuration from the target repository:

```bash
poimen setup
```

Setup previews its changes, materializes the selected agent-native workflows, and asks
for human confirmation. It does not analyze source code, create repository knowledge,
authenticate integrations, or start Requirements.

The optional integrations step records only project intent, logical connection instances,
capabilities, allowed agents, preferences, and governance. Poimen knows **what capability
is needed**; your AI coding agent knows **how to access it**. Integration is not synonymous
with MCP, provider is not connection, and configured/resolved/used are distinct states.

Browser testing follows the same provider-neutral model. Playwright is one optional
provider, not a Poimen dependency, and Poimen does not force Playwright Test installation.
Durable tests live in the adopting repository and pass only when its native runner actually
executes them; browser MCP observations remain supplemental. Testing reports are generated
locally under the machine-local task tree, while credentials, cookies, authentication
state, and raw evidence remain local and are never embedded in the dashboard.

## After Setup

🔎 Check readiness and the next action:

```bash
poimen status
```

`poimen status` is read-only. A successfully rendered result exits 0 even when it reports
setup work or a blocker; use `poimen config validate` for deterministic persisted-
configuration validation.

Choose one enabled coding agent and run the single Workspace Knowledge command shown by
status. Do not run Workspace Knowledge once per agent.

```text
Claude Code or Gemini CLI:  /poimen-knowledge --here
OpenAI Codex:                $poimen-knowledge --here
```

For a workspace repository, status substitutes the registered repository ID. Workspace Knowledge asks
before semantic analysis and again before writing evidence-supported knowledge. Review
the generated knowledge and choose approval, review later, or scoped revisions, then run
`poimen status` again.

## Start Your First Task

🚀 Manual Mode is the default and recommended choice for a first Requirements task. A human
invokes each phase, and each phase completes and stops.

```text
Claude Code or Gemini CLI:  /poimen-requirements "<request>"
OpenAI Codex:                $poimen-requirements "<request>"
```

Auto Mode is an explicit Requirements opt-in:

```text
/poimen-requirements --mode auto "<request>"
$poimen-requirements --mode auto "<request>"
```

Auto Mode remains policy-constrained and always stops for final human review.

Add `--phase custom` to either Requirements invocation to choose phases interactively;
omitting it uses the full lifecycle. Claude Code and Gemini CLI use
`/poimen-requirements --mode manual --phase custom "ZOE-123"`; Codex uses
`$poimen-requirements --mode auto --phase custom "ZOE-123"`. The ordered selection is
previewed for confirmation, editing, or cancellation before the task starts. No
`--phases` list is accepted. Custom selection requires an interactive session.

## Supported AI Coding Agents

The current beta supports the following agent-native workflow surfaces:

| AI coding agent | Native workflow prefix | Example first-task command |
| --- | --- | --- |
| Claude Code | `/` | `/poimen-requirements "fix login validation"` |
| OpenAI Codex | `$` | `$poimen-requirements "fix login validation"` |
| Gemini CLI | `/` | `/poimen-requirements "fix login validation"` |

All three are **beta**: adapter specifications are `draft` and native materialization is `partial`, and Claude Code and Codex are the only ones exercised end to end. Antigravity CLI and GitHub Copilot are catalogued but deferred.

Run `poimen status` to get the exact next command for the configured repository. Agent
availability, authentication, and runtime verification remain local facts; catalog
support alone does not prove them.

## Skills and lifecycle commands

`poimen skill add` imports a Markdown skill or directory with bounded
UTF-8 supporting files and asks for Global or Project ownership. Global skills are
copied to `~/.poimen/skills` and materialized to user-level agent directories
(`~/.claude/skills`, `~/.agents/skills`), so every project can use them without
repository copies. `--source-url` and `--source-revision` record the pinned upstream
source shown by `poimen skill list`; to update, remove and re-add from the source. By
default the installed skill is available to the agent on demand. `--policy suggest --phase plan
--topic browser` adds a project-local mapping, evaluated by `poimen context resolve`.
Use `poimen skill map list|set|remove` to inspect or change mappings independently
of the skill. A phase match is a suggestion, not evidence of invocation. `require`
is unavailable because native invocation cannot currently be verified.

Poimen separates governed lifecycle commands from standalone skills. `/workspace-lifecycle <command>` (Codex `$workspace-lifecycle`) selects one governed command. The existing lifecycle Testing command (`/poimen-test` for Claude Code and Gemini CLI; `$poimen-test` for Codex) remains available and validates the current task. The standalone `/test <smoke|sanity|regression|feature|full|custom>` capability tests a selected application or scope without advancing lifecycle state. Codex uses `$test`; Claude Code and Gemini CLI use `/test` when the generated command is active. See [the lifecycle router](framework/workflows/workspace-lifecycle.md) and [standalone testing contract](framework/workflows/standalone-test.md).

### Task branches and uncommitted changes

Requirements creates a local task branch with `poimen task branch`. If a repository has uncommitted changes it stops with `WAITING_FOR_HUMAN` (exit 2) and lists the choices — none is preselected: carry changes, stage everything and move, discard tracked changes and switch (destructive; needs `--confirm-discard <repo-id>`, and the discarded changes are first saved as a patch under `.poimen-local/discarded/`), use an isolated Git worktree (optional), or clean manually. Poimen never commits, stashes, pushes or deletes untracked files.

## Documentation

📚 The complete guide covers workspace management, integrations, models, skills, knowledge
management, advanced lifecycle behavior, and the CLI reference. It is maintained in the
separate `poimen-docs` project. A public link will be added here only after its first
deployment is live and verified.

## Contributing

🤝 See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and
[SUPPORT.md](SUPPORT.md) for project policies and support guidance.

## Model routing

`poimen model set` configures existing machine-local per-agent capability mappings. `poimen model resolve --task <id> --agent <active-agent> --phase <phase> --json` prepares native intent; `context resolve --active-agent <id>` integrates it with bounded local worker envelopes. Zero mappings retain native inheritance with a warning; partial or unverified mappings block required work. Parents dispatch configured work through native Claude Agent or Codex spawn_agent, await artifacts, and record trustworthy observed metadata using `poimen model record`. Unknown or substituted models preserve work and pause before PASS. Attestation, rendering and tests never prove a live model ran. V1 stays inside the active adapter; core manifests remain capability-neutral. See `framework/governance/model-routing.md`.

`poimen model set` guides agent → capability → native candidates or manual fallback → local save. Codex uses its installed app-server catalog; Claude Code offers its documented model aliases (see below) with manual entry. Selection remains unverified until explicit attestation. Existing mappings offer Change, Verify, Remove and Back. Continue across capabilities or agents; Esc goes back and Ctrl+C preserves earlier saved mappings. `poimen model list` shows every enabled capability and its status.

### Global defaults and project overrides

The interactive `poimen model set` asks where mappings apply. **Global** defaults are stored in `POIMEN_HOME/model-mappings.yaml` (default `~/.poimen`) and apply to every project on the machine; **Project** mappings live in the ignored `.poimen-local/config.yaml` and always win over a global default for the same agent and capability. A global default never enables an agent and is always recorded as unverified. Scripted forms:

```bash
poimen model set claude-code deep-reasoning opus --yes                 # this project only
poimen model set claude-code deep-reasoning opus --scope global --yes  # machine-wide default
```

## Upgrade existing Poimen workspaces (beta)

`poimen --version` displays the installed CLI version. `poimen upgrade` detects configured workspaces in the current directory and its immediate siblings, compares their recorded CLI versions with the installed CLI, and offers interactive multi-selection (all eligible workspaces preselected). A single batch approval precedes any changes.

```bash
poimen upgrade --dry-run
poimen upgrade
poimen upgrade --all
poimen upgrade --workspace /path/to/project
poimen upgrade --root /path/to/projects --all
```

The command reuses Poimen's managed-file reconciliation and post-write validation, preserves knowledge and task history, and blocks conflicts, unapproved or unproven removals, unrecognized versions, and migrations across major/minor release families. `--yes` requires an explicit `--workspace` or `--all`. Discovery is bounded and **does not scan the full computer**; use `--root` for other project folders. Upgrade does not install a new npm package, verify the latest published release, or claim versions are deprecated without a published support policy. Cross-release migrations, complete backward compatibility, and automated rollback across multiple workspaces remain future work; each workspace is processed independently.

### Generated-file conflicts, Smart Merge, and recovery

A matching version is not treated as proof that generated files are identical: every upgrade compares each generated file (native skills, workers, rendered agent files) with a fresh render, ignoring line endings. The committed ledger `.poimen/generated-files.yaml` records, per file, the pure render Poimen last delivered (`baseline_sha256`) and what was written (`written_sha256`). Each differing file is classified:

- **known generated change** — unmodified Poimen output; previewed as an `UPDATE`.
- **local customization, no Poimen update** — kept; nothing to deliver and the upgrade is not blocked.
- **local modification** — local changes and new Poimen content; Smart Merge proposes a three-way merge from the verified baseline.
- **unverified provenance** — no ledger record (for example, a workspace configured before the ledger existed); Smart Merge only proposes conservative two-way results. Provenance is never invented.

Interactively, `poimen upgrade` first analyzes every generated file and prints one summary per workspace: **safely merged**, **unresolved conflicts** (no merge proposal), **special review** (a proposal that needs an individual decision), and **unchanged**, with each file's `+added -removed` line counts. It then offers:

- **Accept All Safe Merges** (recommended, selected by default) — approves only the validated safe merges together, then asks about every remaining file one by one.
- **Review & Accept One by One** — decides every file individually, safe merges included.
- **Review Only Unresolved Conflicts** — decides only the files that are not safe; safe merges are left unchanged for this run.
- **Cancel** — writes nothing for that workspace.

Show All Differences, Use Poimen Version for All, and Keep Local Version for All remain below these. Every path still ends with the usual preview and `Apply … ? [Y/n]` confirmation. Ctrl+C at any prompt cancels without writing. With `--dry-run`, `--yes`, or no terminal, nothing is prompted. Non-interactively:

```bash
poimen upgrade --workspace /path/to/project --dry-run --diff
poimen upgrade --workspace /path/to/project --strategy smart --yes
poimen upgrade --workspace /path/to/project --resolve .claude/skills/poimen-plan/SKILL.md=merge --yes
poimen upgrade --workspace /path/to/project --resolve .agents/skills/poimen-plan/SKILL.md=generated --resolve .claude/skills/poimen-test/SKILL.md=keep --yes
```

- A merge is **safe for group approval** only when the baseline is verified (from `.poimen/generated-baselines/` or git history), local and Poimen changes touch separate regions, the result parses, and guardrail checks pass: Poimen-owned frontmatter such as `disable-model-invocation: true`, the generated marker, approval and guardrail wording, and policy keys must match the current render. Overlaps, TOML files, legacy files, and guardrail-affecting results always need an individual decision. **Accept All Safe Merges** additionally covers one legacy shape: a non-empty local file whose only difference is lines the current render adds ("Poimen additions only"), where accepting restores Poimen content and drops nothing local. That extension is interactive only; `--strategy smart` is unchanged. Heuristic overlap proposals, local-only adoptions, emptied files, and AI proposals are never bulk-approved.
- `--strategy smart` applies only the safe group; everything else still blocks until decided. `--resolve <path>=merge|generated|keep` is repeatable and requires `--workspace`. `=keep` applies to that run only.
- Before writing, the original of every changed file is saved to `.poimen-local/upgrade-backups/<timestamp>/files/` with a `journal.json`. Failed validation rolls everything back. If an upgrade is interrupted, later upgrades block until `poimen upgrade --workspace /path/to/project --recover` (preview it with `--dry-run`); recovery refuses and changes nothing if a file was edited since.
- Dry-run writes nothing: no journal, backups, ledger, or baselines. Once resolved, repeated upgrades report no changes.

## CLI presentation and integration readiness

Interactive terminal commands display the adaptive Poimen wordmark and a short
description. Branding is omitted from redirected output, help/version responses,
and machine-readable or agent-native command output.

`poimen status` displays one row per logical integration: a compact per-agent
readiness matrix for up to three agents on wide terminals, or a verified-agent
count on smaller terminals and for larger agent sets. `poimen config` and
integration review tables also collapse project-level connection information to
one row per connection. To inspect stored agent-local details and next actions,
use `poimen integration status <integration-id>`.

Poimen does not require every supported agent to be installed: guided
`poimen setup` only offers locally detected agents and no longer warns about
other optional agents that were not detected. At least one supported agent is
still required to complete guided setup.

These are presentation-only changes; existing project intent, machine-local
native readiness, tasks, and verification are not migrated. The updated CLI
renders the new interface directly, without running `poimen upgrade`.
`poimen upgrade` remains available to reconcile managed workspace files and
is covered by a simulated previous-version regression scenario. Remote
new-release notifications remain deferred until a declared package/release
channel exists; do not infer an npm release or call a version deprecated.

## Poimen Aurora terminal appearance

Poimen's interactive terminal presentation uses the **Aurora** palette:
blue `#367CF5`, violet `#8B5CF6`, coral `#F07891`, heading
`#83B4FF`, secondary text `#AAB6CB`, success `#55D6A0`,
warning `#F5BE68`, and error `#F07891`.

The original Poimen wordmark is retained, with its existing graphic segments
recolored. Semantic status headings use the same palette across terminal
commands. Rendering adapts to truecolor, 256-color and 16-color terminals,
and leaves the user's terminal background untouched. Plain and non-TTY/CI
rendering preserves command semantics and human-readable content.

This is **presentation-only**. No workflow, authorization, command argument,
project/local configuration, integration readiness or package version behavior
changes. `NO_COLOR`, `POIMEN_PLAIN=1`, unsafe Windows terminal and structured
outputs retain their existing opt-out behavior. Theme details are documented
in the separate `poimen-docs` repository (D-090).

## Skill listing and Claude model choices

`poimen skill list` displays a compact table with ID, skill name, provider/origin link, scope (Global or Project), and status. A pinned `--source-revision` is shown as `revision: …` after the status. In terminals that support OSC 8, the provider label opens the upstream source or local import folder; redirected output keeps the columns aligned and appends the destination (and revision) after the status. Imported skills are explicit-only by default (the agent will not auto-load untrusted content); pass `--allow-model-invocation` only for skills you trust. For Codex, Poimen generates the skill's `agents/openai.yaml` (`policy.allow_implicit_invocation`) from that choice, so an imported folder may not supply its own `agents/openai.yaml`; the `skill add` preview shows the effective invocation policy for each configured agent.

`poimen model set` offers Claude Code's documented model aliases (`default`, `sonnet`, `opus`, `haiku`, `fable`). **These are suggestions, not account-discovered models**: Claude Code does not publish an equivalent supported account-aware catalog interface. Check `/model` in Claude Code to see the choices actually available to your account and organization. Mapping a model does not verify execution.

## License

Poimen is licensed under the [MIT License](LICENSE).
