# Poimen competitive gap analysis

Research date: 2026-11-29. Sources are official GitHub repos and official docs only. "Not stated" means the fetched official page did not say so; it is not a claim that the feature is absent. Poimen facts come from `~/poimen-e2e/evidence/audits/inventory.md` (poimen 0.1.0-beta.1, branch release/readiness-20261129).

Versions seen:
- Spec Kit v1.4.5, released 25 Nov (year not shown on the page). https://github.com/github/spec-kit/releases
- OpenSpec v2.2.0, released 24 Nov (year not shown). https://github.com/Fission-AI/OpenSpec/releases
- BMAD Method v7.0.0, released 29 Nov (year not shown). v6.12 is a frozen legacy branch. https://github.com/bmad-code-org/BMAD-METHOD/releases and https://github.com/bmad-code-org/BMAD-METHOD
- AWS AI-DLC v2.11.5, released 25 Nov 2026. Newer previews exist but are not marked Latest. https://github.com/awslabs/aidlc-workflows/releases

## 1. Comparison table

| Capability | Poimen (inventory) | Spec Kit | OpenSpec | BMAD Method | AWS AI-DLC |
|---|---|---|---|---|---|
| Spec / requirements artifacts | `requirements` phase workflow; neutral contracts in `framework/workflows/*.md`; task manifest | constitution, spec, plan, tasks; also bug and assessment artifacts under `.specify/` ([repo](https://github.com/github/spec-kit)) | Per change: `proposal.md`, `specs/` (SHALL requirements with WHEN/THEN scenarios), `design.md`, `tasks.md` ([repo](https://github.com/Fission-AI/OpenSpec)) | A ticket serves as the spec at each level ([repo](https://github.com/bmad-code-org/BMAD-METHOD)) | Artifact names not stated on the README; profiles and stages are documented ([profiles](https://raw.githubusercontent.com/awslabs/aidlc-workflows/main/docs/guide/workflow-profiles.md)) |
| Change proposals / deltas | None. Lifecycle is per task, no living-spec delta model | Not stated as a delta model | Core feature: change folder, ADDED requirements shown, archive merges into specs ([repo](https://github.com/Fission-AI/OpenSpec)) | Not stated | Not stated |
| Planning / tasks | `plan`, `tasks` phases, readiness validation, 9 selectable phases with ordering rules | `/speckit-plan`, `/speckit-tasks`, `/speckit-implement`, `/speckit-converge` loop until "Converged" ([repo](https://github.com/github/spec-kit)) | `tasks.md` checklist, apply and archive skills | Sofia slices work into tickets; Fast Lane vs Full Depth ([docs](https://docs.bmad-method.org/)) | 5 phases, 33 stages, Unit decomposition and per-Unit code plan ([README](https://github.com/awslabs/aidlc-workflows), [profiles](https://raw.githubusercontent.com/awslabs/aidlc-workflows/main/docs/guide/workflow-profiles.md)) |
| Workflow depth / profiles | modes manual/auto, `--phase full\|custom`, goal profiles (bug-fix, refactoring, etc.) | Core SDD plus bug and assess extensions | Default and expanded profiles via `openspec config profile` | Fast Lane / Full Depth | 11 profiles (Classic 15 stages, Express 7, Bugfix 6, Security patch 7, Enterprise 30, etc.) |
| Multi-agent support | 3 beta (Claude Code, Codex, Gemini CLI); Copilot and Antigravity deferred | 43 integration options (41 agents + generic + none) ([docs](https://github.github.io/spec-kit/)) | "30+ tools" ([repo](https://github.com/Fission-AI/OpenSpec)) | Skills-based; names Claude Code, Codex, Cursor ([repo](https://github.com/bmad-code-org/BMAD-METHOD)) | Claude Code, Kiro CLI/IDE, Codex CLI, Cursor, opencode, Copilot ([README](https://github.com/awslabs/aidlc-workflows)) |
| Multi-repo | Workspace mode: root + registered repos, per-repo branch provisioning, cross-repo analyst worker | Not mentioned; community "Epic" extension splits initiatives ([docs](https://github.github.io/spec-kit/)) | "Stores" (beta): a shared git repo of specs/changes, store-only/optional modes, read-only references ([stores](https://openspec.dev/docs/stores)) | Not mentioned (org-level planning docs only) ([docs](https://docs.bmad-method.org/)) | Not mentioned |
| Brownfield onboarding / knowledge | `knowledge` generate / approve / refresh / validate / status per repo; drift demotes approved items to draft | "Existing projects" guide ([docs](https://github.github.io/spec-kit/)) | "Built for brownfield"; no separate steps stated ([repo](https://github.com/Fission-AI/OpenSpec)) | Dedicated brownfield guides and project-context docs ([docs](https://docs.bmad-method.org/)) | Conditional Reverse Engineering stage, skipped in greenfield ([profiles](https://raw.githubusercontent.com/awslabs/aidlc-workflows/main/docs/guide/workflow-profiles.md)) |
| Human gates | Mandatory human review phase; `poimen approve` needs TTY and refuses when agent env vars are present; auto mode has 12 mandatory pause conditions | Review each step; assess ends in go / needs-clarification / kill ([repo](https://github.com/github/spec-kit)) | Humans and AI agree on specs before code ([repo](https://github.com/Fission-AI/OpenSpec)) | Upgrade flow asks approval; otherwise "you make the calls" ([docs](https://docs.bmad-method.org/)) | Approval per Inception stage and per-Unit plan; optional Guard Policy for plan approval and state transitions ([profiles](https://raw.githubusercontent.com/awslabs/aidlc-workflows/main/docs/guide/workflow-profiles.md)) |
| Independent review | `ai_review` phase; workers: independent-reviewer, security, code, architecture, test reviewers | No dedicated review command named; cross-artifact analysis mentioned ([docs](https://github.github.io/spec-kit/)) | `openspec-verify-change` in expanded profile ([repo](https://github.com/Fission-AI/OpenSpec)) | Build-and-verify skill includes review; TEA for test review ([docs](https://docs.bmad-method.org/)) | 2 reviewer agents; `--review adversarial\|advisory\|none` cap per run ([profiles](https://raw.githubusercontent.com/awslabs/aidlc-workflows/main/docs/guide/workflow-profiles.md)) |
| Testing evidence | `testing` phase, `/test` standalone; evidence vocabulary EXECUTED-PASS/FAIL, INSPECTED, PROPOSED, UNAVAILABLE; evidence-runner worker | Bug flow verdict `verified/partial/failed` ([repo](https://github.com/github/spec-kit)) | Not stated | TEA module: risk-based strategy, traceability, release-gate decisions ([repo](https://github.com/bmad-code-org/BMAD-METHOD)) | "Source-bound review evidence"; 134-event audit trail; verification command selection ([README](https://github.com/awslabs/aidlc-workflows)) |
| Extensibility / plugins | Custom skills with phase/path/topic mapping, add-role, add-guardrail, add-profile, integration catalog + MCP intent | Extensions, presets, workflows, bundles, catalogs; 186 community extensions, 42 presets ([docs](https://github.github.io/spec-kit/)) | Profiles, project config, schemas; community schema catalog ([repo](https://github.com/Fission-AI/OpenSpec)) | `_bmad/custom/`, modules from any Git repo, official modules ([repo](https://github.com/bmad-code-org/BMAD-METHOD)) | `plugins/` directory, plugin stages ([README](https://github.com/awslabs/aidlc-workflows)) |
| Install / distribution | Node CLI, `poimen setup` (interactive only), `upgrade` with smart merge and conflict resolution | `uv tool install specify-cli` (Python 3.11+) ([repo](https://github.com/github/spec-kit)) | curl/PowerShell script, npm, Homebrew, others; Node 22.20+ ([repo](https://github.com/Fission-AI/OpenSpec)) | `npx bmad-method`, headless flags, `npx skills add` ([repo](https://github.com/bmad-code-org/BMAD-METHOD)) | One-line installer, native `aidlc` command, `aidlc config --harness`, `aidlc doctor` ([README](https://github.com/awslabs/aidlc-workflows)) |
| Docs / onboarding UX | Help on every command; first-run banner still advertises retired `<ns>-init`; no scriptable setup | Docs site, quickstart, existing-projects guide | openspec.dev/docs, quickstart; `openspec doctor`; opt-out telemetry ([repo](https://github.com/Fission-AI/OpenSpec)) | docs.bmad-method.org; a "bmad" front-door agent for setup and next steps | User guide, workflow-profiles doc, 2.0 spec PDF ([README](https://github.com/awslabs/aidlc-workflows)) |

## 2. Meaningful gaps for Poimen (max 8)

Fit key: A = agent-agnostic, H = human-governed, E = evidence-driven, D = no unnecessary dependencies.

1. Persistent, delta-based living specs (OpenSpec).
   - Competitor: each change carries delta requirements with scenarios, and archiving merges them into the current specs. https://github.com/Fission-AI/OpenSpec
   - Why it matters: Poimen tasks are self-contained, so brownfield teams have no cumulative "what the system should do" record beyond approved repo knowledge.
   - Priority: P3.
   - Fit: A yes, H yes (archive is a human-approved step), E yes, D yes (markdown only). Do not adopt OpenSpec's file format wholesale. Consider linking approved requirements into repo knowledge instead.

2. Workflow depth profiles (AI-DLC, BMAD Fast Lane).
   - Competitor: AI-DLC ships 11 profiles (Bugfix 6 stages, Express 7, Enterprise 30), and BMAD has a Fast Lane. https://raw.githubusercontent.com/awslabs/aidlc-workflows/main/docs/guide/workflow-profiles.md and https://docs.bmad-method.org/
   - Why it matters: Poimen already has `--phase custom` and goal profiles, but a user must hand-assemble phase subsets. Named presets (for example hotfix, refactor) lower the friction of picking a phase set.
   - Priority: P2.
   - Fit: A yes, H yes, E yes, D yes. Cheap, because `validateSelection` already enforces the ordering rules. Keep human_review mandatory in every preset.

3. Review depth control per run (AI-DLC).
   - Competitor: `--review adversarial|advisory|none` caps review class per run, and findings appear at the approval gate. https://raw.githubusercontent.com/awslabs/aidlc-workflows/main/docs/guide/workflow-profiles.md
   - Why it matters: Poimen's independent review is always on, which is good for governance but can be heavy for small changes.
   - Priority: P3.
   - Fit: partial. A "none" option would conflict with Poimen's mandatory independent review. Consider only an adversarial vs standard level, never a skip.

4. Cross-repo shared planning store (OpenSpec Stores).
   - Competitor: a separate git repo holds shared specs and changes, with read-only references from other repos and explicit `doctor` and `context` commands. https://openspec.dev/docs/stores
   - Why it matters: Poimen's workspace mode relies on a root repo with registered members. Teams whose repos have no natural root, or who want planning before code exists, have no equivalent. OpenSpec itself labels this beta with unstable formats, so it is a signal rather than a template.
   - Priority: P3.
   - Fit: A yes, H yes, E neutral, D yes. Verify demand first.

5. Diagnostic and health command (AI-DLC `aidlc doctor`, OpenSpec `doctor`).
   - Competitor: read-only setup check with suggested fixes. https://github.com/awslabs/aidlc-workflows and https://openspec.dev/docs/stores
   - Why it matters: Poimen has `status`, `workspace readiness` and `config validate`, but they are spread across commands. The inventory also shows drift (adapter descriptors vs generated output, Codex approve skill missing its `allow_implicit_invocation: false` policy). A single `doctor` that checks materialized files against the framework would catch these.
   - Priority: P2.
   - Fit: A yes, H yes, E strongly yes, D yes.

6. Non-interactive, scriptable install (all four).
   - Competitor: BMAD offers headless `npx bmad-method install -m method -t claude-code -y` https://github.com/bmad-code-org/BMAD-METHOD; Spec Kit offers `specify init my-project --integration copilot` https://github.com/github/spec-kit; AI-DLC offers `aidlc config --harness <name>` https://github.com/awslabs/aidlc-workflows.
   - Why it matters: `poimen setup` refuses non-TTY and takes only `--dry-run`. Namespace, mode, workspace role and context strategy are settable only through legacy `config` flags (inventory F-003, F-032). CI, devcontainers and team rollouts need a supported scripted path.
   - Priority: P2.
   - Fit: A yes, H yes (`--yes` already means reviewed change), E yes, D yes.

7. Extension/preset distribution and catalogs (Spec Kit, BMAD, OpenSpec schemas).
   - Competitor: Spec Kit has bundles and catalogs, with 186 community extensions and 42 presets, and warns that catalog listings are unaudited. https://github.github.io/spec-kit/ BMAD modules can come from any git repo. https://github.com/bmad-code-org/BMAD-METHOD
   - Why it matters: Poimen has skills, roles, guardrails and profiles, but sharing them across teams means copying files. The only built-in profile is `aws-typescript-cdk` (draft).
   - Priority: P3.
   - Fit: partial. A yes, E yes, but H and D need care: third-party code in a governed lifecycle needs provenance and approval (Poimen's `skill add --source-url/--source-revision` is a start). Do not build a marketplace yet. Support install from a git URL with a pinned revision.

8. Broader agent coverage and a clear "deferred" story.
   - Competitor: Spec Kit lists 43 integration options https://github.github.io/spec-kit/, OpenSpec "30+" https://github.com/Fission-AI/OpenSpec, and AI-DLC covers Copilot, Cursor, Kiro and opencode https://github.com/awslabs/aidlc-workflows.
   - Why it matters: Poimen supports 3 agents. Copilot and Antigravity descriptors exist but every CLI path rejects them, and `agent list` does not say they are deferred.
   - Priority: P3 for Copilot, P2 for the messaging fix.
   - Fit: A yes. Poimen's guarantees (non-implicit invocation, worker agents, model routing) depend on per-agent capabilities, so each new agent needs a verified adapter. Do not chase the count.

Also worth noting, outside the cap: OpenSpec's `/openspec` router skill (v2.2.0) maps plain-language requests to the right skill https://github.com/Fission-AI/OpenSpec/releases. Poimen's `workspace-lifecycle` router is similar in intent.

## 3. Where Poimen is ahead

All Poimen claims are from the inventory. Competitor claims are limited to what the fetched official pages showed. Several pages were silent on a topic, so "not stated" is not proof of absence.

- Mandatory human closure that agents cannot perform. `poimen approve` requires a TTY and refuses when agent environment variables (`CLAUDECODE`, `CODEX_SANDBOX`, `GEMINI_CLI`, etc.) are present. Approval requires testing and ai_review to have passed, with no BLOCKED findings. AI-DLC's Guard Policy defaults to off in Classic and Express ([profiles](https://raw.githubusercontent.com/awslabs/aidlc-workflows/main/docs/guide/workflow-profiles.md)). Spec Kit, OpenSpec and BMAD describe human control only in general terms.
- Enumerated evidence vocabulary (EXECUTED-PASS/FAIL, INSPECTED, PROPOSED, UNAVAILABLE). No competitor page showed an equivalent claim-level evidence taxonomy. AI-DLC's "source-bound review evidence" and audit trail are described only in a sentence.
- Auto mode with explicit mandatory pause conditions (dirty repos, high or critical risk, external writes, destructive operations, credentials, prod, migrations, contradictions) and an audited reason for each gate not required. This is documented in the framework's `automatic-execution.md`.
- Model routing by capability and phase (`model resolve/set/record`), with per-agent mappings and recorded observed models. Not found on any of the four official pages fetched.
- Per-repo dirty-branch protocol in workspace mode, with five explicit options, no preselected default, a saved patch before any destructive discard, rollback, and exit code 2 meaning "waiting for human". The competitors' fetched pages do not mention cross-repo branch provisioning.
- Repo knowledge with approval and drift handling (generate, approve, refresh, which demotes changed approved items to draft). Competitors offer brownfield guides (Spec Kit, BMAD) or a conditional reverse-engineering stage (AI-DLC), but the fetched pages describe no approval and staleness cycle.
- Agent-native materialization with explicit-only invocation controls (Claude `disable-model-invocation`, Codex `allow_implicit_invocation: false`), plus a capability matrix recording where Codex and Gemini can only be advisory. Caveat: the inventory shows 3 Codex skills missing this policy (gap 1 in its top 10), including the approval skill.
- Minimal footprint: a Node CLI with no Python or uv requirement (Spec Kit needs Python 3.11+ and uv), and no telemetry mentioned in the inventory (OpenSpec collects opt-out anonymous usage stats).

Honest counterweights, from the inventory itself:
- Lifecycle enforcement is by agent prompt compliance plus post-hoc schema validation. The CLI cannot physically stop a phase skip.
- Several phase-enforcement helpers are not wired into any command.
- Setup is not scriptable, and there are known adapter drift issues.
- Only 3 agents are supported in beta.

## 4. Limits of this research

- WebFetch summarizes pages with a small model, so details such as exact counts (43 integrations, 186 extensions, 134 audit events, 14 agents) are as the pages stated, not independently verified.
- Spec Kit's agent list, AI-DLC's artifact names and brownfield stage names, and BMAD's stage names were not available in the pages fetched. A deeper pass on their docs sites is needed before treating the table cells marked "not stated" as true gaps in the competitors.
- Release dates for Spec Kit, OpenSpec and BMAD omitted the year on the releases pages. Only AI-DLC's release date is confirmed as 2026.
