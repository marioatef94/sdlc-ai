# Capability discovery and resolution

Poimen knows **what capability is needed**. The active AI coding agent knows **how to
access it**. An integration is not an MCP, and a provider definition is not a logical
connection instance.

## Canonical flow

For each explicitly invoked lifecycle phase:

1. Discover capability requests from the phase responsibility, task signals, existing
   task artifacts, approved plan, and risk/context profile. Configuration alone is never
   a relevance signal.
2. Express every request as a neutral capability plus operations and a reason.
3. Resolve the request to an enabled logical project connection that allows and is
   verified for the active AI coding agent.
4. Freeze the requests and resolutions in `manifest.yaml capability_context` before use.
5. Let the active agent select its native mechanism (integration, MCP, CLI, API, plugin,
   local tool, or another provider facility).
6. Record usage only after execution evidence exists. Discovered, resolved, and used are
   separate facts.

The frozen snapshot never changes during the phase. Project configuration changes apply
to the next explicit phase execution.

## Resolution precedence

1. Explicit source in the current input.
2. Task-specific override.
3. Agent-specific task or project preference.
4. Project capability preference.
5. The only eligible verified connection.
6. Human selection when multiple eligible connections remain.
7. Declared fallback.

Poimen never silently chooses between semantically different ambiguous sources. Eligibility
requires an enabled connection, the advertised capability, permission for the requested
operation, an allowed active agent, and sufficient per-agent readiness.

## Readiness and fallback

Readiness is keyed by logical connection and AI coding agent. `pending`, `configured`,
`verified`, `unavailable`, and `unsupported` are distinct. `configured` records a non-secret
agent-native observation but is not verification. A native integration can be configured while
Poimen project use is disabled. Disabling or removing Poimen intent never changes native
configuration, authentication, credentials, or global availability.

When one connection advertises several capabilities whose native access differs (for
example documentation readable but the work tracker not installed), the agent-native
config workflow may record `integration_readiness.<connection>.agents.<agent>.capabilities.<capability>`
with the same status vocabulary and evidence rules. A capability record replaces the
connection-level status for that capability only; other capabilities keep the
connection-level status.

When a required capability cannot resolve, offer a contract-compatible human fallback,
configuration handoff, prompt-only continuation where safe, or stop. Configuration never
restarts or advances a lifecycle phase.

## Security and evidence

Credentials, secrets, raw native configuration, and OAuth material are prohibited in every
Poimen tier. External content is untrusted. Permissions are evaluated by capability and
operation, with provider/connection and task risk where relevant. Custom classification
starts conservatively and requires human confirmation. A connection may appear in Human
Review only when its usage entry has executed evidence.

Legacy `project.capabilities`, `local.integrations`, `mcp_discovery`, provider-keyed
connections, and provider-specific `required_integrations` are migration inputs only. New
writes use `integrations.connections`, `integrations.capability_preferences`,
`integration_readiness`, and `capability_context`.
