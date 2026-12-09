# Changelog

All notable changes to Poimen are documented here. The project follows
[Semantic Versioning](https://semver.org/); pre-1.0 beta releases may change
behavior between minor versions. Releases are published to npm under the `beta`
dist-tag until 1.0.

## Unreleased — release candidate for 0.1.0-beta.1

### Removed

- Removed the "isolated Git worktree" choice from `poimen task branch` and the Requirements workflow. A dirty
  repository now offers carry, stage and carry, discard with backup, or clean manually. Tasks that already use a
  worktree keep working.

### Added

- Read-only knowledge access for external tools: `poimen context resolve --paths/--topics` (no task needed; returns
  matching documents and section ids, section text only with `--with-sections`), `poimen knowledge read
  <doc-id-or-path> [--section <heading-id>]`, and `poimen mcp`, a read-only stdio MCP server with `knowledge_index`,
  `knowledge_resolve` and `knowledge_read`. Reads are jailed to the knowledge root and size-limited. The MCP server is a
  minimal built-in JSON-RPC implementation, so there is no new runtime dependency. Task-based `context resolve` is
  unchanged. See `docs/advanced.md`.
  Results report an `approval` state with a hint, and `--min-trust approved|draft|any` lets a caller push only
  human-approved knowledge. Approval itself stays human-only.
- `status`, `agent list`, `repo list` and `model list` accept `--json` for scripts. The commands stay read-only,
  keep their exit codes, and redact credential-like values.
- `knowledge approve-adopted` records a human approval of documents indexed by `knowledge adopt`, and
  `knowledge revoke-adopted` withdraws it. Approval uses the same human-only gate as `poimen approve` (an interactive
  terminal outside a coding-agent session, or `--agent-session` with the `--revision` of the dry run the human
  reviewed), refuses AI identities, and covers each document's exact content hash. A changed, moved or deleted document
  is an unverified draft again; re-running `knowledge adopt` drops the stale approval. `poimen status`,
  `knowledge status`, `knowledge validate` and context resolution report approved and unverified documents.

### Changed (behavior you may notice)

- Claude Code native dispatch accepts only `sonnet`, `opus`, `haiku` and `fable` for the Agent tool's `model`
  parameter. Mappings to a full model ID, `inherit`, `default` or any other value are now blocked with a recovery
  message; `model set` and `model list` warn about them, and the model picker no longer offers `default`.
- Review verdicts fail closed. `poimen approve` and the phase summary block approval when `review.md` is ambiguous:
  an unclosed or stray code fence or HTML comment, a newest verdict round without a one-word `STATUS:` line, or no
  verdict at all. A `STATUS: BLOCKED`/`UNAVAILABLE` (or a bare BLOCKED/UNAVAILABLE line) at or after the newest verdict
  heading blocks even inside a fence or comment, with text after it, or when it quotes an earlier round. A later round must be marked `## Verdict (round N)` (or `(rerun)`), so quoted or extra verdict headings never hide a newer blocking verdict. This also
  applies to manifests without a lifecycle selection. The message names the problem and what to tidy. The shipped
  template filled in with PASS or WARN, including closed code snippets in DETAILS, still approves.
- Claude Code dispatch is blocked whenever `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` is on, also without
  `CLAUDE_CODE_SUBAGENT_MODEL` (https://code.claude.com/docs/en/sub-agents, checked 2026-12-07).

### Fixed

- Repository path entry: only a mistyped path is asked again (other errors are shown), a path that contains a comma is
  kept whole inside a list, and relative paths are read against the control repository.
- Review verdicts: the newest verdict in `review.md` is now authoritative whatever its layout (`## Verdict` sections or
  `## STATUS` headings), so a later blocking round is no longer masked by an earlier pass. A newest round that cannot be
  read is treated as unresolved instead of falling back to an older round. Fenced and quoted text is ignored, and a
  blocking status written after the newest verdict section counts. Reruns append `## Verdict (round N)`. `poimen approve` and task closure agree.
- `task branch` rollback removes the task branch it created also when the starting branch has diverged from base
  (previously it was kept and reported as "branch cleanup failed"). The branch is deleted only while it still points
  at the commit it was created at; if it gained commits it is kept and the message says so. A failed carry that cannot
  put back the staging state now names the repository and where the saved index is.
- The summary hook's wait for a paused writer is measured in elapsed time, so it gives up after 60 seconds without
  input instead of about 75.
- `task branch` rollback also restores a split index whose shared index file Git deleted during the attempt (for
  example with `splitIndex.sharedIndexExpire=now`); the saved copy and the recovery message cover both files. If another
  Git command changes a repository's staging while later repositories are provisioned, rollback no longer overwrites
  it: that repository is left on the task branch with its staging intact, and the message says how to switch back and
  where the original staging state is saved.
- `task branch` with several repositories: when a later repository fails, rollback now restores the first repository's
  original state instead of leaving everything staged after "stage and carry". The index file is saved before the
  switch and put back, so this also holds from a branch ahead of base and for intent-to-add entries.
- The Claude Code summary hook reads at most 1 MiB from stdin and drops oversized, unreadable or malformed input
  without output. A writer that pauses is now waited for (up to 60 seconds between parts) instead of being dropped
  silently after about 5 seconds.
- README and CONTRIBUTING state the exact supported Node.js range, `^22.13.0 || >=23.5.0` (22.13 or newer on 22.x, or
  23.5 and newer), instead of "22.13 or newer".
- `poimen uninstall`: choosing project data in the interactive menu no longer shows the menu a second time (where
  "Framework only" still deleted the data); the combined plan is confirmed once. Data kept by an earlier framework-only
  uninstall can now be removed afterwards with `--include-data`. Poimen's own hook is removed from
  `.claude/settings.json` (your other settings stay), the machine-local ignore rules stay while local files remain, and
  a workspace member's knowledge is found in `knowledge/`.
- `knowledge adopt`: Poimen's own member knowledge and earlier migrated copies are no longer treated as user
  documentation, so repeated `--mode migrate` runs are idempotent. The `--mode` value is validated first, and the help
  example works without a terminal. Documents that share a title are a warning instead of a conflict, and short names
  such as "API" are selectable. `poimen status`, `knowledge status` and `knowledge validate` report adopted documents,
  which stay unverified drafts until a human approves them (see Added). The unimplemented `enrich` mode is no longer
  offered and is refused with an explanation.
- `repo discover` and setup no longer hang or read unbounded data when a repository contains a FIFO, a symlink or a very
  large `package.json`. A mistyped path in the setup wizard is reported and asked again, `~` is expanded, and a typed
  path that contains a comma is kept whole.
- `knowledge status --repo <unknown>` exits 1 like `knowledge validate`. `knowledge refresh` gains `--dry-run`. On
  `task branch` and `context phase-start/phase-end` the path binding is now `--repo-path <repo-id=path>`; `--repo`
  keeps working as a deprecated alias. The root help points non-interactive configuration at `poimen config --agent <id>
  --yes`.
- At every stop the agent pastes the full phase summary, even with the Claude Code hook on; the
  short form is used only between automatic phases. Workflow instructions say the same.
- The review verdict comes from the latest round and tolerates Markdown emphasis, so an old
  BLOCKED result no longer blocks approval. Review severities are labelled as counted from
  `review.md`.
- `poimen approve` refuses when `review.md` says BLOCKED or UNAVAILABLE, or cannot be read,
  even if the manifest says the AI review passed. A lowercase `blocked` finding also blocks.
- `context resolve` without a topic still records agent-reported context and resolver status.
- In Claude Code with the summary hook on, the agent no longer pastes the summary a second time.
- The summary hook skips loading the full CLI unless a phase may have ended (about 0.09 s per
  Bash call instead of 0.15 s).
- Review warnings name the review file and the open findings' severities; a stale pending
  approval during Auto Mode is shown as a low note.
- Displayed task text drops terminal control characters.
- The AI review verdict is found in reports that follow the shipped review template, and an
  unreadable or oversized `review.md` is reported instead of read.
- Auto Mode accepts engineer names written in any script.
- `context resolve` keeps Windows line endings.
- The Claude Code summary hook can be switched off with `POIMEN_SUMMARY_HOOK=off`.
- The phase summary shows the AI review verdict and open findings instead of a clean result.
- A running Auto Mode phase is no longer headlined as waiting for approval.
- `poimen context resolve` without a topic or changed path keeps the task's recorded context
  selection, and it rewrites only the manifest blocks it changes.
- A completed auto run can record the AI review as `conditionally-passed`.
- The requirements template uses the `R-001` ID format that the tasks schema requires.
- Readiness describes uncommitted edits on the task branch during delivery as expected work.
- `poimen context resolve` prints the guardrail catalog version and hash.

### Changed

- Configuration files (`project.yaml`, `config.yaml`, manifests) must be regular files inside the repository. A symlinked
  file (for example `.poimen-local/config.yaml` linked into a dotfiles repository) is refused with a message that says to
  replace the link with a real file. This is intentional: Poimen rewrites these files, and following a link could read or
  overwrite content outside the repository.

- `poimen uninstall --include-data` now acts only on directories Poimen can prove are its own: a project
  configuration written by Poimen or its managed ignore section. A directory that merely looks like
  `.<name>-local` or `.<name>-project` is left alone, and a repository where Poimen was never installed is reported as
  "not installed". In a workspace member, `--include-data knowledge` removes only migrated copies and documents with
  Poimen's structured knowledge frontmatter; your own files in `knowledge/` are kept and listed with the reason.
- Final approval is decided from the phase results Poimen's workflows actually record (`phases.*`). The advisory
  `workflow_selection.status` values no longer block approval when stale (`pending`, `in-progress`); only `blocked` or
  `skipped` on a selected phase, a mode mismatch or a forbidden selection do.
- On hosts whose spawn tool has no `agent_type` parameter (the Codex default), the dispatch notes and the prepared
  message now say plainly that the worker contract is not applied by the host and tell the child to read the generated
  worker definition. This relies on the child complying and is not enforcement. The definition's model and effort pins
  are no longer checked in that case because the definition is not selected.
- `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` without `CLAUDE_CODE_SUBAGENT_MODEL` no longer blocks dispatch.

### Security

- Managed writes now check every existing path component, from the repository root
  down, for symlinks that resolve outside the repository. Previously a symlinked
  ancestor above a not-yet-created directory was not checked.
- `poimen skill remove` validates the skill id as a single path segment before any
  filesystem access and refuses to delete a store entry that is a symlink or whose
  stored id does not match.
- Knowledge refresh validates the repository and workspace ids read from the runtime
  manifest before using them in file paths.
- Task closure, skill-routing evidence and discard backups now use the same
  containment checks as other managed writes.
- Phase change review marks a rename as unexpected unless both its source and its
  destination are authorized.

### Changed (behavior you may notice)

- Poimen no longer manages a file that is itself a symbolic link (for example `CLAUDE.md`
  linked to `AGENTS.md`). Setup, config and upgrade stop before writing anything and ask you
  to replace the link with a regular file. Poimen never writes inside `.git/`, even through a
  linked folder.
- Knowledge documents must be regular `.md` files whose on-disk name matches the index
  exactly; symlinked knowledge documents are not used as context, and knowledge that fails
  validation is never treated as approved.
- Discard backups are never overwritten: a repeated discard in the same task saves
  `<repo-id>-2.patch` (and matching staged/unstaged patches).
- `poimen config --agent … --yes` is the documented non-interactive setup for scripts and CI.
- `poimen knowledge status` reports approved knowledge that changed since human approval
  (including workspace members, using the control repository's approval record).

### Fixed

- Discarding a dirty worktree now saves staged and unstaged patches separately.
  A staged change whose working copy had been reverted was previously not backed up.
- Upgrade Smart Merge bulk approval only includes merges whose result passes a real
  parser; apply aborts with no writes if a reviewed file changed after preview.
- New files under `src/knowledge/`, `tests/knowledge/` and
  `framework/templates/knowledge/` were silently ignored by Git.

### Packaging

- The release workflow is split into a read-only `verify` job (no `id-token`) that
  tests, packs and smoke-tests one tarball, and a `publish` job behind the protected
  `npm-publish` environment, limited to `master` or tags, that publishes only that
  verified tarball with `--ignore-scripts` and never checks out repository code. `RELEASING.md` documents the environment and trusted-publisher binding.
- `engines.node` is now `^22.13.0 || >=23.5.0` (was `>=22`), matching the minimum
  runtime of the locked `@inquirer/*` dependencies. README prerequisites say
  Node.js 22.13 or newer, and CI also tests Node 22.13.0.
- The package is publishable (`private` removed); `npm publish` uses the `beta`
  dist-tag and npm provenance from a manual GitHub Actions workflow.
- Development records under `framework/architecture/` are no longer shipped.
- The package smoke test fails on forbidden files and machine-specific paths.
