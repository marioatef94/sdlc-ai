---
scope: framework
workflow: config
kind: adoption
status: draft
owner_role: engineering-governance-owner
version: 0.2.0
load: skill
---

# Workflow contract: config

Neutral source contract for the generated **guidance-only** configuration skill
(Claude Code `/{{commands.skill_prefix}}-config`, Codex `${{commands.skill_prefix}}-config`). The shell command
`poimen config --agent <agent-id> [--namespace <id>]` remains the sole authoritative,
deterministic bootstrap mechanism — this skill never materializes anything itself.
Detailed command semantics: `{{paths.runtime}}/onboarding/config-command.md`.

## Purpose

Explain configuration status to the human and the exact shell command required to
configure (or reconfigure) this repository. Read existing tracked/local/runtime state
honestly; never choose, infer, or change the project namespace or agent selection on the
human's behalf.

## Invocation ownership

Human-invoked only. Canonical shell command: `poimen config --agent <agent-id>
[--namespace <id>]`. This skill is never model-initiated, never invoked by another
workflow, never scheduled, and never runs the shell command on its own.

## Preconditions

None — this skill may run in any repository state, configured or not, and reports
honestly either way.

## Inputs

Existing `{{paths.project}}/project.yaml`, `{{paths.local}}/config.yaml`, and
`.<namespace>/manifest.yaml` when present. Nothing else — no flags, no human choices are
collected or acted upon by this skill.

## Required context

`{{paths.runtime}}/onboarding/config-command.md` · `{{paths.runtime}}/onboarding/verification.md` ·
existing `{{paths.project}}/project.yaml`, `{{paths.local}}/config.yaml`, and
`.<namespace>/manifest.yaml` when present.

## Guardrail selection

None — adoption workflows operate on no task, so no task guardrail selection is
produced. The Core Guardrail Kernel (`guardrails/core.yaml`) still binds every agent
action.

## Allowed reads

Only the required context above and existing generated Poimen files. **Never repository
source code.**

## Allowed writes (none — guidance only)

None. This skill never writes `{{paths.project}}/project.yaml`, `{{paths.local}}/config.yaml`,
the runtime manifest, native adapter files, `AGENTS.md`, or `.gitignore`. Every write
happens only via the human running the shell command directly.

## Prohibited actions

Choose or change the project namespace · perform initial or reconciliation
materialization of any kind · write project, local, or runtime-manifest configuration ·
select or enable an AI coding agent · inspect repository source code · create a task or
start any lifecycle phase · store credentials or any secret value · run
`poimen config` or `poimen init` on the human's behalf · deploy · merge.

## Required role

None — adoption workflows load no engineering role; this contract fully defines behavior.

## Required workers

None. No worker may widen this skill's read-only, guidance-only boundary.

## Required integrations

None.

## Artifact ownership

Owns nothing. Reports status only; the shell command owns all writes.

## Approval gate

Not applicable — this skill performs no writes, so no approval gate exists. Human
approval happens interactively when the human runs the shell command directly.

## Exit criteria

Reports current configuration status (not-configured / configured, namespace if locked,
selected agent(s), verification state) and states the exact shell command the human
should run next.

## Phase-transition output

Recommend the shell command for the human's next step (`poimen config --agent
<agent-id> [--namespace <id>]`, or `poimen init --here` once configured). Recommendation
only — never invoked by this skill.

## Stop condition

Stops immediately after reporting status and the recommended shell command. Never
continues into configuration, initialization, knowledge generation, or any lifecycle
phase.

## Failure behavior

Unreadable or invalid existing state → report honestly what could not be determined;
never guess. This skill cannot fail a write, since it performs none (PG-004).
