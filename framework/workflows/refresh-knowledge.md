---
scope: framework
workflow: refresh-knowledge
kind: adoption
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: skill
---

# Workflow contract: refresh-knowledge

Neutral source contract for mechanically re-validating persisted repository knowledge
against its current on-disk state. This workflow operates on the current knowledge model
(`draft`/`approved`/`stale`/`conflicted` in the knowledge validator); it does not
implement the future Raw Evidence -> Candidate -> Approved Knowledge Engine.

## Purpose

Re-validate the persisted knowledge for one or more configured repositories, detect
whether their content has changed since the last refresh, demote any previously
`approved` item whose content changed back to `draft`, and report an honest per-repository
result — then stop. Refresh never approves knowledge; `knowledge-approve` remains the
separate, required, human-invoked step for any resulting draft.

## Invocation ownership

Human-invoked only, using one adapter-native form:

```text
<native-refresh-knowledge> [repo --id <repo-id> | --all]
```

## Inputs

Exactly one target form is required: `repo --id <registered-repo-id>` or `--all`.
`repo --id` uses the same control-workspace registration and machine-local binding as
`knowledge-approve` and `knowledge validate --repository-id`. `--all` enumerates every
`enabled` registered repository in workspace mode, or means the single configured
repository in standalone mode. Providing both forms is a usage error and blocks.

## Usage

```text
<native-refresh-knowledge> repo --id <repo-id>
<native-refresh-knowledge> --all
<native-refresh-knowledge> --help
```

## Preconditions

Poimen setup is complete; the current agent is enabled; the requested target(s) resolve
through the same routing `knowledge validate` uses; no other workflow is running. A
repository whose local binding cannot be reached is reported `unavailable` for that
repository only and never aborts the rest of an `--all` run. Permission or accessibility
errors are failures, never treated as absence.

## Required context

Load only the selected repository/repositories' registration and binding, root knowledge
index, referenced knowledge metadata, validation contracts, current content
revision/hashes, and this workflow. Do not bulk-load knowledge or source content. Run
`poimen knowledge refresh [--repo <repo-id> | --all] --json` from the configured control
repository (or the standalone repository) before displaying a refresh summary. The
command is deterministic and read-mostly (it reuses `validateKnowledgeRoot`'s existing
`content_revision` comparison — no new diff/hashing engine) and must not be replaced by
agent-authored analysis.

## Guardrail selection

No task guardrail selection is produced. The Core Guardrail Kernel remains binding.

## Allowed reads

Read the smallest refresh-relevant context for each selected repository: registration,
binding, root knowledge index, referenced knowledge metadata, and deterministic content
revision/hashes. Do not read sibling repository knowledge beyond the minimum needed to
enumerate `--all` targets.

## Allowed writes

For each resolved repository: persist the machine-local refresh baseline
(`content_revision` and per-file hashes) only in `.poimen-local/`; and, only when a file's
own content changed since the last recorded baseline while its persisted status was
`approved`, flip that file's `status`/`trust` frontmatter fields to `draft` in place,
preserving the file's substantive content unchanged. Never write when the computed
`content_revision` matches the persisted baseline exactly (idempotent no-op). Never modify
a repository that was not resolved as an explicit target. Never touch task-manifest,
lifecycle, or approval-metadata records — approval remains `knowledge-approve`'s exclusive
write.

## Prohibited actions

Approve or re-approve any knowledge item; overwrite a demoted item's substantive content;
scan or analyze source semantics; touch a disabled or unresolved repository; touch a
repository not explicitly targeted; start a lifecycle task or invoke requirements,
init, knowledge-approve, or any other workflow; store credentials; or report a repository
as refreshed when it was actually unavailable or failed.

## Review summary

Show real available data only, per targeted repository: repository ID; resolution status
(`refreshed` | `already-current` | `unavailable` | `failed`) with an honest reason for
`unavailable`/`failed`; content revision and, when changed, the previous baseline
revision; the exact list of any demoted items (file, `approved` -> `draft`) with a note
that `knowledge-approve` must be re-run for each; and an aggregate overall status across
all targeted repositories: `OK` (all refreshed or already current), `PARTIAL` (some
unavailable or failed, some succeeded), or `FAILED` (all failed). Every unavailable or
failed repository must be named individually with its reason — never silently dropped
from the report.

If a repository's knowledge is unchanged, report the idempotent no-op for that repository
and continue to the next targeted repository (for `--all`) or stop (for a single
`repo --id`). Never claim a refresh occurred when zero files were written.

## Artifact ownership

The selected repository owns its detailed knowledge where placement permits. Refresh
baseline bookkeeping is machine-local (`.poimen-local/`) and owned by the control
repository; it is never treated as approval evidence.

## Exit criteria

Every explicitly targeted repository was resolved or explicitly reported unavailable;
unchanged knowledge produced zero writes; changed knowledge produced only the demotions
required by the current validator's status/trust model, with original approved content
preserved; no repository outside the resolved target set was touched; and the aggregate
status honestly reflects every targeted repository's outcome.

## Stop condition

Stop after the full per-repository report (whether `OK`, `PARTIAL`, or `FAILED`). Do not
begin knowledge-approve, requirements, or any other workflow — a human must invoke
knowledge-approve separately for any resulting draft.

## Failure behavior

Report the exact failed precondition or per-repository condition (`unavailable`/`failed`)
with its reason. Preserve the prior valid state of any repository whose refresh fails
partway; never claim a refresh that was not actually persisted for that repository.
