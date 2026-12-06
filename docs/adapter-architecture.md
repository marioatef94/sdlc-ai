# Adapter architecture

Agent-specific behaviour is isolated in three layers. Shared lifecycle code is meant to avoid branching on an agent id; a few agent-specific literals still live outside the registry and are tracked for migration.

```mermaid
flowchart TD
  D["framework/adapters/&lt;id&gt;/adapter.yaml<br/>declarative descriptor: paths, skills, runtime, model discovery"]
  R["src/adapters/registry.ts<br/>AdapterModule: worker locations, portable skills,<br/>skill policy file, forced-model env, native dispatch binding"]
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
| Registry (`AdapterModule`) | Small behaviours a descriptor cannot express: native worker definition location, portable-skill sharing, skill policy sidecar, forced-model environment variable, native dispatch tool and parameters. |
| Renderers/materializers | File content and merge rules per agent. |

An adapter with no `nativeDispatch` binding is reported as unsupported for configured native dispatch (blocked, never assumed). Adding an adapter means a descriptor, a registry entry, and one entry in the `FILE_PLANNERS` table in `adapter-materializer.ts`.

## Native dispatch schema notes

Native dispatch bindings describe host tools that can change between versions, so inspect the live tool schema before dispatching. Some hosts expose a `spawn_agent` tool with `task_name`, `message`, `model`, `reasoning_effort` and `fork_turns` and **no** `agent_type` parameter (`additionalProperties: false`). The Codex binding therefore treats `agent_type` as optional: `agent-type=false` is the Codex default; declare what your host exposes with `--host-capability agent-type=<true|false>,effort=<true|false>`. Without `agent_type` the host cannot select the Poimen-generated worker definition, so the **worker contract is not applied** (no tool restrictions or role settings). The prepared message then tells the child to read the generated definition and follow it, and the dispatch `notes` say so. That relies on the child complying; it is not enforcement. Definition model and effort pins are not checked in this case because the definition is not selected.
