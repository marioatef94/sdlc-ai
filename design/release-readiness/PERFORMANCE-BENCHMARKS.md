# Performance benchmarks

Machine: Apple Silicon Mac, macOS 15.6, Node 26.13.1. Method: `bench.py` runs each command 7 times
(median, peak RSS via `/usr/bin/time -l`) in fresh disposable Git repositories; startup was then
re-measured with an interleaved A/B (21 alternating runs per build) because sequential runs were
skewed by background load (Docker Desktop, agent sessions; load average ≈ 3.5).

Builds compared: **baseline** = `dev` after PR #47 (3da5f6e); **current** = release candidate e9cae6e (later commits a8fc910 and 5ac011a change no hot paths)
(includes TypeScript 7, @inquirer/prompts 8, all security fixes).

## Initial baseline (quiet machine, 2026-11-29)

| Scenario | Median ms | Peak RSS MB |
|---|---|---|
| `--version` | 95 | 71 |
| `--help` | 95 | 71 |
| `status` (unconfigured) | 96 | 71 |
| `config --dry-run` (2 agents) | 271 | 115 |
| `config --yes` (fresh apply, 2 agents) | 339 | 118 |
| `status` (configured) | 155 | 92 |
| `config validate` | 131 | 89 |
| `config` rerun (no-op) | 220 | 93 |
| `status`, 5 000 source files | 149 | 92 |
| `knowledge status`, 5 000 files | 99 | 72 |

A 5 000-file repository does not slow `status` (no repository scan in status).

## Before / after (same session, same load)

| Scenario | Baseline | Current | Delta |
|---|---|---|---|
| `--version` (interleaved A/B, 21 runs) | 143.1 | 148.9 | +4.1 % |
| `--help` (interleaved) | 138.2 | 145.9 | +5.6 % |
| `status` unconfigured (interleaved) | 140.9 | 160.7 | +14.0 % |
| `config --dry-run` | 359 | 429 | +19.5 % (sequential, noisy) |
| `config --yes` | 433 | 467 | +7.8 % |
| `status` configured | 198 | 211 | +6.7 % |
| `config validate` | 174 | 183 | +4.8 % |
| `status`, 5 000 files | 205 | 214 | +4.0 % |

CPU profiles of `--version` show the current build using less CPU than the baseline (81 ms vs 93 ms);
`@inquirer/prompts` 8 adds about 10 ms of import time. The +20 ms on unconfigured `status` comes from the
new Git top-level and work-tree prerequisite checks (N04, F07), a deliberate safety cost.

**Verdict:** no material regression. Budgets proposed for CI tracking: startup ≤ 200 ms, configured
`status` ≤ 300 ms, fresh 2-agent apply ≤ 700 ms on this class of machine.

## Package

| | Baseline | Current |
|---|---|---|
| Files | 396 | 397 |
| Packed | 786 KB | 705 KB |
| Unpacked | 3.72 MB | 3.46 MB |
| Runtime dependencies | 2 (`@inquirer/prompts`, `yaml`) | 2 |

## Agent workflow cost (observed, Codex gpt-6.2-sol medium)

| Workflow | Wall time | Invocations |
|---|---|---|
| Knowledge init, backend (2 gates + approval) | ≈ 8 min | 5 (incl. one sandbox retry) |
| Auto-mode full lifecycle, backend | ≈ 22 min | 1 (+ native reviewer subagents) |
| Manual Requirements, frontend | ≈ 3 min | 1 |

Not measured: token consumption (not exposed per phase by the CLIs in non-interactive mode).
