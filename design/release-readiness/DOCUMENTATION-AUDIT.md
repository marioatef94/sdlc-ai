# Documentation audit

Repositories: `poimen-docs` (single-page site, `site/index.html` + `site/data/poimen-docs.json`) and
this repository's README, CHANGELOG, RELEASING, SECURITY, CONTRIBUTING.

## Method

1. Static checks: links, anchors, IDs, alt text, privacy and legacy references, credential patterns.
2. Browser checks with Playwright (see UI-UX-AUDIT.md).
3. Docs-versus-CLI sync test (`POIMEN_CLI_ROOT=… node --test tests/cli-sync.test.mjs`): 8/8 pass.
4. **Junior-engineer walkthrough**: a fresh Claude Sonnet 5.5 agent given only the docs text and a clean
   Vite/Redux repository, using Codex as its coding agent. It reached all five goals (install, configure,
   status, knowledge, first task to the Requirements gate), two only after blockers, and recorded 20
   friction points. Summary in `~/poimen-e2e/junior1/REPORT.md` (machine-local).

## Findings and resolution

| ID | Finding | Resolution |
|---|---|---|
| DOC-01 | No prerequisites (Node version, Git, a signed-in agent) | Added (PR #15 also states Node ≥ 22.13, matching `engines`) |
| DOC-02 | Scan mode documented as both "required, no default" and "defaults to full" | Unified: optional, defaults to `full` (matches workflow) |
| DOC-03 | Non-interactive configuration undocumented; `config` described as read-only only | Documented `config --agent … --repo-id … --dry-run/--yes` |
| DOC-04 | Draft knowledge "does not block Requirements" without saying it must be recorded first | Clarified, with `poimen knowledge validate` as the fix path |
| DOC-05 | No guidance to commit setup files before the first task | Added |
| DOC-06 | No "where does my task live / what next / how do I finish" | Added (task folder, manual vs auto, dashboard, `poimen approve`) |
| DOC-07 | Codex sandbox blocks `.git` writes for task branches | Documented with the minimal `writable_roots` setting |
| DOC-08 | Discard backup description outdated | Documents combined, staged and unstaged patches and how to restore |
| DOC-09 | Install project dependencies before knowledge init | Tip added |
| DOC-10 | CSP console error, horizontal drift | Fixed |
| DOC-11 | Install card says "public source" and links a private repository (404 anonymously) | **Human decision**: true only once repositories are public |
| DOC-12 | Public URLs and package metadata use the old repository name `sdlc-ai` | **Human decision**: rename the GitHub repository (e.g. `poimen-cli`) before launch |
| DOC-13 | Pages deployment fails (private repository on the free plan) | **Human decision**: make `poimen-docs` public or upgrade the plan |
| DOC-14 | Re-run of the junior walkthrough on the fixed docs | Not repeated in a fresh session (budget); recommended before launch |

The recommended 20-section structure in the release brief is largely present as sections of the
single page (overview, problems, install, quick start, first task, agents, workflows, modes, custom
workflows, workspaces, model routing, skills/MCP/integrations, command reference, security, troubleshooting,
upgrades, configuration, vocabulary). Missing as dedicated sections: "Known limitations" and "FAQ"
(content exists in RELEASE-READINESS.md and REMAINING-ROADMAP.md; see roadmap).
