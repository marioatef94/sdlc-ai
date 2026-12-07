# Adding or changing an agent adapter

An adapter teaches Poimen how one AI coding agent discovers its instructions, skills and
worker definitions. Poimen stays agent-, model- and provider-agnostic: shared lifecycle,
routing, approval and skill code asks the registry instead of branching on an agent id. See
[`adapter-architecture.md`](adapter-architecture.md) for the layering; this page is the
step-by-step contributor guide.

## What an adapter consists of

| Piece | Location | Purpose |
|---|---|---|
| Descriptor | `framework/adapters/<id>/adapter.yaml` | Declarative facts: generated files, skill paths, runtime command, model discovery. |
| Catalog entry | `framework/adapters/catalog.yaml` | Makes the adapter selectable. |
| Registry entry | `src/adapters/registry.ts` (`AdapterModule`) | Small behaviours a descriptor cannot express. |
| File planner | `FILE_PLANNERS` in `src/materialization/adapter-materializer.ts` | Per-adapter file content and merge rules. |
| Tests | `tests/adapters/`, `tests/materialization/`, `tests/models/` | Contract and rendering coverage. |

## Steps

1. **Write the descriptor.** Copy an existing `framework/adapters/<id>/adapter.yaml`, then
   change only facts that are true for the new agent. Validate it against the schema under
   `framework/schemas/` by running `npm test`.
2. **Register it in the catalog** (`framework/adapters/catalog.yaml`).
3. **Add an `AdapterModule`** to the registry. Set only what applies:
   - `portableSkills` — shares the portable `.agents/skills` surface. Otherwise set
     `nativeSkillDirectory` to the agent's own custom-skill directory.
   - `workerDefinition` — where native worker definitions live (directory and extension).
   - `describeSkillInvocation` — how the agent enforces explicit-only skills. Leave it out
     unless verified; the preview then says enforcement is not verified.
   - `skillPolicy` (a policy file generated inside each skill folder), `sessionEnvironmentMarkers`
     (variables the agent sets in its shells, so human-only commands refuse to run there),
     `forcedModelEnv`, `commandSurface`, `catalogWorkflowCommands` — optional extras.
   - `nativeDispatch` — a tool name and a `buildParameters` function. **Leave it out unless
     you have verified how the agent starts a bounded worker.** An adapter without
     `nativeDispatch` is reported as unsupported for configured native dispatch (blocked,
     never assumed). Never invent parameters.
4. **Add a file planner** entry to `FILE_PLANNERS`. The table is keyed by the registry's id
   union, so the build fails until the entry exists. An adapter id that is not registered is
   planned as a `CONFLICT` ("no implemented materializer"), which is the safe default.
5. **Write tests** (see below) and run the full checks.
6. **Declare documentation impact** in your pull request. Public-site changes are made in the
   separate `poimen-docs` repository.

## Contract rules

- Generated files are recorded in the generation ledger with content hashes, so upgrade and
  uninstall can tell Poimen-owned content from yours. Do not write files outside the planner.
- Shared files (for example `AGENTS.md`) use managed sections delimited by
  `poimen:managed:start` / `poimen:managed:end`; never overwrite text outside them.
- Never store credentials, tokens or private repository data in generated files.
- Treat anything read from the repository or the agent's configuration as untrusted input.
- Claims about what an agent can do must be backed by evidence you actually executed. If a
  capability is unverified, report it as unverified rather than assuming it.

## Tests to add

- Registry: the module is returned by `getAdapter(id)` and has the fields you set
  (`tests/adapters/registry.test.ts`).
- Materialization: the planner creates, updates and leaves untouched the expected files and
  preserves user content (`tests/materialization/`).
- Routing: if you added `nativeDispatch`, assert the exact parameters
  (`tests/models/routing-adapters.test.ts`); if you did not, assert it is reported as
  unsupported.
- Change to `catalog.yaml` or a renderer needs coverage across **all** affected adapters.

## Checks before opening a pull request

```sh
npm run typecheck
npm run lint
npm test
npm run test:package
```

Report what you executed and what you only inspected. Do not claim an agent was exercised
end to end unless you ran it.
