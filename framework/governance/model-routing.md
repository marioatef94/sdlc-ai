---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Poimen Model Routing

Poimen routes work by **capability profile**, never by vendor model name. Agent
adapters map profiles to concrete providers/models (local mapping:
`{{paths.local}}/config.yaml`; descriptors: `.poimen/adapters/<id>/adapter.yaml`) and must
state that availability is checked at runtime.

## Capability profiles

| Profile | Meaning |
|---|---|
| `frontier-long-horizon` | Largest scope, highest ambiguity/risk, long autonomous horizons, whole-system synthesis |
| `deep-reasoning` | Architecture, planning, adversarial review, hard debugging |
| `balanced-engineering` | Standard implementation, analysis, testing |
| `fast-bounded-worker` | Small, mechanical, well-bounded subtasks |

## Prioritized routes and fallback

Each capability may have several ordered routes (agent + concrete model), configured with
`poimen model route` or `poimen route` and stored machine-locally under
`model_routing`. Priority 1 is tried first. A later route is used only for an objective
runtime or configuration reason (agent unavailable, model unavailable, provider/runtime
error, unsupported configuration, project/policy restriction) — never because an answer
was judged poor; quality failures go through escalation and review. Workspaces without
`model_routing` keep their legacy `model_mapping`, read as migrated priority routes. See
`routing.md`.

At runtime the agent uses its mapped model (its highest-priority route). After an
objective failure it asks for the next usable route — never switching on quality:

```text
poimen route resolve --phase <phase> --agent <active-agent> --failed <agent>:<model>:<reason> --json
```

The result's `model.selection.selected` is the next route; `skipped` records why earlier
routes were passed over. Switching to a route owned by a different coding agent is a
human handoff, not an automatic dispatch.

## Default per phase (starting point, not a fixed rule)

| Phase | Default | Escalate when |
|---|---|---|
| Requirements | balanced-engineering | fragmented/contradictory sources → deep-reasoning |
| Analysis | balanced-engineering | high ambiguity or multi-repo impact → deep-reasoning / frontier-long-horizon |
| Clarification | balanced-engineering | contested scope, many stakeholders → deep-reasoning |
| Plan | deep-reasoning | financial impact, security impact, or multi-repo critical change → frontier-long-horizon |
| Readiness validation | deep-reasoning (independent) | critical work → frontier-long-horizon |
| Implementation | balanced-engineering | per-task risk → deep-reasoning/frontier; mechanical subtasks → fast-bounded-worker |
| Testing | balanced-engineering | unexplained or ambiguous failures → deep-reasoning |
| Review | deep-reasoning (fresh context) | critical or cross-repo change → frontier-long-horizon |

## Routing factors

Selection weighs: business risk · technical complexity · requirement ambiguity · number
of repos · financial/balance impact · security impact · reversibility · context
size · expected autonomy · cost · speed.

Rules:
- Never permanently bind one model to one phase.
- Escalate rather than retry when a profile repeatedly fails a phase's exit criteria.
- Record the chosen capability and the recommendation for the next phase in the task
  manifest (`model:` block — neutral fields only: `current_capability` /
  `recommended_next_capability`). The task manifest never carries concrete
  provider or model identifiers.
- Concrete provider/model executions are machine-local operational history, recorded in
  `{{paths.local}}/tasks/<task-id>/runtime.yaml` (template:
  `{{paths.runtime}}/templates/task-runtime.yaml`; schema:
  `{{paths.runtime}}/schemas/task-runtime.schema.json`). That record is never lifecycle approval
  evidence and is never committed.
- Readiness validation records its concrete execution under the canonical runtime phase
  id `readiness-validation` (it runs during the plan stage, independently of the plan
  author; it is neither a human approval nor the independent final review). Its result
  stays recorded in `plan.md` and the manifest `phases.readiness_validation` status.
