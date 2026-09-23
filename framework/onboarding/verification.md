---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Poimen Verification and Activation States

Configuration, connection, verification, and invocation are separate facts. Never
collapse them into one flag, and never report one as another.

## Integration states

The canonical lifecycle abstraction is capability-centric: discover a neutral capability
and operation, resolve it to a logical connection, then let the active AI coding agent
choose how to access it. Provider and connection identities are distinct. Readiness is
always per connection and per agent. `configured`, `discovered`, `resolved`, and `used`
are separate; `used` requires executed evidence.

| State | Meaning |
|---|---|
| `configured` | Poimen has a definition/reference for it (tracked config exists) |
| `enabled` | The project allows its use (`project.yaml`) |
| `connected` | A transport (native integration, CLI, MCP, API) currently reaches it |
| `authenticated` | The native credential store has working authentication |
| `available` | Usable right now (connected + authenticated + not policy-blocked) |
| `verified` | A verification pass confirmed availability, with a timestamp |
| `required-by-current-phase` | The active lifecycle phase needs it for this task |
| `invoked` | Actually used during the current phase |

Tracked state lives in `{{paths.project}}/project.yaml`; runtime/verification state lives
in `{{paths.local}}/config.yaml`. Credentials live only in native secure configuration.

## Legacy agent-reported MCP discovery (migration input only)

Enabled adapters execute only their declared non-mutating discovery mechanism. Machine-local
facts are keyed by agent and native MCP ID and contain status, timestamp, source, concise
non-secret evidence, management source when known, and the logical connection ID when
selected. Supported statuses are `available`, `pending-authentication`, `unavailable`,
`unsupported-by-agent`, and `discovery-failed`. Configuration presence alone never proves
`available`.

Tracked project policy lives under `integrations.connections.<connection-id>` and contains
display name, enabled state, activation, allowed agents, classification and its source, and
permissions. Unknown MCPs remain selectable with `classification: unclassified`,
`classification_source: none`, `activation: manual-only`, `read-external:
approval-required`, and `write-external: prohibited`. MCP descriptions never assign policy.
The trusted catalog enriches known classifications and defaults; it is not an allowlist.

Poimen never stores raw native configuration, credentials, or MCP-returned content. It does
not install, authenticate, configure transports, delete, enable, or disable an agent-native
MCP. Organization-managed records are read-only evidence.

## Legacy per-capability tracked configuration

Valid capability-keyed records remain readable for compatibility and advanced declarative
governance. They are not the normal selection model. Opening integration management shows
a migration preview and requires confirmation before applying it; unrelated setup/config
never rewrites it. Unknown or ambiguous mappings remain pending manual classification.
Non-secret references and stricter permissions are preserved.

Every legacy capability entry in `{{paths.project}}/project.yaml → capabilities` uses exactly
this model (template: `.poimen/templates/project.yaml`; schema:
`{{paths.runtime}}/schemas/project.schema.json`):

```yaml
configured: false        # tracked configuration exists for the capability
enabled: false           # project policy permits its use
activation: disabled     # on-demand | manual-only | disabled
project_requirement: optional  # required | optional; task readiness is separate
providers: [github]
allowed_agents: [claude-code, codex]
permissions:
  read-repository: allowed
  create-pull-request: approval-required
  push: prohibited
fallback:
  type: local-clone
  description: Use the local Git checkout when remote access is unavailable.
```

- `on-demand`: the phase may activate it when the phase's activation policy allows.
- `manual-only`: activation needs explicit per-task human approval (e.g. cloud evidence).
- `disabled`: never activated, even if configured.

Machine-local transport, connection reference, and evidence are stored per allowed agent:

```yaml
integrations:
  source-control:
    bindings:
      claude-code:
        provider: github
        transport: mcp
        connection_reference: github-work
        connected: false
        authenticated: false
        available: false
        verification_status: pending
        verified_at: null
        verification_source: none
        verification_evidence: null
```

Only a trusted framework-owned verifier that inspected the selected native connection may
record `verification_status: passed` with `verification_source: automated`, a timestamp,
and concise non-secret evidence. A check that cannot run remains pending or unavailable.
Manual declarations are `user-reported`, never automated evidence. Custom integrations
default to `manual-review-required`.

An explicit verification action always creates a latest attempt, including after `failed`,
`passed`, or `unavailable`. The current-result fields are replaced by that attempt and the
evidence states when it supersedes the prior current result; Poimen does not imply a
verification history. A successful `claude mcp get <connection-reference>` proves only the
facts explicitly present in trustworthy output. A connected response alone records
`connected: true` but leaves authentication, availability, provider/capability matching, and
complete verification unproved.

Separation of facts (never collapsed): a **configured** integration is not necessarily
enabled; an **enabled** integration is not necessarily connected; a **connected**
integration is not necessarily verified. Runtime states (`connected`, `authenticated`,
`available`, `verified`, `invoked`) are machine-local and live only in
`{{paths.local}}/config.yaml`. `required-by-current-phase` is task runtime state for the
active phase, never permanent project configuration.

## Unavailability behavior

| Situation | Result |
|---|---|
| Optional integration unavailable, fallback exists (e.g. pasted ticket content) | **WARN** — continue with the fallback, record it |
| Required integration unavailable, no fallback | **BLOCKED** — stop, report, recommend the config workflow |

## Capability phase affinities (non-binding defaults)

Affinities help discovery combine phase responsibility with task signals, existing
artifacts, approved plan, and risk. They are not hard phase bindings. Project connection
permissions may be stricter than built-in defaults and never looser.

The restriction order is `allowed < approval-required < prohibited`. Every trusted default
operation must remain present, unknown operations are rejected, and an override may move only
to the right. Both interactive choices and composition/semantic validation enforce this.

Compatibility hints do not select a transport. The active agent decides the concrete
mechanism and reports `verified`, `unavailable`, or `unsupported` with concise evidence.

The authoritative phase-to-capability policy for inferred task signals is each capability's
`phase_affinity` in `.poimen/integrations/catalog.yaml`; discovery combines that metadata
with task, artifact, approved-plan, and risk signals. An explicit source reference—a work-item
key or recognized provider URL—overrides phase affinity because it directly identifies source
material for the current task. Source-control text signals use catalog affinity; explicit
repository URLs use this stronger-source exception. The table below is illustrative and must
not be used as a second routing policy.

| Phase | Issue tracker | Source control | Cloud | Design | Browser testing |
|---|---|---|---|---|---|
| Requirements | On demand | No | No | On demand | No |
| Analysis | Rare | On demand | Normally no | On demand | No |
| Clarification | On demand | Rare | No | On demand | No |
| Plan | Normally no | On demand | Normally no | On demand | No |
| Implementation | Normally no | On demand | No | On demand | Targeted |
| Testing | Normally no | On demand | Approval-gated reads | On demand | On demand |
| Review | Traceability | On demand | Evidence only | Evidence only | Evidence only |

Do not verify every integration in every phase — verify only what the phase actually
needs (`required-by-current-phase`).

## Agent adapter verification

`poimen agent verify` checks the local adapter-defined CLI command and version contract.
It does not prove that a generated native workflow was invoked successfully. A native
pilot is separate executed evidence and must be reported separately.

| Check | PASS condition |
|---|---|
| Descriptor | `.poimen/adapters/<id>/adapter.yaml` exists and lists generated files |
| Materialization | All generated files for enabled agents exist and match the descriptor |
| Explicit-entry policy | Claude skills carry `disable-model-invocation: true`; Codex shared skills carry `agents/openai.yaml` with `allow_implicit_invocation: false`; Gemini CLI commands/shared skills and Antigravity/Copilot shared guidance keep native entry points explicit. Authorized auto continuation is neutral orchestration, not native skill invocation. |
| Runtime | The adapter-defined version command executes successfully and its output matches the adapter's version contract |

If the runtime is not locally installed, runtime verification is **pending**, not PASS.
Record verification results (status + timestamp, and detected version after a successful
match) in `{{paths.local}}/config.yaml`. Runtime verification is adapter-driven and
machine-local. It is optional during configuration: a genuine detection, execution, timeout,
or output-validation failure remains pending and does not block materialization.

### Windows runtime troubleshooting

Windows package managers can place several launchers on `PATH`, such as an extensionless npm
shim followed by a working `.cmd` file. Poimen does not trust the first `where.exe` line. It
normalizes and deduplicates all results, evaluates compatible `.exe`, `.cmd`, and `.bat`
launchers, and tries the next one after a failed version invocation. Extensionless and `.ps1`
shims are not preferred over those launchers. `.cmd` and `.bat` files run through `cmd.exe`
with separate path and argument values, including when the installation path contains spaces.

For diagnosis, compare `where.exe <command>` with `<command> --version`. A pending result
means no compatible candidate both exited successfully and produced adapter-recognized
version output; it does not prevent optional configuration from completing.

## Model mapping readiness

Model mappings are machine-local and optional before init. A missing mapping means no
concrete model is configured for that capability. `pending` means a mapping exists without
executed or attested verification; `passed` means the exact mapping was locally attested;
`failed` or `unavailable` records an attempted check that did not establish readiness.
Missing or pending mappings do not themselves block native workflow execution. They prevent
Poimen from claiming a concrete verified model/capability mapping. Newcomer guidance uses
the focused `poimen model list|set|remove` terminal commands.

## Intent-first integration readiness

CLI setup, catalog listing, and status never run native integration discovery. Project selection
is valid while native readiness is pending. The active AI coding agent's generated config
workflow owns native configuration, authentication, mechanism selection, and diagnostics,
and may write only sanitized non-secret readiness. `verified` requires
evidence from an executed agent-native check; unsupported checks remain pending or
unsupported with accurate instructions.

Native integration readiness is per agent. With multiple enabled agents, configuration,
authentication, discovery, and verification are completed independently in each agent
that is allowed to use the integration. An integration definition in the catalog proves
only that Poimen knows its declarative contract; it never proves installation,
connection, authentication, availability, or verification.

## Lifecycle preflight (lightweight)

Every generated lifecycle skill must run this cheap check before its phase —
configuration reads only, no integration verification:

1. `{{paths.project}}/project.yaml` missing or has no enabled agent → **BLOCKED**;
   recommend `poimen config --agent <agent-id>` (natively `/{{commands.skill_prefix}}-config`
   on Claude Code/Gemini CLI, `${{commands.skill_prefix}}-config` on Codex, where
   already materialized) and stop.
2. Onboarding not initialized (`project.yaml` onboarding state) → **BLOCKED**; recommend
   the workspace-knowledge workflow and stop.
3. Loaded project knowledge is draft → **WARN**; requirements and analysis may proceed,
   but the human must be made aware before plan approval.
