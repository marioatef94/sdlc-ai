---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Poimen Guardrails — Core

<!-- Naming note: this prose document (core.md) is the guardrail GOVERNANCE
     authority — precedence, enforcement taxonomy, selection model, exceptions.
     The FILE core.yaml is the Core Guardrail Kernel: the machine-readable
     kernel category of the catalog. They are different things that share the
     word "core" deliberately: this document defines the rules of the system;
     core.yaml holds the rules no selection may drop. -->

## Purpose

Guardrails are the controls that keep AI-assisted work safe: they bound what agents may
do, how externally-sourced content is treated, and where human authority is absolute.
The universal registry is **categorized**: `catalog.yaml` is the index; canonical rule
bodies live in reusable category files (`core.yaml` — the kernel — plus
`requirements-and-scope.yaml`, `architecture-and-planning.yaml`,
`implementation-and-operations.yaml`, `testing-evidence-and-review.yaml`,
`integrations-and-security.yaml`). Technology rules live in each profile's
`guardrails.md`; project rules in `{{paths.project}}/guardrails.md`.

## Categories and the Core Guardrail Kernel

Categories are reusable **concerns**, not lifecycle phases: a category applies to an
execution whenever its concern is touched, regardless of which phase is running.

The **Core Guardrail Kernel** (`core.yaml`, `kernel: true`) holds the rules that
protect human authority, safety, scope, evidence integrity, and mandatory governance.
The kernel is included in every Effective Guardrail Set unconditionally — no context
mode (including cost-optimized), phase, risk level, selection decision, or worker
envelope may exclude a kernel rule.

## The Effective Guardrail Set

Every explicit lifecycle execution produces an **Effective Guardrail Set** — the
resolved rules in force for that execution, selected from phase, task state, risk,
operation, profiles, integrations, environment, and project rules (never phase
alone). Selection is specified in `selection.md`; runtime expansion and worker
delivery in `injection.md`. Tasks persist **references** (categories, rule ids,
reasons, conflicts, exceptions, catalog version/hash), never copied rule bodies.

## Precedence

**The most restrictive applicable guardrail wins.** Project and profile guardrails may
tighten core guardrails; they must never silently weaken them. A conflict between layers
is reported to the human, never resolved silently.

## Enforcement classifications

| Classification | Meaning |
|---|---|
| ADVISORY | Written rule; the agent is expected to comply; no mechanism blocks violation |
| PERMISSION_ENFORCED | Blocked by the AI coding agent's permission rules (e.g. tool deny lists) |
| HOOK_ENFORCED | Blocked by an AI coding agent hook that inspects the action before execution |
| CI_ENFORCED | Blocked by a CI check before merge/deploy |
| PLATFORM_ENFORCED | Blocked by the platform itself (branch protection, IAM, pipeline approvals) |
| HUMAN_GATED | Requires explicit human approval to proceed |
| DEFERRED | Agreed control that is not yet implemented; documented as a gap |

## Rule vs enforcement — four distinct things

Every universal guardrail separates four layers; never conflate them:

1. **Universal rule** — the intent, stated in `catalog.yaml` under `rule`. It is
   provider-, agent-, and project-neutral.
2. **Minimum expected enforcement** (`minimum_enforcement`) — the weakest enforcement an
   adopting project must provide for the rule to count as adopted.
3. **Recommended enforcement** (`recommended_enforcement`) — the enforcement the
   framework recommends where the AI coding agent/platform supports it.
4. **Actual implementation** — what is really active for a given project. This is
   **never recorded in the universal catalog**. It lives in the agent's native configuration
   (e.g. permission rules, hooks), in `{{paths.project}}/guardrails.md`, and in CI/platform
   configuration.

Never describe an ADVISORY or DEFERRED control as enforced. Partial enforcement
(e.g. prefix-matched command denies) is documented as partial — in the project or
agent-adapter layer where it actually exists.

## Exceptions

- Only a human may grant an exception, explicitly, per task; record it in the task
  manifest and the affected artifact.
- Exceptions never apply to: human review finality, evidence integrity, secret exposure,
  production access.

## Human authority

Manual mode keeps human approval at requirements, scope, plan, and review gates. Eligible
auto mode may record requirements, scope, and plan as auditable `not-required` decisions
under `governance/automatic-execution.md`; every pause-required decision and final human
review remain human-only. AI approval — including a clean independent review — never
substitutes for human approval.
