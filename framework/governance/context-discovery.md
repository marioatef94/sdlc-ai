---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# {{namespace.display_name}} Context Discovery

Context discovery is **hybrid**: a small mandatory set is always loaded, and everything
else is discovered dynamically as candidates first, loaded only after selection.
Discovery identifies candidate sources; it never loads full documents.

## Mandatory Discovery (always loaded, every mode)

The mandatory set is identical in every context mode — cost-optimized never reduces it:

1. The agent entry files (`AGENTS.md`, adapter root file) — always-loaded category.
2. The **Root Knowledge Index** (`{{paths.project}}/knowledge/index.md`).
3. The current task manifest (`{{paths.project}}/tasks/<id>/manifest.yaml`), when a
   task is active.
4. The invoked phase's workflow contract (via the phase skill).
5. The Core Guardrail Kernel — via the Effective Guardrail Set
   (`{{paths.runtime}}/guardrails/selection.md`).

## Dynamic Discovery (candidates, not content)

Dynamic discovery inspects **lightweight sources only** to build a candidate list:

- indexes (root knowledge index, service indexes)
- manifests (task manifest, project configuration)
- metadata (feature-document frontmatter: status, trust, triggers, owner, freshness)
- headings (document section structure, when a candidate needs disambiguation)
- changed paths (files the task touches, mapped against path triggers)
- lightweight repository information (directory names, config file names — never bulk
  file contents)

Heavy loading happens later, only for selected candidates. Discovery itself must never
read full knowledge bodies, bulk-load `knowledge/**`, or fetch external content
(external content is fetched once by an integration worker and distilled — see
context-policy.md loading categories).

## Hierarchical knowledge discovery

For a repository-scoped workspace task, resolve `repositories.primary` and explicit
`repositories.supporting` first. Read only that repository's YAML index under
`{{paths.project}}/knowledge/repositories/<id>/index.yaml`; match stable IDs, summaries,
triggers, relationships, and changed paths, then load selected bodies. A registered
relationship is not task scope. Another repository may be proposed through a scope-expansion
record, but is not loaded until a human approves it. This repository-index route coexists
with the standalone service-index route below.

Knowledge candidates are discovered through the hierarchy — never by scanning the
knowledge directory:

```text
Root Knowledge Index          knowledge/index.md — system docs + one entry per service
        ↓
Service Index                 knowledge/services/<service>/index.md — that service's
        ↓                     features and knowledge categories
Feature Metadata              frontmatter of each feature document (status, trust,
        ↓                     category, topic/path triggers, freshness, evidence)
Candidate List                candidates whose triggers match the current topic or
        ↓                     touched paths, each carried WITH its metadata
Selection                     mode- and priority-driven choice of what actually loads
```

Rules:

- Each hop reads only the index/metadata layer it needs; a service whose index entry
  matches no topic or path trigger is never descended into.
- The root index stays small (always-loaded budget: ≤ ~150 lines — see
  context-policy.md); breadth lives in service indexes, depth in feature metadata.
- The flat legacy knowledge layout (a repository initialized before feature-oriented
  knowledge) discovers identically, with the root index serving directly as the
  candidate index and no service hop.

## Selection

Selection turns the candidate list into loaded context, governed by the active context
mode (context-policy.md "Context modes"):

- **knowledge-aware** — order candidates by completeness, relevance, trustworthiness,
  freshness, then context cost; load what the phase needs to be complete and correct.
- **cost-optimized** — prefer distillation and metadata over full bodies; skip
  lower-trust candidates when higher-trust coverage exists; never skip the mandatory
  set, kernel guardrails, or evidence the phase requires.

Every selected candidate is recorded (task manifest `context.loaded_documents`) with
enough identity to re-load it in a fresh session. Trust travels with the selection
(context-policy.md "Trust").

## Workers

Workers never perform their own discovery over the framework or the knowledge tree.
The invoking phase selects and places knowledge references into the worker's context
envelope (`{{paths.runtime}}/governance/worker-envelope.md`); a worker needing more
context requests it through the escalation protocol — it never self-serves.
