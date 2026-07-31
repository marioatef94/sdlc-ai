---
scope: framework
workflow: config
kind: adoption
status: approved
owner_role: engineering-governance-owner
version: 0.3.0
load: skill
---

# Workflow contract: config

Agent-native Poimen configuration workflow (Claude Code
`/{{commands.skill_prefix}}-config`, Codex `${{commands.skill_prefix}}-config`).
It manages the native MCP journey for integration intent already selected by the
workspace. It does not start initialization or a lifecycle phase.

## Purpose

Complete or explain the active AI coding agent's native MCP setup for integrations
already selected in Poimen, and record only honest non-secret machine-local readiness.

## Invocation ownership

Human-invoked only. The workflow never runs implicitly and never starts another workflow.

## Preconditions

For integration work, Poimen must be configured and the integration must be selected for
the active enabled agent. An unconfigured repo may only receive setup guidance.

## Integration journey

1. Read selected intent and policy from `{{paths.project}}/project.yaml` and non-secret
   readiness from `{{paths.local}}/config.yaml`.
2. Consider only integrations selected for the active agent. Never silently enable an
   unselected native MCP.
3. Consult the active adapter and current official native mechanism. Preserve
   agent-specific configuration, authentication, discovery, and verification behavior.
4. Explain intended access, activation, permissions, fallback, and that returned
   external content is untrusted.
5. Offer: **Configure now**, **Show native instructions**, **Mark as pending**, or
   **Re-check an already configured integration**.
6. Before any native configuration change, show the exact intended change and request
   explicit human approval.
7. Hand authentication to the agent/provider-native flow. Never request, collect, log,
   or persist credentials.
8. Verify with capabilities actually available to this active agent. `verified` requires
   executed evidence; unsupported or unavailable verification is reported honestly.
9. Write only concise, non-secret local readiness (`pending`, `configured`, `verified`,
   `unavailable`, or `unsupported`), a timestamp when executed, and sanitized evidence.
   Never store raw native output or sensitive native configuration.

If safe native configuration or verification is not supported, show accurate native
instructions and leave readiness pending. Native configuration is independent for every
enabled agent.

## Boundaries

Allowed reads are generated Poimen configuration, the active adapter contract, and
current official native documentation. Source code is not inspected. Tracked project
intent changes remain owned by `poimen integration`; this workflow may update only
machine-local readiness and explicitly approved native agent configuration.

Prohibited: lifecycle phase execution, repo initialization, credentials, raw
authentication output, deployment, merge, enabling unselected integrations, treating
catalog entries as a security allowlist, or claiming enforcement/evidence that was not
executed.

## Artifact ownership

Owns only explicitly approved native agent configuration and the active machine's
sanitized readiness fields in `{{paths.local}}/config.yaml`. It never owns tracked
integration intent, credentials, provider authentication state, or raw native output.

## Stop condition

Stop after reporting readiness and the next agent-native action.

## Failure behavior

Report configuration or verification as unavailable/unsupported, give accurate native
instructions when possible, leave readiness pending, and do not guess or claim success.
