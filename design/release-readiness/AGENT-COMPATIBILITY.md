# AI coding agent compatibility

Release support, adapter declaration, materialization, local availability and native runtime
verification are separate facts. Only runtime results observed in this program are claimed.

| Agent | Release support | Materialization (19 entry points) | Native runtime evidence (2026-11-29/12-01) | Status |
|---|---|---|---|---|
| OpenAI Codex | beta | EXECUTED-PASS: skills under `.agents/skills/`, `.codex/` config and custom agents; all 19 skills carry `allow_implicit_invocation: false` | Codex CLI 0.172.0, `gpt-6.2-sol`, effort medium: knowledge init (2 human gates), knowledge approval, auto-mode full lifecycle through AI review with native reviewer subagents, manual-mode Requirements gate, gating when knowledge missing, clean stop when `.git` is read-only | **Verified (EXECUTED-PASS)** |
| Claude Code | beta | EXECUTED-PASS: `.claude/` commands, `CLAUDE.md` importing `AGENTS.md`, settings with an empty deny list | Claude Code CLI 2.1.332: native auto lifecycle for the frontend reset task reached final human review; `poimen approve` refusal inside Claude Code also passed | **Verified (EXECUTED-PASS)** |
| Gemini CLI | beta | Materialization covered by automated tests | Gemini CLI not installed | **UNAVAILABLE** |
| GitHub Copilot, Antigravity CLI | deferred (not public) | Adapters exist; every CLI path rejects them | — | Not supported in this beta (by design) |

## Capability notes

| Capability | Codex | Claude Code | Gemini CLI |
|---|---|---|---|
| Native invocation prefix | `$poimen-<workflow>` | `/poimen-<workflow>` | `/poimen-<workflow>` |
| Human gate UI | Numbered menu (non-interactive `exec`), native choice when interactive | Native structured choice | Native |
| Worker/subagent dispatch | Native custom agents; observed as `collab_tool_call` reviewers | Native lifecycle execution observed; reviewer-process deviations are recorded in the evidence | Declared |
| Task branch creation | Needs approval for `.git` writes in `workspace-write`; headless runs need a `.git` writable root | Host permission policy | Host policy |
| Session naming | Not supported by adapter (reported as such) | Supported (declared) | Declared |
| Model routing | Machine-global and project mappings; Codex catalog discovery | `/model` picker; manual mapping fallback | Manual |

## Cross-agent delegation used in this program (tooling, not Poimen features)

| Direction | Mechanism | Status |
|---|---|---|
| Claude → Codex | `codex exec` (read-only for reviews, `workspace-write` for fixes) | EXECUTED (8 delegated tasks) |
| Claude → Claude | Native subagents (Sonnet 5.5) | EXECUTED (5 tasks) |
| Codex → Claude | `claude -p` / native Claude session | EXECUTED; frontend lifecycle reached human review |

## Remaining compatibility evidence

Install and sign in Gemini CLI for a smoke run, or keep it labelled “materialization only” for this beta.
