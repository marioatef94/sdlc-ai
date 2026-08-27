# Poimen

Poimen is an open-source, agent-agnostic governance framework for AI-assisted software
engineering delivery. It gives coding agents reviewable repository knowledge, explicit
workflow contracts, scoped context, evidence rules, and clear human decision points.

The newcomer path is intentionally short:

```text
Install Poimen → poimen setup → poimen status → run Init once
→ review knowledge → poimen status → start Requirements
```

Poimen does not deploy, merge, store credentials, or silently start Init or a delivery
phase. Integrations are untrusted inputs, and final authority remains human.

## Prerequisites

- Node.js 22 or newer
- Git
- One currently supported AI coding agent installed locally:
  Claude Code, OpenAI Codex, or Gemini CLI

## Install the current beta

Poimen is currently installed from its public source checkout; npm registry publication
is not claimed for this beta.

```bash
git clone https://github.com/marioatef94/sdlc-ai.git poimen
cd poimen
npm ci
npm run build
npm link
```

Then leave the Poimen checkout and enter the Git repository you actually want to use:

```bash
cd /path/to/your-project
poimen setup
```

`poimen setup` performs first-time deterministic configuration. It previews its changes,
materializes the selected agent-native workflows, and asks for human confirmation. It
does not analyze source code, create repository knowledge, authenticate integrations, or
start Requirements.

## Check where you are

Run this after setup and whenever you are unsure what to do next:

```bash
poimen status
```

`poimen status` is read-only. It answers: “Where am I, am I ready, and what should I do
next?” It reports blockers, repository knowledge state, the current task, and one next
action. A successfully rendered status result exits 0 even when it reports setup work or
a blocker; use `poimen config validate` for deterministic persisted-configuration
validation.

The command model is:

```text
poimen setup             First-time configuration
poimen status            Readiness, blockers, and the next action
poimen config            Complete read-only configuration dashboard
poimen config validate   Persisted-configuration validation
poimen <resource> ...    Focused ongoing management
```

## Initialize repository knowledge once

Choose one enabled coding agent and run the single Init command shown by
`poimen status`. Do not run Init once per agent.

Typical standalone forms are:

```text
Claude Code or Gemini CLI:  /poimen-init --here --scan full
OpenAI Codex:                $poimen-init --here --scan full
```

For a workspace repository, status substitutes its real registered repository ID. Init
asks before semantic analysis and again before writing evidence-supported knowledge. It
does not begin Requirements.

## Review the generated knowledge

Inspect the generated knowledge before delivery work. Init offers three human choices:

- Approve the exact validated revision.
- Review later and leave it visibly draft.
- Request scoped revisions.

Draft or partial knowledge is not silently treated as approved. After the review choice,
run `poimen status` again for the current state and next action.

## Start the first Requirements task

Manual Mode is the default and recommended choice for a first task. A human invokes each
phase; the phase completes and stops, and may recommend—but never starts—the next phase.

```text
Claude Code or Gemini CLI:  /poimen-requirements "<request>"
OpenAI Codex:                $poimen-requirements "<request>"
```

Auto Mode must be explicitly selected by the human at Requirements:

```text
/poimen-requirements --mode auto "<request>"
$poimen-requirements --mode auto "<request>"
```

Auto Mode may continue only the phases allowed by Poimen’s existing policy. It still
pauses for required human input, approval, contradictions, risk, scope growth, missing
evidence, and other governed conditions. Final human review is always mandatory.

## Full documentation

For workspace management, agents, integrations, optional model mappings, profiles,
skills, knowledge maintenance, context strategy, configuration details, the complete CLI
reference, and advanced lifecycle behavior, see the
[generated Poimen documentation](docs/index.html).

## Project boundaries

- The CLI owns deterministic configuration, validation, materialization, and state
  inspection.
- The selected AI coding agent owns semantic repository and lifecycle work through
  generated native workflows.
- Humans own approvals, scope decisions, and final review.
- Credentials are never stored by Poimen.
- No workflow may silently expand scope, deploy, merge, push, or publish.

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and
[SUPPORT.md](SUPPORT.md) for project policies. Poimen is licensed under the
[MIT License](LICENSE).
