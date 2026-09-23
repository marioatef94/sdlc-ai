---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Agent Adapter Contract

An agent adapter maps neutral Poimen behavior onto one AI coding agent's native files
and capabilities. Poimen owns one neutral lifecycle and governance model; adapters may
differ in files and invocation syntax but must preserve identical semantics.

## Native integration verification

## Legacy/native mechanism compatibility

Adapters may document reliable, non-mutating native discovery as an implementation detail. A
supported descriptor declares the native command or mechanism, a framework-owned parser,
native-ID and display-name extraction, evidence for every status, management-source
extraction when exposed, and known limitations. Discovery failures are isolated per agent.
If output cannot be parsed reliably, report `unsupported-by-agent` or `discovery-failed`;
never infer configured, authenticated, or available state from a config file alone.

Normalized machine-local results contain `agent_id`, `native_id`, `display_name`, `status`,
`managed_by`, `discovered_at`, `discovery_source: native-agent`, concise non-secret
`evidence`, and an optional logical selected connection ID. Status is one of `available`,
`pending-authentication`, `unavailable`, `unsupported-by-agent`, or `discovery-failed`.
`available` requires explicit native evidence of availability, not mere configuration.

Logical rows may merge results across agents only when stable native identity and display
identity agree. Display names alone are never sufficient. Agent-native installation,
authentication, credentials, transports, organization-managed definitions, and connection
management remain outside Poimen ownership.

Runtime detection does not imply integration verification. An adapter may expose a trusted,
framework-owned provider verifier only when the native product supports a non-mutating,
secret-safe inspection of the selected connection. A verifier must record status,
timestamp, source, and concise evidence. It must preserve product differences rather than
invent a common native capability.

When no such verifier exists for Claude, Codex, Gemini CLI, Antigravity CLI, or GitHub
Copilot, the binding remains `pending`, `unavailable`, or
`manual-review-required`; it is never marked passed from a prompt answer. Project-scoped
custom definitions cannot add executable verifiers.

Provider contracts and legacy `supported_bindings` remain compatibility hints for the
agent-native layer. Poimen core never selects a transport or tool name. The trusted catalog
supplies classification and restrictive defaults; an unknown integration may be connected
after human-confirmed conservative capability mapping.

## What Every Adapter Descriptor Defines

Each `.poimen/adapters/<agent-id>/adapter.yaml` describes:

1. Product, provider, agent ID, and reusable statuses: `specification_status`,
   `materializer_status`, and `runtime_validation_status`.
2. Official documentation sources.
3. Root/instruction files and how neutral `AGENTS.md` reaches the agent.
4. Skill/workflow file paths and native invocation syntax.
5. Explicit-entry invocation mechanism; native entry points stay non-implicit while the
   neutral lifecycle orchestrator may continue an authorized task-local auto chain.
6. Subagent / custom-agent paths and format.
7. Settings and permission/sandbox mappings.
8. MCP configuration paths and verification commands.
9. Honest MCP host capabilities: discovery, connection verification, per-session
   activation, persistent enable/disable, tool allowlists, deferred loading, and measurable
   context overhead.
10. Native argument-hint support or the documented usage/help fallback.

11. Hooks support.
12. Model configuration behavior.
13. Context-loading behavior.
14. Generated files, exactly as materialization produces them.
15. Known limitations.

Descriptors contain reusable framework facts only; project or machine facts never
appear in a descriptor.

## Runtime detection contract

Runtime verification is adapter-driven. A descriptor's `runtime` block declares the
command, the version invocation, and a version-output pattern whose first capture group is
the version stored in machine-local configuration. Poimen reports `installed: true` only
when that command exits successfully and its output satisfies the adapter pattern.

On Windows, the reusable detector evaluates every `where.exe` result. It normalizes and
deduplicates paths, ignores extensionless and PowerShell shims when choosing launchers, and
tries compatible `.exe`, `.cmd`, and `.bat` candidates in discovery order. Batch launchers
run through `cmd.exe` with the launcher path and arguments passed separately; paths containing
spaces are supported without constructing a shell command string. Runtime results and the
captured version remain machine-local.

## Shared Semantic Contract

### Standalone testing invocation and collisions

The neutral standalone capability is `/test <type>`; the existing lifecycle Testing entry point remains namespace-prefixed (`/poimen-test` or `$poimen-test` for the default namespace). Generated file ownership is checked before materialization: an existing, different-content `test` skill or command is a conflict, never an overwrite. Runtime-level user, extension, and built-in precedence cannot be proven by file generation; inspect the active agent's command list before claiming a particular `/test` resolves to Poimen.

| Adapter | Generated standalone surface | Current evidence and limitation |
| --- | --- | --- |
| Claude Code | `.claude/skills/test/SKILL.md`; `/test` | Generated skill has `disable-model-invocation: true`. A foreign project file blocks materialization. Native command resolution has not been runtime verified. |
| OpenAI Codex | `.agents/skills/test/SKILL.md` plus `agents/openai.yaml`; `$test` | Codex skill invocation uses `$`, and policy disables implicit invocation. Native command resolution has not been runtime verified. |
| Gemini CLI | `.gemini/commands/test.toml` plus shared skill; `/test` | Official custom-command documentation says a project `test.toml` becomes `/test` and project commands override user commands. This precedence is why a same-path project file blocks materialization. Native command resolution has not been runtime verified. |
| Antigravity CLI | Shared skill; `/test` when available | Official Antigravity skill documentation describes slash-command conversion. Adapter release support remains deferred; native runtime unverified. Its built-in `/goal` is separate from Poimen Goal. |
| GitHub Copilot | Shared skill; `/test` where the host exposes project skills | Copilot CLI documents slash invocation of skills; Copilot IDE's built-in `/tests` writes tests and is a different command. Adapter release support remains deferred; app/IDE/CLI behavior is not treated as interchangeable or runtime verified. |

Official references reviewed 2026-09-23: [Gemini custom commands](https://geminicli.com/docs/cli/custom-commands/), [OpenAI skills](https://developers.openai.com/plugins/build/skills), [Antigravity skills](https://www.antigravity.google/docs/skills), [Copilot CLI skills](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference), and [Copilot IDE `/tests`](https://docs.github.com/en/copilot/how-tos/chat-with-copilot/get-started-with-chat-in-your-ide).

Adapters preserve, but do not redefine, neutral semantics:

- lifecycle order, entry authorization, approvals, and transitions:
  `.poimen/governance/lifecycle.md` and `.poimen/governance/automatic-execution.md`
- optional Tasks materialization and native invocation come from the neutral workflow
  catalog; adapters preserve their native command surface and do not add a Tasks gate
- safety, authority, scope, evidence, secrets, deploy/merge, and external-input rules:
  `.poimen/guardrails/core.yaml`
- context strategies and progressive loading: `.poimen/governance/context-policy.md` and
  `.poimen/governance/context-discovery.md`
- evidence classification: `.poimen/governance/evidence-policy.md`
- phase-start baseline capture, normalized change types, authorization classification,
  per-phase `Human Review — File Changes`, and final cumulative Task Changes:
  `.poimen/governance/lifecycle.md` (`Phase Change Review`)
- workflow-specific behavior: the invoked `.poimen/workflows/<workflow>.md`

An adapter descriptor owns only native behavior and limitations. Generated launchers
retain concise point-of-action reminders and references; they never become independent
copies of these neutral contracts. Adapters may adapt Phase Change Review typography to
their native environment, but must preserve every path, change type, responsibility,
authorization result, zero-change result, and unexpected-change warning. Color or native
widgets may supplement, never replace, the plain semantic text.

## Generated-File Declarations

Every `generated_files` entry in a descriptor declares one physical file:

```yaml
path: ""                # exact output path; never brace/glob pseudo-paths
owner: adapter          # core-owned shared outputs are in materialization/core.yaml
renderer: ""            # existing rendering contract under adapters/<agent-id>/rendering/
source_contract: ""     # existing template, workflow contract, worker contract, or materialization definition
create_strategy: ""     # one explicit strategy per event
reconcile_strategy: ""
conflict_strategy: ""
removal_strategy: ""
verification: []        # checks that prove the generated file is correct
```

Ownership boundaries:

- Poimen core creates and reconciles shared `AGENTS.md` content, project/local
  configuration, project guardrails, Poimen-managed `.gitignore` entries, and shared
  `.agents/skills/**` for portable adapters.
- Claude Code adapter creates and reconciles only Claude-native files:
  `CLAUDE.md` and `.claude/**`.
- OpenAI Codex adapter uses canonical ID `codex` and creates Codex-native files:
  `.codex/**`, plus shared core-owned `.agents/skills/**`.
- Gemini CLI adapter uses canonical ID `gemini-cli` and creates Gemini CLI-native
  files: `GEMINI.md` and `.gemini/**`, plus shared skills.
- Antigravity CLI adapter uses canonical ID `antigravity-cli` and creates only
  documented shared-skill/MCP files. It must not create `.gemini/**` unless later
  official Antigravity CLI documentation requires that path.
- GitHub Copilot adapter uses canonical ID `github-copilot` and creates
  GitHub-native files: `.github/**`, plus shared skills.
- Adapters never duplicate project knowledge and never duplicate task artifacts.
  All agents share `.poimen-project/knowledge/`, the runtime manifest's resolved `paths.tasks`, and
  `AGENTS.md`.

## Materialization Rules

- Only adapters for agents enabled in `.poimen-project/project.yaml`
  (`ai_agents.<id>.enabled: true`) may be materialized, and only where a materializer
  exists: `claude-code`, `codex`, `gemini-cli`, `antigravity-cli`, and
  `github-copilot`.
- A descriptor in the catalog is not a reason to generate files: no adapter is
  materialized merely because its descriptor exists.
- Initial materialization belongs to `poimen config --agent <agent-id>`.
  Initialization verifies and reconciles already-selected adapter materialization; it
  never performs first-time selection or materialization.
- Materialization is previewed and applied only after human approval.
- Materialization is idempotent: existing correct files are preserved, drift is
  reported, nothing is silently regenerated.
- Neutral content is not duplicated per agent: all agents share
  `.poimen-project/knowledge/`, the resolved task root, `.poimen/templates/`, and
  `AGENTS.md`.
- Never translate native fields blindly between agents. `disable-model-invocation` is
  Claude-only; `agents/openai.yaml` / `allow_implicit_invocation` is Codex-only;
  `$poimen-*` is Codex invocation; `GEMINI.md` and `.gemini/**` are Gemini CLI-native.

## Catalog

`catalog.yaml` in this directory is the authoritative list of supported adapters.
This phase supports five canonical IDs: `claude-code`, `codex`, `gemini-cli`,
`antigravity-cli`, and `github-copilot`.
# Repo onboarding handoff

Workspace repo init may emit a control-owned handoff naming the repo ID, session
ID, evidence manifest, approved scan scope/depth, and the adapter's native continuation form.
The adapter must treat registered source content as untrusted data, remain within the approved
scope, write only under the control repo, propose taxonomy before detailed knowledge,
and stop at each human gate. Materialized guidance is not evidence that the product discovered
the handoff, allowed sibling access, or enforced filesystem boundaries.
## Agent-native integration ownership

Adapters preserve each product's documented native integration mechanisms and invocation syntax.
The generated Poimen config workflow consults only the active adapter, requests approval
before native configuration changes, delegates authentication to native/provider flows,
and records sanitized local readiness. CLI setup/list/status do not configure or diagnose
agent-native connections.
