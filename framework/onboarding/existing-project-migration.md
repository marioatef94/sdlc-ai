---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Existing-Project Migration

## Integration architecture migration

Legacy provider-keyed `integrations.connections`, `project.capabilities`, machine-local
`integrations`, `mcp_discovery`, capability-keyed bindings, and provider-specific task
requirements remain readable. New writes use logical connection instances, capability
preferences, per-connection/per-agent readiness, and phase `capability_context`.

The non-destructive migration composers are specified and tested but are not currently
reachable from the CLI. A future CLI journey must preview and confirm them before apply. The
currently reachable `migrate-legacy` action is narrower: it translates preserved
`mcp_discovery` observations into conservative readiness for already selected connections.
Neither path upgrades configured, pending, or uncertain evidence to verified. Credentials
and raw native configuration are never migrated, and legacy source records remain historical
evidence until a separately approved cleanup.

Planned, not currently implemented as one CLI journey: provider replacement is add → review
mapping → inspect per-agent readiness → preview impact → change project/per-agent preference
→ disable the old Poimen connection. Historical task evidence is immutable, and native agent
configuration is never removed.

Generic rules for onboarding a repo that already has a working Poimen baseline.
Migration is additive and idempotent. Project-specific migration records belong in the
adopting repo's `{{paths.project}}/migrations/`, never in the reusable framework.

## Preserve — never regenerate

- **Project knowledge**: `{{paths.project}}/knowledge/**` (verified or human-reviewed
  content is authoritative; reconcile, never overwrite).
- **Task history**: `{{paths.tasks}}/**` plus machine-local runtime/evidence under `{{paths.local}}/tasks/**`.
- **Existing AI coding agent behavior**: any already-materialized adapter files for
  enabled agents (native skills, subagents, settings).
- **Guardrails**: `{{paths.runtime}}/guardrails/**`, `{{paths.project}}/guardrails.md`, profile
  guardrails, and permission deny/allow rules.
- **MCP restrictions** and scoped integration permissions.
- **Existing lifecycle skills** — reconcile in place (e.g. add the lightweight
  preflight); do not rewrite working content.

## Add

- Onboarding documents: `{{paths.runtime}}/onboarding/**`.
- Adapter contract, catalog, and descriptors: `.poimen/adapters/**`.
- Onboarding state and `ai_agents` selection in `{{paths.project}}/project.yaml`.
- Local configuration: `{{paths.local}}/config.yaml` (gitignored, no credentials).
- Reconciliation of native workflows for already-enabled agents, per each agent's
  adapter descriptor. First-time materialization of a newly selected agent belongs to
  `poimen config --agent <agent-id>`, never to migration/init; missing materialization
  is reported and directed back to configuration.
- When a framework upgrade adds the optional Tasks workflow, normal configuration
  reconciliation adds the missing namespace-aware native Tasks entry point, runtime
  workflow/template/schema files, and catalog entry. Existing task history and valid
  user content remain untouched; drift in an existing generated file is reported rather
  than overwritten.

## Adding a second agent to an existing project

An agent stays **disabled** (`project.yaml` `ai_agents.<id>.enabled: false`) unless a
human explicitly selects it. Its descriptor may exist under `.poimen/adapters/<id>/`,
but no native files are generated until then.

Enabling an additional agent later (`poimen config --agent <agent-id>`) previews every
native file and managed-section change the adapter descriptor declares, and applies
them only after human approval.

## Migrating existing knowledge explicitly

New initialization uses `layout: repo-feature-oriented` and places detailed feature
knowledge directly at `knowledge/<category>/<feature-id>.md`; the configured repository is
already the service/project boundary. Existing flat and service-oriented layouts remain
readable and are never migrated implicitly. Any migration requires its own evidence-driven
artifact plan, selectable default-Yes write confirmation, deterministic validation, and human approval.

### Legacy flat-to-service migration history

Repos initialized before feature-oriented knowledge use the flat layout
(`knowledge/index.md` listing `architecture.md` / `domain.md` / `operations.md` /
`testing.md` directly). The flat layout remains **fully supported**: init preserves a
flat index verbatim and keeps reconciling the flat concern documents. Migration is a
deliberate, human-approved act — never performed silently by init or any workflow:

1. **Inventory** — list every flat document and its status; approved documents carry
   human-reviewed content that must survive verbatim.
2. **Establish structure** — a human names the services/domains (deterministic tooling
   never invents service boundaries) and the root index gains its `Services` entries;
   `knowledge/system/overview.md` and `system/architecture.md` take the system-wide
   content of the flat `architecture.md`.
3. **Redistribute by feature** — flat `domain.md` content moves into
   `services/<service>/business/<feature>.md` documents; `operations.md` and
   `testing.md` content moves into the matching `operations/` and `testing/` category
   documents; every migrated document gets feature-metadata frontmatter (feature,
   service, category, status, trust, owner, triggers, freshness, evidence). Statuses
   carry over — migration never upgrades draft to approved and never downgrades
   approved content.
4. **Re-index** — the root index switches to `Layout: feature-oriented`, service
   indexes list the migrated documents, and reference validation must pass (root →
   service → feature chain resolves; frontmatter complete).
5. **Retire the flat files** — only after a human confirms the migrated tree, the flat
   documents are removed in the same reviewed change; the history preserves them.
6. **Approve** — the migration lands as a reviewed change; `onboarding.knowledge_status`
   reflects the post-migration state honestly.

### Canonical regeneration policy

For a new full-scan replacement, contracts and data-model/access content move into
repo-local `contracts/` and `data/` feature documents, and the root index accounts for all six categories. Every
replacement is generated as `draft`; legacy `approved` metadata is not copied forward.
Run `poimen knowledge validate --json` before retiring legacy files, then run
`poimen knowledge validate --approval-ready --json` immediately before human approval and
again after status persistence. The semantic revision must remain stable across promotion.

## Idempotency

- Rerunning migration/init on a migrated project with no configuration change produces
  **zero file changes**.
- Reconciliation compares existing files against the descriptor and reports drift;
  fixes are previewed, not silently applied.
- Conflicts between repo state and framework expectations: preserve valid existing
  behavior, record the conflict, make the smallest safe correction.

## Routing migration (Unified Routing)

Upgrading Poimen never rewrites routing. The next `poimen route` shows **Migration
available** when existing model mappings or unrouted skills exist and offers **Review
migration** or **Continue with existing behavior**:

- existing `agents.<id>.model_mapping` entries are read as priority routes (Migrated) and
  persisted to `model_routing` only after review;
- installed skills without routing show **Needs Review** and keep on-demand behavior until
  a recommendation is accepted, customized, or set to Manual only;
- profiles, guardrails, and integration activation are preserved exactly.

Re-running `poimen route` after migration writes nothing. See
`{{paths.runtime}}/governance/routing.md`.
