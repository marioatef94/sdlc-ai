---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 0.2.0
load: skill
---

# {{namespace.display_name}} Context Discovery

External context follows `capability-resolution.md`: discover relevant neutral capability
requests before resolving a logical connection. Never load an integration merely because
it is configured, and generally reuse normalized phase artifacts instead of refetching the
same source without a freshness, clarification, or missing-evidence reason.

Poimen resolves project knowledge through a deterministic runtime preflight before a
delivery phase performs semantic work:

```text
Task repository scope
â†’ workspace registry
â†’ machine-local repository binding
â†’ repository placement and relationship metadata
â†’ selected repository knowledge/index.md
â†’ referenced document frontmatter
â†’ deterministic trigger matching and ranking
â†’ selected document bodies
â†’ structured task-manifest context record
â†’ bounded worker envelope, when a worker is invoked
```

The preflight is `poimen context resolve --task <task-id> --phase <phase> --json`. Tools outside a Poimen task can use the same
index-first matching without a task through `poimen context resolve --paths <file> --json`, `poimen knowledge read` and `poimen mcp`
(read-only; see `docs/advanced.md`).
It resolves and persists context only; it never executes, advances, or chains a phase.

## Mandatory context

Lifecycle and safety context is independent from optional project knowledge and is never
reduced by context strategy: the current task manifest, invoked workflow, lifecycle
contract, Core Guardrail Kernel, and adapter/repository entry instructions remain
mandatory.

## Federated repository routing

- A standalone repo resolves its own `{{paths.project}}/knowledge/index.md`.
- A workspace control repo resolves only the task's explicit primary/supporting repo IDs.
- A managed member requires an explicit machine-local binding and owns its detailed
  `.<namespace>-project/knowledge/**` tree.
- A `reference-only` repo receives no permanent Poimen files. It may be inspected only
  when explicitly scoped, and task-scoped findings never become approved knowledge
  automatically.
- `control-repo-routing-only` is accepted only as a legacy input alias for
  `reference-only`; rewritten configuration uses the canonical value.
- Approved relationships are traversed one hop only to propose scope expansion. A
  relationship never authorizes loading or access.

Missing/invalid bindings, disabled/unregistered repos, missing managed indexes, traversal,
and out-of-root symlinks produce explicit blocked or unavailable diagnostics. The resolver
never scans sibling directories or recursively discovers repositories.

## Index-first candidate discovery

For each managed repo in scope, the runtime opens `knowledge/index.md`, extracts its
explicit references, and reads only each referenced document's YAML frontmatter. It does
not recursively enumerate `knowledge/**`. Candidate metadata includes stable knowledge
identity, category, status, trust, topic/path triggers, and freshness evidence. Full bodies
are read only after deterministic selection.

Topic triggers use normalized text matching. Path triggers use deterministic glob matching.
Ranking uses trigger specificity, status, trust, and stable repo/path/knowledge-ID
tie-breakers; it never uses opaque model ranking.

## Context strategy

Distinct from Workspace Knowledge's scan scope and the manual/auto execution mode (see
`context-policy.md` "Context strategy"):

- `knowledge-aware` selects every relevant non-conflicted candidate in deterministic
  order, retaining draft/stale labels for honest downstream treatment.
- `cost-optimized` limits optional knowledge to approved/verified, highest-ranked
  repository/category coverage. It never removes mandatory lifecycle, safety, scope,
  evidence, or guardrail context.

Conflicted candidates are rejected. Stale selections and all rejected, blocked,
unavailable, or proposed candidates retain explicit diagnostic reasons.

## Registered external sources

`project.yaml → external_sources[]` registers externally hosted sources of truth: the
canonical locator and provider-native ID, the logical connection and capability that
retrieve it, its role, its authority class, and the registered repository IDs it applies
to (`"*"` means every enabled registered repository). It is human-owned tracked policy,
validated by `poimen config validate`. It never holds source content.

`poimen context resolve` returns `external_sources` for the task's primary and supporting
repositories; `poimen knowledge sources [--repo <repo-id>]` shows the same selection
read-only. A source scoped to other repositories is never selected, so repository-specific
requirements never become another repository's requirements. A workspace-wide source uses
authority `reference`: it informs, it does not define that repository's requirements.

Keep the authority classes distinct in every artifact and never merge them silently:

| Authority | Defines | Freshness rule |
|---|---|---|
| `intended-behavior` | What the software should do (requirements, resolved decisions) | Retrieve live; compare with `recorded.last_modified`/`version` |
| `dated-evidence` | What was observed at `recorded.evidence_as_of` | Re-verify against the repository; `evidence_commits` shows drift |
| `work-management` | Status, ownership, priority, estimates, sprint | Retrieve live |
| `reference` | Shared context only | Retrieve live when relevant |

Repository source and approved repository knowledge define observed current behavior. When
a work item, an `intended-behavior` source, and the repository disagree, record each
position with its source and retrieval time as a conflict for the human; never rewrite one
to match another. When a work item links a page, resolve it to the registered source by
native ID; an unregistered or differently titled copy is labelled unregistered and never
treated as authoritative. When the connection is unavailable, record the source as
`unavailable` with the exact reason. The recorded baseline is metadata, not a cached copy:
never present it, or an older retrieval, as current content, and never invent a missing
requirement.

## Persistence, replay, and telemetry

Selections are persisted as `context.selected_context[]` in the task manifest with repo and
knowledge IDs, relative path, content/index SHA-256 revisions, status, trust, phase, mode,
selection reasons, freshness, and resolution timestamp. Legacy string-only
`loaded_documents` entries are preserved in `legacy_loaded_documents` and migrated to
structured compatibility records.

A fresh invocation replays a selection only when both its index and content revisions
match. Changed revisions are invalidated and re-resolved. Non-portable telemetry is appended
under `{{paths.local}}/tasks/<task-id>/context-telemetry.jsonl`; it contains counts,
estimated tokens, reasons, replay/invalidation state, and duration, but no source contents,
credentials, or absolute paths. Token counts are explicitly estimates.

## Workers

Workers never discover all repositories or knowledge independently. Runtime envelope
generation consumes the selected structured references, effective guardrail subset, exact
read/write paths, integration-permission snapshot, objective, artifact, and escalation
policy. Envelopes are schema- and boundary-validated before use. Missing context is returned
to the parent as BLOCKED; only the parent may approve expansion and generate a new envelope.

Native filesystem, sandbox, MCP, and worker-access enforcement remains adapter-dependent.
The persisted selection and envelope validation prove Poimen's runtime decision, not native
host isolation.
