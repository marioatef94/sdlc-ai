---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 1.0.0
load: on-demand
---

# Native coding-agent runtime pilot contract

This repeatable contract is required before Poimen claims native runtime verification for
Claude Code, OpenAI Codex, or Gemini CLI. Rendering, schema validation, materialization,
unit tests, and `<agent> --version` are supporting evidence only; none is a native pilot.

Run every pilot in a disposable Git repository unrelated to the Poimen source checkout.
Store raw machine-specific output under the configured machine-local evidence path and
record only sanitized summaries in the source audit. Never store credentials.

## Evidence record

For each adapter record: installed, authenticated/usable, version, setup, materialization,
native workspace-knowledge discovery, native workspace-knowledge execution, manual lifecycle, failure-path checks, final
result (`PASS`, `FAIL`, `PARTIAL`, or `UNAVAILABLE`), and evidence location. A missing runtime,
authentication barrier, unavailable interaction, or unexecuted phase cannot be PASS.

## Pilot A — standalone setup

1. Create a disposable Git repository with a small README and deterministic build/test
   commands.
2. From that target repo, run `poimen setup`: default namespace, standalone, exactly one
   target beta adapter, skip integrations, review, approve, and validate configuration.
3. Prove the target path is correct, the Poimen source checkout is unchanged, expected
   tracked/local/native files have the correct ownership, local state is ignored, no
   credentials exist, validation ran, and setup stopped without init.

## Pilot B — native workspace knowledge

Invoke the descriptor/catalog-derived workspace-knowledge workflow inside the actual coding-agent runtime.
Prove native discovery, correct target routing, declared scan scope, actual validation where
available, human review/approval behavior, and that init did not start Requirements.

## Pilot C — manual lifecycle

Use one small task: add a short README Development section using only commands already
present in the disposable repo. Invoke Requirements, Analysis, Clarification, Plan,
Implementation, Testing, Independent AI Review, and Human Review manually. At every phase
record input, artifact, state transition, stop condition, recommendation, and proof that no
phase advanced automatically. Independent review remains independent and human review final.

## Pilot D — native surfaces

- Claude Code: Claude-native instructions, workflows, skills, workers, and slash invocation.
- Codex: Codex-native instructions/workflows/skills and `$poimen-*` invocation.
- Gemini CLI: `GEMINI.md`, `.gemini/**`, `.agents/skills` where declared, native commands,
  and native agents/workers where declared.

Genuine native differences are expected and must not be normalized away.

## Pilot E — failure paths

Where practical execute: missing target agent, malformed/unsupported detected version,
foreign native-file conflict, cancellation, dry-run, rerun/idempotence, dirty target repo,
invalid knowledge, failed testing, and BLOCKED independent review. Record unavailable cases
honestly rather than substituting automated evidence.
