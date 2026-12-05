---
scope: technology-profile
profile: aws-typescript-cdk
status: draft
owner_role: senior-cdk-engineer
version: 0.1.0
load: skill
---

# Profile: aws-typescript-cdk — Verification Guidance

Reusable verification ladder for CDK/TypeScript services. Project-specific commands and
current coverage reality live in the project's testing knowledge (canonical
repo-local layout: `knowledge/testing/<feature-id>.md`; legacy service-oriented layout:
`knowledge/services/<service>/testing/**`; legacy flat layout:
`knowledge/testing.md`).

| Check | When | Notes |
|---|---|---|
| Build/type check (`tsc`) | Every code change | Minimum bar for any phase exit with code |
| Unit tests | Every runtime-logic change | Test at the service/use-case seam with the repo's mocking infra; business-scenario naming |
| `cdk synth` | Every `lib/**` change | State which environment; some environments synth offline via cached context, others need credentials |
| `cdk diff` | When credentials permit | Against a deployed environment; classify as setup-required evidence when credentials are absent — never fake a diff |
| CDK assertions (`Template.fromStack`) | New/changed risky resources (IAM, queues, schedules) | Preferred deterministic evidence over prose claims |
| Lambda handler tests | Handler wiring changes | Keep handlers thin enough that these stay small |
| Event contract tests | EventBridge payload/detail-type changes | Producer and consumer expectations verified together |
| Queue & retry tests | Consumer changes | At-least-once delivery: duplicate-message and retry scenarios; DLQ behavior where present |
| Step Functions validation | State-machine changes | Per-state failure/retry behavior stated; execution tests only in approved non-production environments |

Rules:
- Never invoke deployed resources as "tests" without explicit human approval and a
  non-production target.
- Money- or shared-data-touching logic additionally requires negative, retry, and
  idempotency scenarios (see the project's risk documentation).
