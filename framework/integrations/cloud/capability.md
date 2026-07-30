---
scope: framework
capability: cloud
status: draft
owner_role: engineering-governance-owner
load: skill
---

# Capability: cloud

## Purpose

**The Poimen cloud integration capability is read-only runtime evidence.**

Give the testing phase access to runtime evidence — logs, metrics, execution state,
resource configuration — without binding Poimen to any cloud vendor, and without ever
letting agents mutate cloud state. Deployment, mutation, resource invocation, and
secret retrieval are outside this capability entirely; no project policy can enable
them through it. A separate deployment capability may be proposed in the future — it
does not exist.

## Neutral operations

May (when enabled and approved): read logs · read metrics · read workflow/execution
state · read queue metrics · read resource configuration.

Must not: invoke resources · mutate resources · deploy · read secret values · access
environments outside the project's environment policy.

## Normalized output (required)

Curated evidence per query: `environment · resource · time window · decisive
observations · raw-evidence path (local)`. Raw output goes to
`.poimen-local/tasks/<task-id>/raw/`, never committed.

## Read boundaries & approvals

Per `project.yaml → capabilities.cloud`, which must specify: the enabled environments
(environment policy), read restrictions per operation category, approval rules, and
credential boundaries. The project's environment policy is absolute — environments
outside it are never accessed. Baseline when unspecified: every read category is
approval-required per task. Mutation, invocation, deployment, and secret retrieval are
prohibited unconditionally — they are not configurable states of this capability.

## Fallback behavior

Without credentials or approval: classify affected scenarios `AUTOMATABLE_WITH_SETUP` or
`HUMAN_ONLY` in the testing artifact; never fake cloud evidence.

## Context-loading policy

Cloud evidence is collected by an isolated subagent; the parent receives the three-field
result plus the curated artifact section.

## Security & error behavior

Log content may contain PII — quote the minimum needed. On access errors, record and
reclassify the scenario; never retry with elevated credentials.
