# Decision Log

Use this file as the canonical cross-conversation decision ledger.

## Accepted decisions

### D-001 — Framework goal

**Status:** Accepted

Build an open-source, reusable AI-assisted engineering delivery framework that is
AI-coding-agent, model, provider, project, and technology agnostic at its core.

### D-002 — Current name

**Status:** Temporary

`Konovo` is an internal codename and will not automatically become the public name.

### D-003 — Lifecycle

**Status:** Accepted

```text
config → init → requirements → analysis → clarification → plan → implementation →
testing → independent AI review → human review
```

Each phase is invoked explicitly and cannot start the next phase automatically.

### D-004 — Initial coding-agent adapters

**Status:** Accepted

Initial scope:

- Claude Code
- OpenAI Codex

Other coding agents are future work.

### D-005 — Directory tiers

**Status:** Accepted, pending implementation validation

- `.konovo/`: reusable project-independent framework and adapters
- `.konovo-project/`: committed repo-specific configuration, knowledge, and tasks
- `.konovo-local/`: gitignored runtime configuration and raw evidence

### D-006 — Human authority

**Status:** Accepted

Independent AI review is required before final human review. Human review remains the
final authority.

### D-007 — Public positioning

**Status:** Proposed for confirmation

Position the project as an AI-assisted engineering delivery governance framework, not as
another specification-only toolkit.

### D-008 — Repo terminology only

**Date:** 2026-07-24  
**Status:** Accepted

Use `repo` everywhere in the public product and source. Remove the former long-form
term from commands, help, prompts, output, schemas, identifiers, role names, filenames,
docs, tests, fixtures, and examples. Do not retain compatibility aliases using the
removed term.

### D-009 — Minimal CLI boundary and agent-native repo knowledge

**Date:** 2026-07-24  
**Status:** Accepted

The end-user CLI surface is limited to:

```text
poimen setup
poimen config
```

`poimen setup` performs first-time framework, workspace, enabled-agent, and repo
registration/configuration. `poimen config` inspects or changes that configuration.
Neither command scans source code or generates semantic repo knowledge.

Repo knowledge is initialized or refreshed from inside an enabled AI coding agent using
the Poimen init skill. The supported target forms are:

```text
<poimen-init-skill> repo --id <repo-id>
<poimen-init-skill> --here
```

The adapter renders the native invocation syntax for each supported agent. No other
repo-initialization route is part of the CLI; repo registration remains available through
`poimen setup` and `poimen config`.

### D-010 — No selection precedence

**Date:** 2026-07-24  
**Status:** Accepted

Remove the selection-precedence concept completely. Configuration may record multiple
enabled agents and their verification state, but must not store, prompt for, infer, or
display agent-selection precedence. The agent used for semantic work is the native agent
session in which the user invokes the skill.

### D-011 — GitHub Spec Kit as product reference baseline

**Date:** 2026-07-24  
**Status:** Accepted

Use the current official GitHub Spec Kit as Poimen's primary reference for public docs,
getting-started flow, CLI onboarding UI/UX, terminal presentation, and the transition
from CLI initialization/configuration to agent-native commands or skills.

Poimen adopts the interaction principles, not Spec Kit's product semantics or code
verbatim. Approved Poimen design documents must provide sufficient implementation
detail so downstream agents do not repeat this research.

## New decision template

### D-XXX — <title>

**Date:** YYYY-MM-DD  
**Status:** Proposed | Accepted | Rejected | Superseded  
**Conversation:** <chat name or link>

**Context**

<Why this decision was needed.>

**Options**

1. ...
2. ...

**Decision**

<The selected direction.>

**Reasoning**

<Why it was selected.>

**Consequences**

- Positive:
- Negative:
- Follow-up:

**Affected sources**

- ...
