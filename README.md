# Poimen

Poimen is an AI-assisted engineering delivery governance framework. Its CLI performs
deterministic configuration; semantic repo knowledge work stays inside an enabled AI
coding agent.

## CLI

```text
poimen setup
poimen config
```

`setup` detects the installed adapter catalog and offers only locally available AI coding
agents, with one or more required. It collects the framework identity, workspace and
control-repo identity, registered repos, and optional machine-local bindings. It reviews and confirms one
consolidated mutation plan before writing. It does not analyze source code, generate
business or technical knowledge, store credentials, or start a lifecycle phase.

`config` shows the current configuration when invoked without flags. Configuration edits
use the same collect, validate, review, confirm, apply, and post-write validation pattern.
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
`poimen config --integration` opens action-based integration management for
provider-neutral policy, per-agent non-secret bindings, scoped evidence-based verification,
and project-scoped declarative custom providers/capabilities. Each action has a focused
preview: policy editing does not ask for connection details; bind/change/unbind touches only
the selected Poimen-owned local binding; disable preserves bindings; remove deletes only
Poimen policy and bindings. Custom definitions are YAML/Markdown only, remain under the
active project integration directory, and always require manual review.
Poimen never stores credentials or automatically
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
