---
scope: project
skill: <skill-id>
status: draft
owner_role: <owner-role>
version: 0.1.0
---

# Project skill contract: <skill-id>

## Purpose

<Why this tracked repository-owned skill exists.>

## Invocation ownership

Contextual by default. The active coding agent's native skill discovery decides when this
expertise is relevant, using the `description` below as the matching signal; this skill is
never itself eligible to start another workflow. Mark this skill explicit-only only when
the human request specifically requires human-only invocation, and only render that
restriction for an adapter whose documented mechanism actually supports disabling implicit
invocation (see `framework/adapters/capabilities.yaml`) — never assert an unverified
restriction as enforced.

## Inputs

<Human request and bounded input artifacts.>

## Required context

<Minimum project context loaded through the configured repository indexes.>

## Allowed reads

<Exact repository-owned paths and any read-only registered references.>

## Allowed writes

<Exact paths inside the active configured repository.>

## Prohibited actions

Write outside the active repository; modify framework catalogs; write local or
user-home state; write credentials; modify registered external repositories; deploy;
merge; start another workflow.

## Required role

<Role responsible for execution and review.>

## Validation

<Focused checks and honest evidence statuses required for completion.>

## Artifact ownership

This contract is authoritative. Generated native wrappers remain thin launchers and do
not duplicate project policy.

## Approval gate

Explicit human approval of the exact mutation plan is required. Use selectable `Yes`/`No`
options with Yes first, recommended, and selected by default; never require free-text input.

## Exit criteria

<Conditions that demonstrate the bounded project behavior is complete.>

## Stop condition

Stop after this project skill reports its work. Never start a lifecycle phase or another
workflow.

## Failure behavior

Stop without unapproved writes when scope, ownership, inputs, paths, adapter support, or
validation are unclear or invalid.
