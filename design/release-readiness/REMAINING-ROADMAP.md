# Remaining roadmap

| # | Item | Priority | Why open | Release impact | Next action | Human needed |
|---|---|---|---|---|---|---|
| 1 | Final executable-candidate CI | Done | `a7d8b22` passed Ubuntu, macOS, Windows, CodeQL, and dependency review | Closed | Preserve the green evidence | No |
| 2 | Windows verification incl. SEC-12 (`cmd.exe` shim) | Done | Full Windows suite and package smoke passed in run `46632559882` | Closed | Preserve the regression coverage | No |
| 3 | Claude Code native lifecycle | — | Done 2026-12-01 (see E2E S-43) | — | — | No |
| 4 | Decide PR #29 (Unified Routing) | P2 | Conflicts with D-079/D-091 | None if held | Close as superseded or port the read-only overview | **Yes** |
| 5 | Make repositories public, rename `sdlc-ai`; deploy docs to Cloudflare Workers | P1 for public launch | Ownership decisions; `npx wrangler@4 login` | Docs links 404 until public | `npm run deploy` in poimen-docs | **Yes** |
| 6 | npm: `npm login` (2FA) and publish the verified tarball | P1 for publishing | Account credentials | Cannot publish without | RELEASING.md "Publishing from a maintainer machine" | **Yes** |
| 7 | Cross-repository coordinated API + UI scenario (S-46) | P2 | Not required to close the identified release blockers | Multi-repo lifecycle is covered structurally and by component E2E, but one coordinated feature run remains unexecuted | Run as post-beta confidence work | No |
| 8 | Fresh-session junior walkthrough on the fixed docs | P2 | Budget | Docs improvements unconfirmed by a second walkthrough | Repeat EV-15 | No |
| 9 | Deterministic lifecycle gate (`poimen lifecycle check`) | P2 | Design work (ARC-01) | Governance remains advisory in agents | New decision entry + implementation | Decision |
| 10 | Adapter declaration drift test (ARC-02) | P2 | — | Silent drift | Add test | No |
| 11 | UX polish: wrap prose at width, keep custom picks after errors, live integration search, `FORCE_COLOR` | P3 | — | Cosmetic | Small PRs | No |
| 12 | Technology profiles beyond `aws-typescript-cdk` (React/Vite, Spring Boot) | P3 | Catalog has one draft | Fewer recommendations | Author profiles | No |
| 13 | Competitive gaps: named depth presets, `poimen doctor`, scriptable `setup --yes`, deferred-agent note in `agent list` | P2–P3 | See COMPETITIVE-ANALYSIS.md | Adoption | Prioritise in backlog | Decision |
| 14 | Docs "Known limitations" and "FAQ" sections | P3 | — | Discoverability | Add sections | No |
| 15 | Per-task locking for concurrent commands (ARC-03) | P3 | Rare | Low | Lock file | No |
| 16 | Residual medium/low review items | P2–P3 | The final two concrete items were fixed in 99e2aac; only documented architectural/UX debt remains | None blocks the beta | Track ARC/UX items above | No |
| 17 | Framework files differ per branch: a task branch created from a base without the latest `poimen upgrade` carries older workflows (found in S-54) | P2 | Framework files are tracked in the repository | Agents may follow older contracts on old bases | Warn in `task branch`/`status` when the branch's framework version is older than the installed CLI | No |
| 18 | Project policy to require terminal-only closure for teams that want it (D-093 trade-off) | P3 | Not requested yet | None by default | Add `lifecycle.closure_channel: terminal-only` | Decision |
