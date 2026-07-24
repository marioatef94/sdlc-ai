# Poimen

Poimen is an AI-assisted engineering delivery governance framework. Its CLI performs
deterministic configuration; semantic repo knowledge work stays inside an enabled AI
coding agent.

## CLI

```text
poimen setup
poimen config
```

`setup` collects the framework identity, workspace and control-repo identity, enabled AI
coding agents, registered repos, and machine-local bindings. It reviews and confirms one
consolidated mutation plan before writing. It does not analyze source code, generate
business or technical knowledge, store credentials, or start a lifecycle phase.

`config` shows the current configuration when invoked without flags. Configuration edits
use the same collect, validate, review, confirm, apply, and post-write validation pattern.
From a workspace control repo, `poimen config --manage-repos` interactively registers
additional repos without replacing the existing workspace registry or local bindings.
`poimen config --manage-integrations` configures provider-neutral integration policy and
non-secret native connection references. Poimen never stores credentials or automatically
changes MCP installation, authentication, activation, or permissions.

## Repo knowledge

After setup, initialize knowledge from an enabled agent’s native Poimen init skill:

```text
<native-poimen-init> repo --id <registered-repo-id>
<native-poimen-init> --here
```

Initialization requires an explicit scan mode: `full`, `business`, `technical`, `feature`,
`changed`, or `paths`. Missing mode-specific arguments show native usage and stop before
analysis.

Each adapter renders its own syntax. The skill requires separate default-No confirmations
before semantic analysis and before writes, validates its outputs, and stops for human
review.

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
```
