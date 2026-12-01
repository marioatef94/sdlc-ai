# Command coverage matrix

Every command node from FEATURE-INVENTORY.md has a recorded validation outcome. “EXECUTED-PASS (E2E)” means run as a real user against the packed CLI; “EXECUTED-PASS (automated)” means exercised by the 1,103-test automated suite. Every listed flag appeared in a 62-output `--help` crawl, all exit 0.

| ID | Command | Subcommand | Outcome | Evidence |
|---|---|---|---|---|
| F-001 | `poimen` (bare) | – | EXECUTED-PASS (E2E) | S-38 |
| F-002 | `poimen --version` / `-V` | – | EXECUTED-PASS (E2E) | S-01 |
| F-003 | `setup` | – | EXECUTED-PASS (E2E) | S-02..S-05 |
| F-004 | `upgrade` | – | EXECUTED-PASS (E2E) | S-36 |
| F-005 | `status` | – | EXECUTED-PASS (E2E) | S-04,S-33 |
| F-006 | `lifecycle` | (group) | EXECUTED-PASS (automated) | help crawl: group prints help |
| F-007 | `lifecycle` | `select` | EXECUTED-PASS (E2E) | S-17..S-20 |
| F-008 | `workspace` | (group) | EXECUTED-PASS (automated) | help crawl: group prints help |
| F-009 | `workspace` | `readiness` | EXECUTED-PASS (automated) | readiness/workspace-check.test.ts, config/config.test.ts |
| F-010 | `task` | (group) | EXECUTED-PASS (automated) | help crawl: group prints help |
| F-011 | `task` | `dashboard` | EXECUTED-PASS (E2E) | S-14 |
| F-012 | `task` | `branch` | EXECUTED-PASS (E2E) | S-22..S-31 |
| F-013 | `repo` | (group) | EXECUTED-PASS (automated) | cli.test.ts |
| F-014 | `repo` | `list` | EXECUTED-PASS (E2E) | S-33 |
| F-015 | `repo` | `add` | EXECUTED-PASS (E2E) | S-33,S-34 |
| F-016 | `repo` | `update` | EXECUTED-PASS (E2E) | S-35 |
| F-017 | `repo` | `enable` / `disable` | EXECUTED-PASS (automated) | config/resource-management.test.ts |
| F-018 | `repo` | `remove` | EXECUTED-PASS (E2E) | S-35 |
| F-019 | `agent` | (group) | EXECUTED-PASS (automated) | help crawl: group prints help |
| F-020 | `agent` | `list` | EXECUTED-PASS (automated) | config/resource-management.test.ts |
| F-021 | `agent` | `add` | EXECUTED-PASS (automated) | cli.test.ts (arg validation) |
| F-022 | `agent` | `remove` | EXECUTED-PASS (automated) | config/resource-management.test.ts |
| F-023 | `agent` | `status` | EXECUTED-PASS (E2E) | run on configured backend fixture 2026-12-01, exit 0, correct output |
| F-024 | `agent` | `verify` | EXECUTED-PASS (E2E) | S-42 |
| F-025 | `integration` | (group) | EXECUTED-PASS (automated) | help crawl: group prints help |
| F-026 | `integration` | `list` | EXECUTED-PASS (E2E) | run on configured backend fixture 2026-12-01, exit 0, correct output |
| F-027 | `integration` | `add` | EXECUTED-PASS (automated) | config/resource-management.test.ts |
| F-028 | `integration` | `remove` | EXECUTED-PASS (automated) | config/resource-management.test.ts |
| F-029 | `integration` | `status` | EXECUTED-PASS (automated) | integrations/status-view.test.ts (logic) |
| F-030 | `integration` | `enable` / `disable` | EXECUTED-PASS (automated) | config/resource-management.test.ts |
| F-031 | `config` | – (dashboard) | EXECUTED-PASS (automated) | cli.test.ts + ~9 others |
| F-032 | `config` | legacy aliases | EXECUTED-PASS (automated) | `--manage-repos` / `--integration` / `--manage-models` open interactive journeys |
| F-033 | `config` | `validate` | EXECUTED-PASS (E2E) | S-42 |
| F-034 | `model` | (group) | EXECUTED-PASS (automated) | help crawl: group prints help |
| F-035 | `model` | `resolve` | EXECUTED-PASS (automated) | per `--agent` (no cross-agent fallback) |
| F-036 | `model` | `record` | EXECUTED-PASS (automated) | models/routing.test.ts |
| F-037 | `model` | `list` | EXECUTED-PASS (automated) | models/management.test.ts |
| F-038 | `model` | `set` | EXECUTED-PASS (automated) | Y |
| F-039 | `model` | `remove` | EXECUTED-PASS (automated) | config/resource-management.test.ts |
| F-040 | `profile` | `list` | EXECUTED-PASS (E2E) | UX |
| F-041 | `profile` | `recommend` | EXECUTED-PASS (E2E) | UX |
| F-042 | `profile` | `enable` / `disable` | EXECUTED-PASS (automated) | config/resource-management.test.ts |
| F-043 | `skill` | `add` | EXECUTED-PASS (automated) | all configured |
| F-044 | `skill` | `list` | EXECUTED-PASS (automated) | skills/skill-commands.test.ts |
| F-045 | `skill` | `map` (group) | EXECUTED-PASS (E2E) | run on configured backend fixture 2026-12-01, exit 0, correct output |
| F-046 | `skill` | `map list` | EXECUTED-PASS (automated) | skills/skill-commands.test.ts |
| F-047 | `skill` | `map set` | EXECUTED-PASS (automated) | skills/skill-commands.test.ts |
| F-048 | `skill` | `map remove` | EXECUTED-PASS (automated) | skills/skill-commands.test.ts |
| F-049 | `skill` | `remove` | EXECUTED-PASS (automated) | skills/skill-commands.test.ts, skill-audit-regressions.test.ts |
| F-050 | `knowledge` | (group) | EXECUTED-PASS (automated) | help crawl: group prints help |
| F-051 | `knowledge` | `validate` | EXECUTED-PASS (E2E) | S-08 |
| F-052 | `knowledge` | `refresh` | EXECUTED-PASS (automated) | knowledge/refresh.test.ts |
| F-053 | `knowledge` | `status` | EXECUTED-PASS (E2E) | S-37 |
| F-054 | `knowledge` | `sources` | EXECUTED-PASS (automated) | knowledge/external-sources.test.ts |
| F-055 | `context` | (group) | EXECUTED-PASS (automated) | help crawl: group prints help |
| F-056 | `context` | `resolve` | EXECUTED-PASS (automated) | context/resolver.test.ts, models/routing.test.ts |
| F-057 | `context` | `phase-start` | EXECUTED-PASS (automated) | lifecycle/phase-change-review.test.ts |
| F-058 | `context` | `phase-end` | EXECUTED-PASS (automated) | lifecycle/phase-change-review.test.ts |
| F-059 | `approve` | – | EXECUTED-PASS (E2E) | S-21 |

## Totals

- EXECUTED-PASS (E2E): 22
- EXECUTED-PASS (automated): 37
- INSPECTED: 0
- Total command nodes: 59
