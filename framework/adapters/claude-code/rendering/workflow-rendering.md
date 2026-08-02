---
scope: framework
adapter: claude-code
renders: workflow
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Rendering contract: neutral workflow → Claude Code skill

Materialize each neutral workflow contract as a thin Claude-native launcher:

```text
.claude/skills/<skill-name>/SKILL.md
```

The workflow at `.poimen/workflows/<workflow>.md` is the sole behavior authority.
The launcher must load it at startup; it must not copy the complete contract.

## Required frontmatter

```yaml
name: "<skill-name>"
description: ""
disable-model-invocation: true

This explicit-entry control remains enabled in both lifecycle execution modes. An auto
task continues through provider-neutral orchestration and never by model invocation of
another Claude skill.
```

`<skill-name>` comes from `.poimen/workflows/catalog.yaml`. The description is the
first Purpose sentence prefixed by the neutral workflow label. No `allowed-tools`
grant is emitted by default.

## Thin body

The body contains only:

1. Identity, short Purpose, Invocation ownership, and Usage.
2. The exact authoritative workflow path and an instruction to load it at startup.
3. Point-of-action reminders to confirm human invocation, resolve required context
   and the Effective Guardrail Set from the loaded contract, run its mandatory check
   blocks, verify preconditions, produce its artifact, and stop/recommend rather than
   start another workflow.
4. The workflow's concise Preconditions, Artifact ownership, Stop condition, and
   Failure behavior.

Do not inline Allowed reads/writes, Prohibited actions, Required context, Guardrail
selection, approval bodies, exit criteria, lifecycle transition schemas, integration
readiness, or conditional visual-documentation bodies. Those remain in the workflow
and governance contracts they reference.

Claude-only syntax is limited to the native frontmatter and `/<skill-name>` usage.
Codex invocation/policy syntax never appears.

## Managed content

The entire skill is generated and begins after frontmatter with:

```markdown
<!-- poimen:generated source=.poimen/workflows/<workflow>.md renderer=claude-code/workflow-rendering -->
```

Reconciliation compares against a fresh render and reports drift according to the
adapter descriptor.
