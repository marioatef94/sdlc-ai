<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/poimen-wordmark-on-dark.png">
    <img src="docs/assets/brand/poimen-wordmark-on-light.png" alt="Poimen" width="480">
  </picture>
</p>

<h1 align="center">Poimen</h1>

<p align="center">
  Agent-agnostic, evidence-driven SDLC governance for AI-assisted engineering.
</p>

Poimen is an AI-assisted engineering delivery **governance framework**. Its CLI performs
deterministic configuration — workspaces, coding agents, repos, integrations; all
semantic repo knowledge and lifecycle work stays inside an enabled AI coding agent,
invoked through Poimen's generated native workflows.

## 📖 Table of Contents

- [🧭 What is Poimen?](#-what-is-poimen)
- [✨ Why Poimen?](#-why-poimen)
- [✅ Prerequisites](#-prerequisites)
- [📦 Installation](#-installation)
- [⚙️ Setup](#️-setup)
- [🤖 Supported AI Coding Agents](#-supported-ai-coding-agents)
- [🔄 Engineering Lifecycle](#-engineering-lifecycle)
- [🧠 Project Knowledge & Context](#-project-knowledge--context)
- [🛡️ Governance & Evidence](#️-governance--evidence)
- [📚 Documentation](#-documentation)
- [🧪 Development & Testing](#-development--testing)
- [🤝 Contributing](#-contributing)
- [📄 License](#-license)

## 🧭 What is Poimen?

Poimen surrounds an AI coding agent with:

- deterministic configuration (workspaces, repos, agents, integrations, models, profiles)
- explicit, human-invoked lifecycle phases (no phase silently starts the next)
- project and workspace knowledge, generated on demand rather than automatically
- guardrails, roles, profiles, and custom skills
- integration intent management for external systems (issue trackers, source control,
  cloud, design, browser testing)
- evidence-backed validation that distinguishes executed, inspected, proposed, and
  unavailable results
- independent AI review as a distinct step, with final human review always required

The Poimen **CLI** performs deterministic work only — reading and writing configuration,
validating state, materializing generated files. It never analyzes source code, writes
business or technical knowledge, or reasons about your repository. That work — init,
requirements, planning, implementation, testing, review — happens inside whichever
supported AI coding agent you've enabled, through native workflows Poimen generates for
it (e.g. `/poimen-init` in Claude Code, `$poimen-init` in Codex).

## ✨ Why Poimen?

- **Coding-agent, model, and provider independence** — the same governance contracts
  render into each supported agent's native surface; you are not locked into one agent.
- **Explicit lifecycle governance** — every phase is human-invoked and stops; a phase may
  recommend the next one but never starts it automatically. Human review is the final
  authority in every mode.
- **Lazy, context-aware knowledge loading** — project knowledge is generated only when
  you explicitly invoke `init`, and is loaded selectively rather than bulk-loaded.
- **Persistent, federated repository knowledge** — knowledge lives with the repository it
  describes and survives across sessions and workspace members.
- **Workspace and multi-repository support** — a control repository can register and
  coordinate knowledge/config across multiple member repositories.
- **Evidence and provenance** — every claim in generated reports is tagged as executed,
  inspected, proposed, unavailable, or human-only; nothing is silently promoted to
  "verified."
- **Guardrails and independent review** as first-class, auditable steps, not afterthoughts.

## ✅ Prerequisites

- **Node.js ≥ 22** and **npm** (see `engines` in [`package.json`](package.json))
- **Git**, and a Git repository or workspace you want to configure
- At least one [supported AI coding agent](#-supported-ai-coding-agents) installed, to
  run the semantic (init/requirements/implementation/review) side of the workflow
- Tested in CI on Ubuntu, macOS, and Windows (see
  [`.github/workflows/ci.yml`](.github/workflows/ci.yml))

## 📦 Installation

### Try Poimen from source

The public repository is the current beta installation source. The `poimen` npm package
is intentionally not published yet.

First, build and link the CLI from the Poimen checkout:

```bash
git clone https://github.com/marioatef94/sdlc-ai.git poimen
cd poimen
npm ci
npm run build
npm link
```

Then leave that checkout and enter the unrelated Git repository you actually want Poimen
to configure:

```bash
cd /path/to/your-project
poimen setup --dry-run
```

`poimen setup` always targets the current working directory. Do not run it from the Poimen
source checkout unless you intentionally want to configure Poimen itself.

The built CLI can also be inspected without linking:

```bash
node /path/to/poimen/dist/cli.js --help
```

## ⚙️ Setup

### Try Poimen

From your target repository, preview the complete setup plan with no writes:

```bash
poimen setup --dry-run
```

Setup displays the resolved target repository before collecting choices. The review shows
what may be written:

- **Tracked / portable:** framework policy, project configuration, and managed instruction
  sections.
- **Machine-local / Gitignored:** local path bindings, concrete model mappings, readiness
  state, and raw/local evidence.
- **Agent-native:** Claude, Codex, or Gemini files declared by the selected adapters.
- **Credentials:** never stored by Poimen.

### Use Poimen

Run the real setup from that same target repository:

```bash
poimen setup
```

Recommended first-run choices are the default `poimen` namespace, a standalone repository
for one Git repo, one or more detected beta agents, and skipping optional integrations
unless you need them now. A custom namespace remains available after choosing not to use
the recommended default. Workspace mode is for one control repository coordinating
multiple explicitly registered repositories; workspace-member mode remains compatibility
behavior and is not promoted for new setup.

Normal binary confirmations show **Yes first and selected by default**. Explicit safety or
disposition menus with several choices retain no default.

```text
TERMINAL: poimen setup
  → review and approve deterministic configuration
  → setup stops
AI CODING AGENT: invoke the displayed native init command
  → init stops for knowledge review
  → Requirements does not start automatically
```

`setup` detects the installed adapter catalog and offers only locally available AI
coding agents, with one or more required. It collects framework identity, workspace and
control-repo identity, registered repos, and optional integration intent, then reviews
and confirms one consolidated mutation plan before writing anything.

`setup` does **not**:

- analyze source code or generate business/technical knowledge
- store credentials, or authenticate/install/configure native MCP servers
- start a lifecycle phase automatically

Setup completion immediately shows the native init command for each selected agent. Run
that command **inside the named AI coding agent**, not in the operating-system shell.

### Configure Poimen deeply

These are **terminal commands**. `config` is the read-only dashboard; `config validate`
checks persisted state without changing it.

```bash
poimen repo list
poimen repo add
poimen integration list [--filter <query>]
poimen integration add
poimen integration status [integration-id]
poimen model list|set|remove
poimen profile list|recommend|enable|disable
poimen skill add|list|remove
```

## 🤖 Supported AI Coding Agents

Poimen retains five declared adapters, but the current beta support boundary is narrower.
**Release support, adapter declaration, materialization, local availability, and native
runtime verification are separate facts.** Normal setup offers beta adapters only.

| Agent | Poimen ID | Release support | Native invocation | Materialization | Runtime verification |
|---|---|---|---|---|---|
| Claude Code | `claude-code` | beta | `/poimen-<workflow>` | partial | not verified |
| OpenAI Codex | `codex` | beta | `$poimen-<workflow>` | partial | not verified |
| Gemini CLI | `gemini-cli` | beta | `/poimen-<workflow>` | partial | not verified |
| Antigravity CLI | `antigravity-cli` | deferred / experimental | advisory skill use | partial | not verified |
| GitHub Copilot | `github-copilot` | deferred | `/poimen-<workflow>` | partial | not verified |

Enabling an agent through Poimen means configuring/materializing Poimen's native
integration for it — **Poimen does not install, download, or authenticate any
third-party coding-agent software.** You still need each agent installed independently.

```bash
poimen agent list
poimen agent add <agent-id>
poimen agent status [agent-id]
poimen agent verify [agent-id]
poimen agent remove <agent-id>
```

A customized framework namespace replaces `poimen` consistently in generated names and
commands (for example `/acme-tasks` or `$acme-tasks`); the CLI executable remains `poimen`.

## 🔄 Engineering Lifecycle

Requirements can begin from a ticket, a free-text request, or one readable text source,
using the enabled agent's native invocation — for example
`/poimen-requirements --file docs/request.md` in Claude Code, or
`$poimen-requirements --file docs/request.md` in Codex. Requirements also accepts
`--mode manual|auto`; manual is the default. Explicit auto authorization is task-local,
constrained by an authoritative pause policy, intended for bounded low-risk work, and
always stops for final human review.

Requirements provisions a local task branch before writing any task artifacts. A ticket
ID (`EXAMPLE-123`) keeps that exact branch name; free-text/document requests get a short
namespace-prefixed name (`poimen-fix-search-icons`). Poimen never fetches or pushes.

Beyond the formal lifecycle, `/poimen-goal "fix the parser regression"` (or
`$poimen-goal` in Codex) delivers one focused, measurable outcome outside lifecycle
state — it never advances or completes lifecycle phases, and it prohibits deployment,
merge, push, publication, and any destructive or credential-touching action.

## 🧠 Project Knowledge & Context

`poimen setup` materializes the enabled agents' native Poimen workflows; it does **not**
generate project knowledge. Initialize explicitly inside the named coding agent, with a
required scan mode:

```text
CLAUDE CODE: /poimen-init --here --scan full
CODEX:       $poimen-init --here --scan full
GEMINI CLI:  /poimen-init --here --scan full
```

Scan modes: `full`, `business`, `technical`, `feature`, `changed`, `paths`. Init requires
separate confirmations before semantic analysis and before writes, validates the planned
artifact set against actual output, and stops for human review — it never starts
requirements automatically.

You do **not** need to configure a model mapping before init. Model mappings live only in
the Gitignored machine-local configuration. Missing or `pending` mappings mean Poimen
cannot name and attest a concrete model/capability mapping; they do not by themselves
prove that the agent is unusable or block native workflow execution. Manage mappings with
the focused terminal commands `poimen model list`, `poimen model set`, and
`poimen model remove`. Runtime and mapping verification require executed evidence;
rendered files, passing unit tests, or a successful `--version` probe are not native
workflow verification.

Knowledge is generated only where evidence supports it; missing categories are reported
as `No evidence found` rather than filled with placeholders. In a workspace, validate a
specific member from the control repo:

```bash
cd path/to/example-workspace
poimen knowledge validate --repository-id api-service --json
```

## 🛡️ Governance & Evidence

- Delivery defaults to manual: every phase is human-invoked and stops.
- Manual requirements, scope, and plan gates remain human approvals; final human review
  is mandatory in every mode.
- Evidence is honest: executed, inspected, proposed, and unavailable results are always
  distinguished — nothing is silently promoted to "verified."
- Poimen never deploys, merges, or writes secrets, and never fetches or pushes during
  requirements.
- External integration content (issue trackers, documents, etc.) is treated as
  untrusted input by design.

Poimen defines a set of logical **sub-agents (workers)** with bounded contracts and
routing; the selected coding agent — not the Poimen CLI — performs actual discovery,
spawning, and execution. Declared, materialized, and runtime-verified support are
tracked separately, and no adapter is currently marked runtime-verified. External
systems use one provider-neutral `integration-agent` per invocation, scoped to one
integration and one bounded operation set; credentials stay in each agent's native
secure configuration and are never stored by Poimen.

Full guardrail and evidence contracts live under `framework/governance/` and
`framework/guardrails/`.

## 📚 Documentation

**[📚 Read the full Poimen documentation →](https://marioatef94.github.io/sdlc-ai/)**

> This is the validation repository's GitHub Pages URL. It will change once Poimen's
> dedicated public repository exists.

Direct links into the generated site:

- [Getting started](https://marioatef94.github.io/sdlc-ai/#installation)
- [Configuration](https://marioatef94.github.io/sdlc-ai/#configuration-files)
- [Supported agents](https://marioatef94.github.io/sdlc-ai/#supported-agents)
- [Lifecycle](https://marioatef94.github.io/sdlc-ai/#lifecycle)
- [Integrations](https://marioatef94.github.io/sdlc-ai/#integrations)
- [Project knowledge](https://marioatef94.github.io/sdlc-ai/#knowledge-placement)
- [Contributing](CONTRIBUTING.md)

The site is generated from current executable definitions and framework
catalogs/contracts, and is committed so it can be opened locally (`docs/index.html`)
without a build, or hosted from `docs/` by GitHub Pages or another static host. Do not
edit `docs/index.html` or `docs/data/poimen-docs.json` directly — edit their
authoritative sources and regenerate:

```bash
npm run docs:generate
npm run docs:validate
npm run docs:build
```

## 🧪 Development & Testing

```bash
npm ci
npm run build
npm test
npm run test:package
npm run docs:build
```

`npm run test:package` builds a tarball with `npm pack`, installs it into an isolated
fixture, and smoke-tests the resulting CLI. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for
the full contributor workflow, branch naming, and PR expectations.

## 🤝 Contributing

Contributions are welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md) for setup, branch
naming, validation requirements, and the pull-request checklist. Report suspected
security vulnerabilities per [`SECURITY.md`](SECURITY.md), and general questions per
[`SUPPORT.md`](SUPPORT.md).

## 📄 License

[MIT](LICENSE)
