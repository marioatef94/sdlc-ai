---
scope: framework
workflow: workspace-lifecycle
kind: router
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Workspace lifecycle command family

## Purpose

Expose the governed workspace lifecycle as one human-selected command family while preserving the established namespace-prefixed native entry points and their exact phase behavior.

## Invocation ownership

Human-invoked router only. A router invocation authorizes only its selected command. The selected Requirements workflow may receive `--mode auto` and then follows the authoritative task-local auto policy; the router itself never grants auto authorization.

## Usage

`/workspace-lifecycle <command> [command arguments]` (Codex `$workspace-lifecycle`). Valid commands are `config`, `workspace-knowledge`, `knowledge-approve`, `refresh-knowledge`, `requirements`, `analysis`, `clarification`, `plan`, `tasks`, `implementation`, `testing`, `reviewer`, and `approve`. Use `testing` for lifecycle Testing; `/test <type>` is standalone and is never routed here.

## Preconditions

The human must select exactly one valid command. Validate it before any discovery or mutation. Forward all remaining arguments unchanged to that command's catalog contract; that contract owns its own preconditions and argument validation.

## Dispatch

Resolve the selected command in `workflows/catalog.yaml` from the materialized runtime. Load only its declared contract and follow it as though its existing native entry point had been invoked. Do not load or execute an unselected workflow. The selected workflow owns context, guardrails, task state, artifacts, approvals, phase transition, auto continuation, and stop behavior. Do not use this router to invoke Goal, standalone Test, or maintenance commands.

## Artifact ownership

The router owns no artifacts or phase state. The selected workflow owns its existing artifacts and state according to its contract.

## Stop condition

Follow the selected workflow's stop and transition rules. In manual mode, stop after the selected phase. An explicitly authorized Requirements `--mode auto` may continue only under the lifecycle pause policy. Final human review remains mandatory.

## Failure behavior

Missing or unknown command stops before work with the valid command list. Selected-workflow errors retain that workflow's failure behavior; the router never treats them as success.
