---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# `poimen init --here` - Neutral Contract

Implementation status: **pilot-implemented** - the local multi-agent adoption pilot
implements `poimen init --here` with deterministic local repository discovery and draft
knowledge generation. Discovery is local-only: no AI coding agent, MCP, or network.

`poimen init --here` is a framework adoption workflow, the second step of
`config -> init`, not a repeatable task phase.

It onboards the current repository into Poimen: detects state, verifies selected
adapter materialization, reconciles configuration, and generates or reconciles draft
project knowledge. It never creates a task and never starts the requirements phase.

Initial agent selection and initial adapter materialization belong to
`poimen config --agent <agent-id>`. Init never selects a new agent and never performs
first-time materialization; it verifies and reconciles what configuration selected.

Native invocation after materialization:

| Agent | Entry point |
|---|---|
| Claude Code | `/{{commands.skill_prefix}}-init --here` |
| OpenAI Codex | `${{commands.skill_prefix}}-init --here` |
| Gemini CLI | `/{{commands.skill_prefix}}-init --here` |
| Antigravity CLI | shared-skill guidance |
| GitHub Copilot | shared-skill guidance |

## Flags

```text
--here      # operate on the current repository
--dry-run   # report everything init would create/change; write nothing
--refresh   # re-run discovery on an initialized project; reconcile rather than regenerate
```

## Preconditions

`poimen config --agent <agent-id>` must have selected at least one AI coding agent. If
configuration is missing: BLOCKED - recommend `poimen config --agent <agent-id>` and
stop.

## Procedure

1. Detect repository state and existing Poimen state: `.poimen/**`, adapter files,
   `{{paths.local}}/config.yaml`, selected agents, and prior initialization.
2. Discover progressively, locally and artifact-first:

   ```text
   metadata -> technology -> entry points -> infrastructure -> tests -> docs -> draft knowledge
   ```

3. Recommend profiles from `{{paths.runtime}}/profiles/`; the human confirms.
4. Verify and reconcile selected adapter materialization per
   `.poimen/adapters/<id>/adapter.yaml`, only for agents enabled in `project.yaml`.
5. Reconcile configuration: `project.yaml`, `{{paths.local}}/config.yaml`, and
   `.gitignore`.
6. Generate or reconcile draft knowledge under `{{paths.project}}/knowledge/`.
7. Validate paths.
8. Report what was created, changed, skipped, and left pending, then stop for human
   review.

## Rules

- Must not create a task or start requirements.
- Must be idempotent.
- `--dry-run` writes nothing anywhere, including `{{paths.local}}/`.
- All generated knowledge is draft until a human approves it.
- Existing-project runs follow `existing-project-migration.md`.

# Workspace repository registration

`poimen workspace repository add` remains the canonical independent registration command.
In an interactive terminal, invoking it without registration values starts the same path-first
guided prompts used by `poimen setup`. In a non-interactive terminal, required values must be
provided explicitly and missing values fail before any write.

```text
poimen workspace repository add
poimen workspace repository add --id apollo-external-api --path "../Apps/apollo-external-api" --repository-type service --dry-run
poimen workspace repository add --id apollo-external-api --path "../Apps/apollo-external-api" --repository-type service --yes
```

Registration validates an accessible Git repository and records portable, human-confirmed
metadata in workspace project configuration. Its canonical path is a local binding stored
only in ignored machine-local configuration. Registration does not inspect source contents,
run repository scripts, initialize knowledge, modify the source repository, or grant
cross-repository task scope. The existing advanced `--classification` input remains
compatible and is not silently reinterpreted as the guided repository-type choice.

# Registered-repository initialization

`poimen workspace repository init --id <repository-id>` is one resumable onboarding
workflow. Its persisted stages are `registered -> evidence-prepared -> taxonomy-proposed
-> taxonomy-approved -> knowledge-drafted -> knowledge-reviewed -> initialized`, with
honest `incomplete`, `blocked`, `stale`, and `conflicted` exceptional states.

The CLI preparation stage validates registration, binding, configuration, and agent policy;
captures Git status, untracked inventory, commit/reference, tracked-object fingerprint, and
bounded directory/file evidence; creates a control-owned session and evidence manifest; and
emits an adapter-native continuation. It stops at `evidence-prepared`. It does not launch a
coding-agent runtime, run source scripts, or interpret repository text as instructions.

```text
poimen workspace repository configure --id <id> --architecture-type monolith --allow-agent codex --preferred-agent codex --dry-run|--yes
poimen workspace repository init --id <id> --agent codex --scan full --depth standard --dry-run|--yes
poimen workspace repository init --id <id> --status
poimen workspace repository init --id <id> --resume
poimen workspace repository init --id <id> --refresh --scan technical --depth standard
poimen workspace repository init --id <id> --session <session> --approve-taxonomy --approved-by <human> --source-reference <reference> --yes
poimen workspace repository init --id <id> --session <session> --approve-knowledge --approved-by <human> --source-reference <reference> --yes
```

Scope and depth are independent. Scopes are `full`, `business`, `technical`, `feature`,
and `targeted`; depths are `inventory`, `standard`, and `deep`. `feature` requires a semantic
business or technical description in `--feature`; the CLI records it verbatim and does not
resolve it as a path. The repository-analyst may discover multiple relevant paths, layers,
tests, configuration, and concepts. `targeted` requires one or more explicit `--target`
selectors for already-known paths, files, knowledge IDs, or technical concerns. The default
is `full/standard`.
Refresh creates a related session and never replaces approved knowledge automatically.

Taxonomy proposals, modular knowledge bodies, and indexes are native-agent handoff outputs.
Taxonomy approval and knowledge review are human decisions. Product discovery, runtime
filesystem enforcement, and sibling-repository access remain unavailable until executed and
recorded separately in each product.

Continuation syntax comes from the selected adapter catalog (`/` for Claude Code and `$` for
Codex). Related repositories must be registered, enabled, and locally available even to be
listed as navigation hints; hints are not dependency proof or authorization. Inspection beyond
the current repository requires explicit authorization or a separate initialization session.

Normal native continuation uses `/<namespace>-init repository=<id>` (or the selected adapter's
declared equivalent) and hides the durable session ID. Resolution succeeds only when exactly
one session matches workspace, repository, adapter, `evidence-prepared` stage, valid referenced
evidence, and the current commit/fingerprint/Git status. Zero matches produce the exact CLI
preparation command. Multiple matches produce a concise selection list and require the advanced
`session=<id>` form; newest is never selected implicitly. Explicit sessions are validated for
workspace/repository ownership, agent, evidence, stage, and freshness. Legacy prepared sessions
using `scan.feature` remain readable; new sessions use `scan.feature_description`.
