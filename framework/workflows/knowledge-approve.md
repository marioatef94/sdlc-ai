---
scope: framework
workflow: knowledge-approve
kind: adoption
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: skill
---

# Workflow contract: knowledge-approve

Neutral source contract for later human review and approval of repository knowledge. This
workflow operates on the current knowledge model; it does not implement the future Raw
Evidence -> Candidate -> Approved Knowledge Engine.

## Purpose

Review and, only with explicit human approval, approve the exact validated knowledge
revision for exactly one configured repository, then stop.

## Invocation ownership

Human-invoked only, using one adapter-native form:

```text
<native-knowledge-approve> [repo --id <registered-repo-id> | --here]
```

## Inputs

Exactly one target form is required: `repo --id <registered-repo-id>` or `--here`.
`repo --id` uses the control-workspace registration and machine-local binding. `--here`
uses the same safe current-repository resolution and boundary checks as init. Resolve
exactly one repository; ambiguity, an inaccessible binding, or a boundary mismatch blocks.

## Usage

```text
<native-knowledge-approve> repo --id <repo-id>
<native-knowledge-approve> --here
<native-knowledge-approve> --help
```

## Preconditions

Poimen setup is complete; the current agent is enabled; exactly one target repository is
resolved; its expected knowledge directory and required index/artifacts exist and are
accessible; and no other workflow is running. Missing knowledge is BLOCKED. Permission or
accessibility errors are failures, never treated as absence.

## Required context

Load only the selected repository registration and binding, placement policy, onboarding
state, root knowledge index, referenced knowledge metadata, validation contracts, current
content revision/hashes, source commit when available, and this workflow. Do not bulk-load
knowledge or source content unless a validation failure requires a narrowly confirmed read.
For a workspace member, run
`poimen knowledge validate --repository-id <target-repository-id> --approval-ready --json`
from the configured control repository before displaying an approval summary. For the
current standalone or control repository, use
`poimen knowledge validate --approval-ready --json`. The command is read-only and must not
be replaced by agent-authored analysis or member-directory inference.

## Guardrail selection

No task guardrail selection is produced. The Core Guardrail Kernel remains binding.

## Allowed reads

Read the smallest approval-relevant context for the selected repository. Validate required
artifacts, schemas, references, statuses, coverage, conflicts, and deterministic content
revision. Do not read sibling repository knowledge except the minimum aggregate status
needed to reconcile workspace onboarding without changing sibling state.

## Allowed writes

After explicit human approval of the displayed exact revision, transition only reviewed
`draft` items to `approved`; update only the selected repository initialization status;
record non-secret approval metadata (`repo_id`, ISO-8601 `approved_at`, `actor_type:
human`, deterministic `content_revision` and artifact hashes, approved coverage, and
source commit when available); and reconcile aggregate workspace onboarding without
marking siblings approved. Record it in `project.yaml -> onboarding.knowledge_approval` for a standalone repository,
or, for a workspace member, in the control repository's `project.yaml ->
workspace.repos[<repo-id>].knowledge.approval`; context resolution trusts approved labels
only when this record's `content_revision` matches the current knowledge.

## Prohibited actions

Approve without explicit human confirmation; approve a revision different from the one
summarized; approve missing, invalid, stale, conflicted, changed, or broken-reference
knowledge; modify sibling repository approval state; store credentials; analyze source
semantics; create a task; or invoke init, requirements, or any other workflow.

## Review summary

Show real available data only: target repo ID; scan mode; coverage; created or updated
knowledge artifacts; classifications/counts when available; validation result; unresolved
conflicts or unknowns; resulting status; deterministic content revision/hashes; and source
commit when available.

If all selected knowledge is already approved and its persisted revision is unchanged,
report the idempotent no-op and stop. If knowledge is draft, show the summary and ask for
explicit human approval. If it is stale, conflicted, changed after summary, invalid, or
missing required artifacts, block approval and report the exact condition.

## Approval gate

Approval is human-only and defaults to Yes. Present `Yes` first (recommended and selected
by default) and `No` second through the active agent's native structured choice UI; never
require a free-text yes/no response. If no structured choice UI exists, show a numbered
two-option menu and treat an empty response as Yes. Immediately before mutation, recompute
the deterministic revision and confirm it exactly matches the validated revision shown in
the review summary. Any change, validation failure, missing artifact, broken reference, or
unresolved conflict invalidates the approval request.

After persistence, run the same target-specific approval-ready command again. The semantic
content revision must equal the reviewed draft revision; a status-only promotion must not
change it. A nonzero result means approval persistence is not validated and must be
reported as failed.

If automated validation cannot execute because of an environmental or tooling failure,
report `Automated validation: not run`, the exact reason, and an overall `degraded` state.
Manual structural verification is separate and is never equivalent to, or recorded as, an
automated pass. Do not add a validation-gap decision menu; retain the standard Approve,
Review later, and Request revisions choices. Human content approval never changes the automated validation result
from `not run` to `passed`.

## Adopted documents

Documentation indexed in place by `poimen knowledge adopt` is approved per document, never
through `onboarding.knowledge_approval`. Run
`poimen knowledge approve-adopted [--repo <repo-id>] (--path <path>... | --all) --dry-run --json`,
show the listed documents, content hashes and revision, and ask for explicit human approval
with the same Yes/No gate as above. Only after the human chooses Yes, record it with
`--agent-session --revision <revision> --decided-by <human> --source-reference <ref>`. Each
approval covers one document's exact content; a changed, moved or deleted document is an
unverified draft again. Never record an approval the human did not choose in this session.

## Artifact ownership

The selected repository owns its detailed knowledge where placement permits. The control
repository owns only its catalog, relationship, routing, aggregate status, and
authoritative-reference records. Approval metadata is tracked policy, contains no secrets,
and is scoped to the selected repository.

## Exit criteria

Exactly one repository was resolved; absent or inaccessible knowledge was rejected;
already-approved unchanged knowledge was handled idempotently; the exact reviewed revision
was approved only by a human; selected-repository and aggregate state were reconciled
without changing sibling approval; persisted schemas, references, statuses, hashes, and
postconditions were revalidated; and no other workflow started.

## Stop condition

Stop after the no-op report, a blocked report, a human decline, or successful persisted
approval validation. Do not begin requirements or any other workflow.

## Failure behavior

Report BLOCKED with the exact failed precondition or validation check. Preserve the prior
valid state if mutation or persisted validation fails; never claim approval that was not
persisted and validated.
