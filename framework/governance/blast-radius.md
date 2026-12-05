---
scope: framework
status: approved
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Blast-radius assessment

This is the authoritative, provider-neutral policy for assessing blast radius. Workflow
contracts reference this policy instead of reproducing its assessment rules.

## Definition

Blast radius is an evidence-backed assessment of how much of the system could be affected
if the proposed change is wrong. It is an impact/exposure assessment: what surface is
touched and how far consequences could reach if the change misbehaves.

It is **not** a regression-probability estimate. Never state or imply a numeric or
percentage likelihood of failure (for example, "23% chance of regression"); no such number
is derivable from repository evidence and stating one would misrepresent confidence that
does not exist.

It is **not** a second risk taxonomy. `manifest.yaml -> risk.classification`
(`low | medium | high | critical`, `framework/schemas/task-manifest.schema.json`) remains
the single authoritative task risk classification. Blast radius is a structured **input**
into that classification, recorded at `risk.blast_radius` alongside it — never a
replacement, and never scored or reported independently of it.

## Assessment dimensions

Assess at least these dimensions, using evidence from the actual changed or intended
surface, not assumption:

- Changed code/modules and shared/core components
- Repositories and services touched
- API contracts, events, and queues
- Files/formats and data/schema/migrations
- Infrastructure and production configuration
- Integrations
- Authentication/authorization, permissions, and trust boundaries
- Sensitive data/privacy
- Financial/payment/balance logic
- Critical user/business flows
- Observability
- Containment and rollback complexity
- Required regression-test surface

A material **UNKNOWN** in any dimension must never silently resolve to `low`. Record it in
`risk.blast_radius.material_unknowns` and carry it into Clarification
(`framework/workflows/clarification.md`) for resolution before Plan confirms risk. Use the
highest applicable impact level across all assessed dimensions — one high-impact dimension
is enough to raise the overall classification, regardless of how narrow the other
dimensions are.

## Levels and behavior

Uses the existing `risk.classification` enum; no new values are introduced.

### Low

Typical signals: one repository, a narrow component, no breaking/public contract change, no
schema migration, no security-sensitive change, no production-infrastructure impact, no
financial/critical-path impact, easy rollback, focused testing sufficient.

Behavior: normal lifecycle; focused testing; independent review; Auto Mode may continue
where `governance/automatic-execution.md` permits.

### Medium

Typical signals: several related modules, a bounded internal contract change, a compatible
data change, limited integration/infrastructure impact, a broader but contained regression
surface, credible rollback.

Behavior: broader test coverage; explicit containment/rollback recorded in Plan; independent
review; Auto Mode may continue only if `governance/automatic-execution.md` allows it and the
task is bounded and recoverable.

### High

Typical signals: multiple repositories/services, a breaking/external contract, a
shared/core component, authentication/security, production infrastructure/network, a
meaningful migration, financial logic, a major critical user flow, coordinated/complex
rollback.

Behavior: explicit human Plan approval before Implementation; Auto Mode mandatory-pause
condition 3 in `governance/automatic-execution.md` (risk is high or critical) applies;
rollback/containment required; expanded test coverage; mandatory applicable specialist
reviewers per `governance/reviewer-routing.md` (`architecture-reviewer` and
`test-reviewer` always; `security-reviewer` when the surface is security-sensitive).

### Critical

Typical signals: a destructive or difficult-to-reverse production/data change, broad
trust/privilege expansion, organization-wide/shared-platform impact, core identity,
payments, tenancy, severe coordinated system-failure potential, no credible rollback.

Behavior: explicit human Plan approval; Auto Mode mandatory-pause condition 3 applies;
readiness validation (`framework/workers/readiness-validator.md`) must reject an inadequate
plan; strongest testing/review controls; human final authority is unchanged by this policy
and by no other guardrail is it weakened.

## Lifecycle ownership

- **Requirements** (`framework/workflows/requirements.md`): capture obvious impact signals
  and no-regression expectations only. Do not classify blast radius before repository
  analysis has run.
- **Analysis** (`framework/workflows/analysis.md`): first proper assessment. Discover
  affected surfaces, assess the dimensions above, and record the assessment — dimensions,
  reasons, material unknowns, and a recommended classification — in `analysis.md` (the
  phase's owned artifact). Analysis does not itself write `manifest.yaml -> risk`; that
  remains Plan-owned (see below), consistent with the existing risk-classification
  ownership. Trigger cross-repository or security analysis where applicable.
- **Clarification** (`framework/workflows/clarification.md`): resolve unknowns that could
  materially affect repositories, contracts, data, security, critical paths, or risk
  classification.
- **Plan** (`framework/workflows/plan.md`): the manifest's `risk.classification` and
  `risk.blast_radius` remain Plan-owned writes, as `risk` already is today. Plan confirms
  or revises Analysis's recommended classification and blast-radius assessment against
  anything Clarification resolved, and records containment, rollback, regression-test
  coverage, and required reviewers. High/critical work cannot bypass the human Plan gate.
- **Implementation** (`framework/workflows/implementation.md`): if the actual changed
  surface materially exceeds the approved plan's blast radius, stop — this is a material
  Plan deviation (the same mechanism `governance/automatic-execution.md` mandatory-pause
  condition 6 already names) and returns to Plan. Never downgrade risk to avoid a gate.
- **Testing** (`framework/workflows/testing.md`): map every planned affected dimension to
  regression evidence per `governance/automated-test-lifecycle.md`: focused for low,
  bounded related-flow for medium, and expanded cross-boundary evidence for high/critical.
  Material unavailable evidence for a high/critical dimension remains visible to Review.
  Never invent percentages or claim evidence that did not execute.
- **Review** (`framework/workflows/reviewer.md`): compare planned blast radius against actual
  blast radius. An understated or materially expanded scope is a review finding.
  Unplanned high/critical expansion blocks a normal completion verdict until the task is
  properly replanned.

## Relationship to reviewer routing

High/critical blast radius is one of the automatic-selection signals in
`governance/reviewer-routing.md` — it does not select reviewers itself; the routing
contract is the single authority for which reviewers run and when.
