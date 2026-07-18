---
scope: technology-profile
profile: aws-typescript-cdk
status: draft
owner_role: senior-cdk-engineer
version: 0.1.0
load: skill
---

# Profile: aws-typescript-cdk — Engineering Standards

Reusable standards for AWS TypeScript CDK service repositories. Repository-specific facts
and existing debt live in each project's knowledge base, **not** here.

## TypeScript

- Respect the repository's `tsconfig` strictness; never loosen compiler options to make
  code compile. `tsc` must pass before any phase exit that includes code.
- No `any` escapes or `@ts-ignore`/`@ts-expect-error` in new code without a recorded
  justification.

## Construct discipline (infrastructure as code)

- Reuse the repository's standard constructs and factories for common resources
  (functions, queues, rules) instead of raw constructs; follow existing
  naming/prefixing and tagging conventions.
- Configuration is code: per-environment values belong in the environment configuration
  modules, never hardcoded in constructs.
- Never edit synthesized output (`cdk.out`) or cached context to force a result.

## Lambda conventions

- Keep handlers thin; business logic lives in testable layers below the handler.
- Declare timeouts/memory deliberately; a queue consumer's visibility timeout must
  exceed its handler timeout.
- Environment variables are the interface between infra and runtime — document new ones.

## Environment separation

- Nothing may hardcode one environment's account/VPC/resource IDs outside the
  environment configuration.
- Agents never hold production or staging credentials; QA access follows the project's
  capability configuration.

## Reliability expectations for new work

- **Idempotency**: batch jobs and message consumers tolerate replays (at-least-once
  delivery); multi-statement DB writes use transactions or upserts.
- **Observability**: new Lambdas/state machines log enough to trace a failure
  (correlation IDs where the repo has them); log retention set explicitly; state how a
  failure of the new flow would be noticed.
- **Rollback**: every plan for behavior-affecting infrastructure names its rollback path
  (flag, revert+redeploy, or disable rule) before approval.
