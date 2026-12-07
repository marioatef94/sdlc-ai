# Adapter architecture

Agent-specific behaviour is isolated in three layers. Shared lifecycle, routing, approval and skill code asks the registry instead of comparing agent ids. Agent-specific literals that remain outside the registry are listed under [Remaining agent-specific code](#remaining-agent-specific-code).

```mermaid
flowchart TD
  D["framework/adapters/&lt;id&gt;/adapter.yaml<br/>declarative descriptor: paths, skills, runtime, model discovery"]
  R["src/adapters/registry.ts<br/>AdapterModule: worker locations, skill surface and policy file,<br/>session markers, forced-model env, native dispatch binding"]
  M["src/materialization/adapter-materializer.ts<br/>per-adapter file planning and renderers"]
  S["src/skills/materialize.ts<br/>native skill surface"]
  N["src/models/native-dispatch.ts + runtime.ts<br/>routing decision to native tool call"]
  L["Shared lifecycle, routing policy, approvals<br/>(agent-neutral)"]
  D --> M
  R --> M
  R --> S
  R --> N
  L --> N
  L --> M
```

| Layer | Owns |
|---|---|
| Descriptor (`adapter.yaml`) | Declarative facts: generated files, skill paths, runtime command, model discovery mechanism. |
| Registry (`AdapterModule`) | Small behaviours a descriptor cannot express: native worker definition location, custom-skill directory and invocation wording, skill policy sidecar (file, renderer), coding-agent session environment markers, forced-model environment variable, command surface, native dispatch tool and parameters. |
| Renderers/materializers | File content and merge rules per agent. |

An adapter with no `nativeDispatch` binding is reported as unsupported for configured native dispatch (blocked, never assumed). Adding an adapter means a descriptor, a catalog entry, a registry entry, and one entry in the `FILE_PLANNERS` table in `adapter-materializer.ts`. `FILE_PLANNERS` is keyed by the registry's `RegisteredAdapterId` union, so a registered adapter without a planner fails to compile; a test checks that registry, catalog and planner ids agree.

## Remaining agent-specific code

These stay outside the registry on purpose; moving them would relocate code without making an adapter easier to add:

- The per-adapter planners and renderers (`adapter-materializer.ts`, `claude-materializer.ts`, `src/rendering/`). They *are* the adapter's native code; the registry would have to import the materializers, which inverts the dependency direction.
- `retired-workflow-cleanup.ts`: a fixed list of files that earlier releases wrote for specific agents. It is migration history, not adapter behaviour, and a new adapter never needs an entry.
- Claude Code's settings hook (`uninstall-command.ts`, `phase-change-command.ts`) and the managed-path prefixes in `upgrade-journal.ts`. Each is a single, agent-specific integration point with no second implementation to share.

## Native dispatch schema notes

Native dispatch bindings describe host tools that can change between versions, so inspect the live tool schema before dispatching. Some hosts expose a `spawn_agent` tool with `task_name`, `message`, `model`, `reasoning_effort` and `fork_turns` and **no** `agent_type` parameter (`additionalProperties: false`). The Codex binding therefore treats `agent_type` as optional: `agent-type=false` is the Codex default; declare what your host exposes with `--host-capability agent-type=<true|false>,effort=<true|false>`. Without `agent_type` the host cannot select the Poimen-generated worker definition, so the **worker contract is not applied** (no tool restrictions or role settings). The prepared message then tells the child to read the generated definition and follow it, and the dispatch `notes` say so. That relies on the child complying; it is not enforcement. Definition model and effort pins are not checked in this case because the definition is not selected.
