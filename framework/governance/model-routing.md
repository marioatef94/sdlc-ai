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

## Global defaults and project override precedence

Poimen supports machine-local global model defaults at `POIMEN_HOME/model-mappings.yaml`
(default: `~/.poimen/model-mappings.yaml`). The interactive `poimen model set`
journey asks whether a mapping is global (all existing/future configured repositories)
or scoped to the current project/workspace. A project's `.<namespace>-local/config.yaml`
mapping overrides the global mapping for the same agent and capability. Both model
IDs and their verification records are resolved together. A pending project override
**does not** silently fall back to a verified global mapping.

Global defaults never enable or authenticate an agent that is absent from the
project policy or unverified on the machine. Neither global mappings nor project
overrides contain credentials or belong in version control; the global file stays
in the user's Poimen home and the project file stays gitignored.

Codex may provide a read-only model catalog through its native app-server
`model/list` interface. Catalog membership does not establish the signed-in
user's ability to execute a model. Claude Code's official user-facing source
of available models is its native `/model` picker; no account-specific
programmatic discovery is claimed without a supported native interface.
If the native catalog cannot be read, report that limitation clearly and
retain explicit user-owned manual mapping rather than inventing available models.

## Built-in runtime resolution

Use existing schema_version 1 `agents.<active-agent>.model_mapping` and `model_mapping_verification` in local config. `poimen model set` accepts explicit input and availability attestation; noninteractive set records pending evidence. Reliable account-specific discovery is currently unavailable. Attestation never proves actual runtime execution.

Zero mapping keys retain native inheritance with a warning. Any mapping activates strict routing: applicable missing, blank, pending or failed mappings block. Preflight selected phases and mandatory workers; validate conditional workers when activated. Omitted phases require no mapping. Frontier is required only when selected. Never switch coding agents silently.

Before semantic work run `poimen context resolve --task <id> --phase <phase> --active-agent <current-agent> --json`. Configured phase work requires bounded `--objective`, `--artifact` and approved `--read`/`--write` scope; workers also specify `--worker`. `poimen model resolve --task <id> --agent <current-agent> --phase <phase> [--worker <id>] --json` prepares local intent only. Phase executor uses its owning phase capability; catalog capabilities govern other workers. Tasks defaults to balanced-engineering.

The context result returns an adapter-owned native dispatch preparation and an ignored local envelope. Configured semantic work is delegated only after the active adapter’s prerequisites pass. Await the child and validate its result and artifacts. Parent alone owns lifecycle approvals/transitions and permanent knowledge; independent validation/review uses isolated specialized workers. Concrete tool fields and precedence belong to the active adapter rendering contract.

Critical risk, repeated local failed completions, complexity and uncertainty justify stronger capability; architecture, cross-repository work and high risk justify deep reasoning. Recommend only the next permitted tier: fast to balanced, balanced to deep, deep to frontier; frontier never downgrades. Explicitly accepted task-local escalation is retained for the same phase/worker, so subsequent deliberate acceptance can advance one more tier. Unaccepted or blocked decisions cannot establish that retained tier. Escalation remains advisory until accepted, cannot lower required capability and never retries automatically.

## Honest completion and recovery

Use `poimen model record --task <id> --invocation <id> --artifacts-validated` with `--observed-model`, `--observed-provider` and `--evidence` only when trustworthy native metadata exposes them. Omit unavailable observation fields; `--failure` records native failure. `routing_decisions` hold local intent and nullable observations. Only verified actual provider/model execution enters `phase_executions`; neither is approval evidence.

Configured unknown/mismatched/failed execution preserves work, leaves its phase pending and pauses before PASS/further dispatch. Obtain trustworthy same-adapter evidence, without automatic retry. Compatibility retains existing gates with its inheritance warning. Concrete identifiers belong only in ignored config/runtime/envelopes, even when standalone task artifacts are tracked. Manifests and reusable framework definitions remain capability-neutral and contain no credentials.

Deliberate task-risk escalation is exposed by model resolve --accept-escalation and context resolve --accept-routing-escalation. The default records a recommendation only. Adapter-owned effort fields are supplied only when the actual native tool supports them.

Requirements performs its existing administrative intake/preflight/branch prerequisites before writing the initial pending neutral manifest, then routes substantive normalization. The --source-input file|pasted|external intake evidence activates the mandatory source reader only for file requests. Unresolved intake pauses. Completed legacy Requirements needs no newly inferred reader activation.
