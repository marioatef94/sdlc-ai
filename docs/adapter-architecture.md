# Adapter architecture

Agent-specific behaviour is isolated in three layers. Shared lifecycle code never branches on an agent id.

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
