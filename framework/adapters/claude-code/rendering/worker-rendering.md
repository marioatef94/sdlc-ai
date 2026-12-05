---
scope: framework
adapter: claude-code
renders: worker
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Rendering contract: neutral worker → Claude Code subagent

Deterministic rules for materializing one neutral worker contract
(`.poimen/workers/<worker>.md`) into one Claude-native subagent:

```text
.claude/agents/<group>/<worker>.md     # group = core | integrations, from
                                       # .poimen/workers/catalog.yaml workers.<id>.group
```

Format: YAML frontmatter + Markdown body. A materializer must not invent native
structure beyond these rules.

## Required frontmatter

```yaml
name: "<worker>"                 # the worker id, unchanged (kebab-case)
description: ""                  # first sentence of the contract's Purpose, plus
                                 # "Use only in: <Permitted workflows or phases>."
tools: []                        # allowlist — derivation below
# mcpServers: [<named-reference>] # integration workers only — derivation below
# model: never a concrete model id — see "Model field handling"
```

## Tool allowlist derivation (from "Allowed operation categories")

| Contract says | Allowlist |
|---|---|
| Read-only repo/artifact inspection | native read/search tools only (file read, glob, grep-class) |
| Executes provided non-destructive commands (`evidence-runner`) | read/search tools + command execution; no file-editing tools |
| Writes only into a designated artifact section | add file-edit tools scoped by the write boundary stated in the body |
| Integration operations | the named MCP server's tools only (no wildcard across servers) |

Never grant more than the worker's **Allowed operation categories** require; the write
boundary from the contract is restated verbatim in the body.

## MCP server reference derivation

Integration workers (`group: integrations`) reference the provider's MCP server **by
name** (`mcpServers:` named reference sharing the parent connection). Credentials are
never inlined (native secure configuration only). Core workers get no MCP reference.

## Read-only vs writable behavior

Workers whose contract prohibits editing (context-validator, readiness-validator,
independent-reviewer, external-repo-explorer, cross-repo-impact-analyst) are rendered
with no file-editing or execution tools. Writable workers carry only the write scope
their contract's **Write boundary** names, restated verbatim in the body.

## Model field handling

The `model` frontmatter field is **never emitted with a concrete model id**. The
worker's neutral capability profile (`.poimen/workers/catalog.yaml
workers.<id>.default_capability`) is recorded in the body; concrete mapping is
machine-local (`.poimen-local/config.yaml → agents.claude-code.model_mapping`) and
resolved at runtime, never at materialization.

## Body structure (fixed order, verbatim from the contract)

Purpose · Permitted workflows or phases · Inputs · Allowed operation categories ·
Prohibited actions (never softened) · Write boundary · Context boundary ·
Context escalation · Untrusted-input handling · Output artifact ·
**Return contract** — the STATUS / SUMMARY / DETAILS block included literally,
with the instruction that fields stay concise, may wrap physically, and detailed
findings go to the designated artifact · Failure behavior.

The rendered preamble additionally instructs the subagent to read its CONTEXT
ENVELOPE first (generated per invocation by the invoking phase — see
`.poimen/governance/worker-envelope.md`) and to operate strictly within it: never
loading the framework tree, bulk knowledge, or the guardrail catalog, and requesting
missing context via the escalation protocol instead of self-serving it.

## Managed content identification

The entire file is Poimen-owned generated content, marked after the frontmatter:

```markdown
<!-- poimen:generated source=.poimen/workers/<worker>.md renderer=claude-code/worker-rendering -->
```

Drift/reconciliation semantics are identical to workflow rendering
(`replace-managed-content` / `report-conflict`).

Configured routing uses the parent native Agent tool model/subagent_type parameters from context resolve. Verify version/full-ID/nesting support and model-forcing overrides before dispatch. The phase executor has read/edit/write/command tools, but its approved envelope and owning phase source-write prohibitions remain binding. Generated files do not prove execution.

## Adapter-owned routing prerequisites

The context result returns `model_routing.native_dispatch` and an ignored local envelope. STOP semantic parent work for a configured route. Verify actual native tool/full-ID model support, version, nesting, managed-definition reload and non-secret forcing overrides, then call Codex `spawn_agent` or Claude `Agent` with exact parameters and bounded envelope. Await completion and validate STATUS / SUMMARY / DETAILS and artifacts. Parent alone owns lifecycle approvals/transitions and permanent knowledge. Independent validation/review requires its own isolated specialized worker.

Codex custom model/effort settings can shadow invocation arguments: materialize/reload neutral `.codex/agents` definitions first. Local profiles outside native discovery roots are not discoverable. Pass effort only when the actual host tool supports it. Claude version/full-ID/allowlist/nesting restrictions must be verified; forced subagent model settings block. Do not alter organization policy. Reusable definitions contain no concrete models. No shared fake runtime, implicit parent fallback or prompt-only model switch is permitted.
