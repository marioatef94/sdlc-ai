# Poimen advanced topics

Details moved out of the [README](../README.md) so the README can stay a short getting-started
guide. The full documentation site will replace this page once it is published.

## Setup details

### Integrations and browser testing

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

### Status and validation

`poimen status` is read-only. A successfully rendered result exits 0 even when it reports
setup work or a blocker; use `poimen config validate` for deterministic persisted-
configuration validation.

### Choosing phases for a task

Add `--phase custom` to either Requirements invocation to choose phases interactively;
omitting it uses the full lifecycle. Claude Code and Gemini CLI use
`/poimen-requirements --mode manual --phase custom "ZOE-123"`; Codex uses
`$poimen-requirements --mode auto --phase custom "ZOE-123"`. The ordered selection is
previewed for confirmation, editing, or cancellation before the task starts. No
`--phases` list is accepted. Custom selection requires an interactive session.

### Agent support levels

All three are **beta**: adapter specifications are `draft` and native materialization is `partial`. Antigravity CLI and GitHub Copilot are catalogued but deferred.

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

Poimen separates governed lifecycle commands from standalone skills. `/workspace-lifecycle <command>` (Codex `$workspace-lifecycle`) selects one governed command. The existing lifecycle Testing command (`/poimen-test` for Claude Code and Gemini CLI; `$poimen-test` for Codex) remains available and validates the current task. The standalone `/test <smoke|sanity|regression|feature|full|custom>` capability tests a selected application or scope without advancing lifecycle state. Codex uses `$test`; Claude Code and Gemini CLI use `/test` when the generated command is active. See [the lifecycle router](../framework/workflows/workspace-lifecycle.md) and [standalone testing contract](../framework/workflows/standalone-test.md).

### Task branches and uncommitted changes

Requirements creates a local task branch with `poimen task branch`. If a repository has uncommitted changes it stops with `WAITING_FOR_HUMAN` (exit 2) and lists the choices — none is preselected: carry changes, stage everything and move, discard tracked changes and switch (destructive; needs `--confirm-discard <repo-id>`, and the discarded changes are first saved as a patch under `.poimen-local/discarded/`), or clean manually. Poimen never commits, stashes, pushes or deletes untracked files.

## Knowledge for external tools: task-less resolve, section reads and MCP

Three read-only commands let a tool that is not a Poimen task (for example a code-review app) use the knowledge index
with a "push the must-know, pull the rest" model. None of them writes, runs a model, or approves anything.

- `poimen context resolve --paths <file> [--paths <file>...] [--topics <t>...] [--with-sections] [--repo <id>] --json`
  matches changed paths against each document's `path_triggers` and topics against `topic_triggers`/`context_triggers`,
  using the same ranking and approval-drift rules as the task-based resolve. Without `--task` nothing is persisted. Per
  document it returns `id`, `path` (relative to the knowledge root), `status`, `trust`, `classification`,
  `last_validated_commit`, `reasons` and `sections` (matching section ids). A section matches when its heading mentions a
  topic (the query's or a matched trigger) or its own text names a changed path. When no section matches, `outline` lists
  every section id so one can be pulled. Section text is returned only with `--with-sections`. Repeat `--paths` and
  `--topics` for several values. Every result carries an `approval` report (`state` plus a one-line `hint`: why approved
  labels were or were not trusted) and each document an `approval` of `verified`, `demoted` or `none`. `--min-trust approved`
  returns only human-approved knowledge (`draft` also keeps drafts; default `any`), and `excluded_by_min_trust` counts what
  was left out; pull those on demand with `knowledge read`. `min_trust` is the same switch in the MCP tool. Task-based use (`--task ...`) is unchanged.
- `poimen knowledge read <doc-id-or-path> [--section <heading-id>] [--json]` returns the frontmatter and either the whole
  body or one section.
- `poimen mcp` serves `knowledge_index` (frontmatter-derived summary), `knowledge_resolve` (arguments `paths`, `topics`,
  `with_sections`) and `knowledge_read` (arguments `doc`, `section`) over stdio. Run it from the repository, or the workspace
  control repository (with `--repo <id>`), whose knowledge should be served.

**Section ids.** The slug of the heading text: inline links keep their text, backticks are dropped, the text is lower-cased,
every character that is not a letter, digit, space or hyphen is removed, runs of spaces/hyphens become one `-`, and an
empty result is `section`. Repeated slugs in one document get `-2`, `-3`, ... in document order. A section is its heading
plus everything up to the next heading of the same or a higher level (sub-sections included); headings inside code fences
are ignored.

**Security and limits.** Every read is jailed to the resolved knowledge root: absolute paths, `..`, symlinked files or
directories that leave the root, non-regular files and non-Markdown files are refused, and only documents listed in
`index.md` can be read. The MCP server has no write tools, no shell and no network code. Limits: 500 paths, 100 topics,
1,024 characters per argument, 50 documents and 96 KiB of section text per resolve, 64 KiB per read (truncated with
`truncated: true` and the outline), 1,000 index entries, 256 KiB per MCP request line and 512 KiB per MCP response.

## Model routing

`poimen model set` configures existing machine-local per-agent capability mappings. `poimen model resolve --task <id> --agent <active-agent> --phase <phase> --json` prepares native intent; `context resolve --active-agent <id>` integrates it with bounded local worker envelopes. Zero mappings retain native inheritance with a warning; partial or unverified mappings block required work. Parents dispatch configured work through native Claude Agent or Codex spawn_agent, await artifacts, and record trustworthy observed metadata using `poimen model record`. Unknown or substituted models preserve work and pause before PASS. Attestation, rendering and tests never prove a live model ran. V1 stays inside the active adapter; core manifests remain capability-neutral. See [`framework/governance/model-routing.md`](../framework/governance/model-routing.md).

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

`poimen model set` offers Claude Code's documented model aliases (`sonnet`, `opus`, `haiku`, `fable`). **These are suggestions, not account-discovered models**: Claude Code does not publish an equivalent supported account-aware catalog interface. Check `/model` in Claude Code to see the choices actually available to your account and organization. Mapping a model does not verify execution.

For Claude Code, native dispatch accepts only those four values, exactly as written. Other values (a full model ID, `inherit`, `default`, `opus[1m]`) can still be saved, but `model set` and `model list` warn, and routed phases that use them are blocked. Dispatch is also blocked while `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` is on, with or without `CLAUDE_CODE_SUBAGENT_MODEL`, because no per-invocation model can then be passed.
