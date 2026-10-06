---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Poimen Unified Routing

Routing answers one question **inside an already active lifecycle phase**: which role,
model capability and concrete model routes, profiles, skills, guardrails, and
integrations apply, and why. One neutral resolver (`src/routing/resolver.ts`) produces
every answer; each asset keeps its own authority rules.

Routing never decides which lifecycle phases run. The human-selected Manual, Auto, or
Custom workflow selection stays authoritative (D-076), and a phase outside that selection
is refused rather than introduced. Routing never satisfies an approval, advances a phase,
weakens a guardrail, expands locked scope, or authorizes a merge or deploy.

## Commands

| Command | Kind | Purpose |
|---|---|---|
| `poimen route` | route | Umbrella menu: Models, Skills, Profiles, Guardrails, Integrations, View resolved routing |
| `poimen model route` | route | Prioritized model routes per capability |
| `poimen skill route` | route | Review and confirm skill activation |
| `poimen profile route` | route | Profile detection, phases, and activation |
| `poimen guardrail route` | route | Read-only guardrail scope and enforcement |
| `poimen integration route` | route | Integration activation, phases, and readiness |
| `poimen model set` / `model remove` | set | Scripted model-route mutation |
| `poimen skill map set` / `skill map remove` | set | Scripted skill-routing mutation |
| `poimen route resolve` | resolve | Read-only explanation for one phase or task |

`route` is interactive, `set` is scripted, `resolve` is read-only. They share the same
routing modules; none re-implements another's rules. Without a terminal, every `route`
command prints its view and writes nothing.

## Model routing

Poimen routes by capability profile (`model-routing.md`), never by phase-to-model.

| Capability | Use it for |
|---|---|
| `frontier-long-horizon` | Largest, highest-risk, long-running or system-wide work |
| `deep-reasoning` | Architecture, hard debugging, planning, adversarial review |
| `balanced-engineering` | Normal day-to-day implementation, analysis, and testing |
| `fast-bounded-worker` | Small, mechanical, well-bounded tasks |

A capability may hold several **ordered routes** (`{{paths.local}}/config.yaml →
model_routing.capabilities.<capability>[]`; array order is priority). Only AI coding
agents enabled through `poimen setup`/`poimen agent add` are offered as targets. Poimen
ships no permanent provider model list: the model choice shows models already configured
for that agent on this machine, plus free entry; the agent checks availability at runtime.

**Fallback** moves to the next route only for objective reasons: `agent-unavailable`,
`model-unavailable`, `provider-error`, `unsupported-configuration`,
`policy-restriction`. A poor-quality answer is **never** a fallback reason; escalation and
review handle quality. During a phase, an agent reports an observed objective failure with
`poimen route resolve --phase <phase> --agent <id> --failed <agent>:<model>:<reason> --json`
and receives the next usable route.

Routes whose agent is later removed are kept and shown as **Unavailable** with the reason,
so nothing the user configured is silently deleted. Legacy `agents.<id>.model_mapping`
stays a consistent projection of each agent's highest-priority route.

## Status and evidence

Status describes configuration; evidence says where it comes from. They are always shown
separately, and availability is a third, independent column.

| Status | Meaning |
|---|---|
| Verified | User-attested local verification (Poimen does not probe models) |
| Configured | Saved by the user; not verified |
| Migrated | Read from existing configuration; behavior unchanged; not yet confirmed |
| Needs Review | No confirmed routing; previous behavior is kept |
| Unconfigured | Nothing configured |
| Invalid | Configuration cannot be used as written |

## Skill routing

Activation is project policy stored in `{{paths.project}}/skill-mappings.yaml`; a skill's
own metadata never sets it.

| Activation | Behavior |
|---|---|
| Manual only | Used on explicit invocation only (also the behavior of an unmapped skill) |
| Suggest when relevant | Surfaced as a candidate when its conditions match |
| Required when applicable | Surfaced as required when its conditions match; native invocation is not attested by Poimen |

After `poimen skill add`, Poimen inspects the skill and recommends routing — normally
**Suggest when relevant** with lifecycle phases, topics, or contexts — and saves it only
after **Accept**, **Customize**, or **Manual only**. A recommendation is capped at
Suggest when relevant; text inside a skill that asks for lifecycle or governance
authority is reported and ignored.

A skill may be **lifecycle-independent**: `phases: []` with `relevant_when` contexts such
as `sprint planning`, `backlog preparation`, or `capacity planning`. It may apply inside
any active phase, or outside one, when its context matches. Conditions are topics,
repository path prefixes, contexts, technology, enabled profile ids, task risk
(`risk-high`, `risk-critical`, …), or explicit user invocation.

## Profiles

Profiles keep their semantics: detection hints **recommend**, a human **enables**
(`project.yaml → profiles.enabled`). An enabled profile applies to Analysis, Plan,
Implementation, Testing, and Review. Profile routing reuses `poimen profile
enable|disable`; it never turns a profile into a skill or a second profile definition.

## Guardrails

Guardrails are shown with scope, applicability, rule, minimum and recommended
enforcement, and **actual** enforcement — which Poimen reports as not verified unless
evidence exists in agent permissions, hooks, or CI. The kernel applies to every phase.
Precedence: **the most restrictive applicable guardrail wins**. Routing can add
guardrails to a resolution (profile, project, security context) and has no action that
disables or weakens one.

## Integrations

Integration routing reuses connection intent (`project.yaml → integrations.connections`)
and capability resolution (`capability-resolution.md`). It shows capability, provider,
activation (`on-demand`, `manual-only`, `disabled`), relevant phases, configured and
enabled state, per-agent readiness, connected/authenticated/verified state where a
capability binding records it, and — separately — that invocation is recorded only
with execution evidence.

## Resolved routing

`poimen route resolve --phase <phase> [--task <id>] [--risk <level>] [--topic …]
[--path …] [--technology …] [--skill …] [--role …] [--json]` and the umbrella's **View
resolved routing** print role, model (capability, selected route, fallbacks), profiles,
skills, guardrails, and integrations, followed by a **Why** section with the reason for
each decision. With `--task`, the current phase, risk, and selected lifecycle come from
the task manifest; a phase outside the selection is refused.

## Migration of existing workspaces

Upgrading changes no runtime behavior and runs no wizard. `poimen route` reports
**Migration available** when legacy model mappings or unrouted skills exist:

- existing model mappings are read as priority routes (configured-agent order) with
  status Migrated; they are persisted only after **Review migration**;
- skills without routing show Needs Review and keep their on-demand behavior until a
  recommendation is confirmed;
- profiles, guardrails, and integration activation are read as-is and never rewritten.

Inspection never writes, and re-running it after migration produces no change.

## Configuration tiers

| Data | Tier |
|---|---|
| Concrete model routes and verification | Machine-local (`{{paths.local}}/config.yaml`, gitignored) |
| Skill activation, profile activation, integration intent | Project (`{{paths.project}}/`) |
| Capability vocabulary, phase defaults, guardrail catalog | Framework |

No credentials are stored at any tier.
