<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/brand/poimen-wordmark-on-dark.png">
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/brand/poimen-wordmark-on-light.png">
    <img alt="Poimen" src=".github/assets/brand/poimen-wordmark-on-light.png" width="560">
  </picture>
</p>

<h1 align="center">Poimen</h1>

Custom skills: `poimen skill add` imports a Markdown skill or directory with bounded
UTF-8 supporting files and asks for Global or Project ownership. Global skills are
copied to `~/.poimen/skills` and materialized to user-level agent directories
(`~/.claude/skills`, `~/.agents/skills`), so every project can use them without
repository copies. `--source-url` and `--source-revision` record the pinned upstream
source shown by `poimen skill list`; to update, remove and re-add from the source. By
default the installed skill is available to the agent on demand. Interactively, `poimen skill add`
shows a recommended routing (normally **Suggest when relevant**) and saves it only after you
choose Accept, Customize, or Manual only. `--policy suggest --phase plan --topic browser`
adds the same project-local mapping non-interactively; `--relevant-when "sprint planning"`
routes a skill that is not tied to any lifecycle phase. Use `poimen skill map list|set|remove`
to inspect or change mappings independently of the skill. A match is a suggestion, not
evidence of invocation; `--policy required` marks a skill as required when applicable, but
Poimen still cannot attest that the agent invoked it.

Poimen separates governed lifecycle commands from standalone skills. `/workspace-lifecycle <command>` (Codex `$workspace-lifecycle`) selects one governed command. The existing lifecycle Testing command (`/poimen-test` for Claude Code and Gemini CLI; `$poimen-test` for Codex) remains available and validates the current task. The standalone `/test <smoke|sanity|regression|feature|full|custom>` capability tests a selected application or scope without advancing lifecycle state. Codex uses `$test`; Claude Code and Gemini CLI use `/test` when the generated command is active. See [the lifecycle router](framework/workflows/workspace-lifecycle.md) and [standalone testing contract](framework/workflows/standalone-test.md).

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
- [Routing](#routing)
- [Start Your First Task](#start-your-first-task)
- [Supported AI Coding Agents](#supported-ai-coding-agents)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## Prerequisites

- 🟢 Node.js 22 or newer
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
Claude Code or Gemini CLI:  /poimen-workspace-knowledge --here --scan full
OpenAI Codex:                $poimen-workspace-knowledge --here --scan full
```

For a workspace repository, status substitutes the registered repository ID. Workspace Knowledge asks
before semantic analysis and again before writing evidence-supported knowledge. Review
the generated knowledge and choose approval, review later, or scoped revisions, then run
`poimen status` again.

## Routing

`poimen route` opens one menu for **Models, Skills, Profiles, Guardrails, Integrations**,
and **View resolved routing**. Shortcuts: `poimen model route`, `poimen skill route`,
`poimen profile route`, `poimen guardrail route`, `poimen integration route`.

- **Models** route by capability (`frontier-long-horizon`, `deep-reasoning`,
  `balanced-engineering`, `fast-bounded-worker`). Each capability can hold several
  prioritized routes (agent + model) for agents configured through setup. Fallback to the
  next route happens only for objective reasons (agent/model unavailable, provider error,
  unsupported configuration, policy restriction), never because an answer was poor.
- **Skills** use Manual only, Suggest when relevant, or Required when applicable, with
  optional lifecycle phases, topics, paths, or contexts such as `sprint planning`.
- **Profiles**, **Guardrails**, and **Integrations** show their existing activation,
  applicability, and readiness. Guardrails are read-only: the most restrictive applicable
  guardrail wins and routing cannot weaken one.
- `poimen route resolve --phase plan --risk high --topic authentication` explains what
  applies and why, without writing. Routing never selects lifecycle phases.

Existing workspaces keep working unchanged after upgrading: `poimen route` offers
**Review migration** (existing model mappings become priority routes; unrouted skills show
Needs Review) or **Continue with existing behavior**. See
[routing governance](framework/governance/routing.md).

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

Run `poimen status` to get the exact next command for the configured repository. Agent
availability, authentication, and runtime verification remain local facts; catalog
support alone does not prove them.

## Documentation

📚 The complete guide covers workspace management, integrations, models, skills, knowledge
management, advanced lifecycle behavior, and the CLI reference. It is maintained in the
separate `poimen-docs` project. A public link will be added here only after its first
deployment is live and verified.

## Contributing

🤝 See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and
[SUPPORT.md](SUPPORT.md) for project policies and support guidance.

## License

Poimen is licensed under the [MIT License](LICENSE).
