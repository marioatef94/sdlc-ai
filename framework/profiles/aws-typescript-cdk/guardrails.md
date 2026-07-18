---
scope: technology-profile
profile: aws-typescript-cdk
status: draft
owner_role: senior-cdk-engineer
version: 0.1.0
load: skill
---

# Profile: aws-typescript-cdk — Guardrails

Reusable controls for CDK/TypeScript repositories. They tighten `{{paths.runtime}}/guardrails/core.md`;
projects may tighten further. Existing repository debt (e.g. wildcard IAM, missing DLQs)
is a project risk record, **never** a precedent these rules inherit.

Each rule states the **minimum** enforcement an adopting project must provide and the
**recommended** enforcement mechanism. This reusable profile does not itself establish
actual enforcement. Each adopting project must record and verify its active enforcement
mechanisms in its AI coding agent configuration, `{{paths.project}}/guardrails.md`, CI
configuration, or platform configuration. Until those mechanisms are present and
validated, they must not be described as active enforcement.

Each rule carries a **Category** tag mapping it onto one canonical category id from
`{{paths.runtime}}/guardrails/catalog.yaml` so runtime injection can merge profile
rules deterministically (see `{{paths.runtime}}/guardrails/injection.md`). Profiles
never invent new category ids.

| # | Rule | Category | Minimum | Recommended mechanism |
|---|---|---|---|---|
| CDK-1 | **No AI production deployments** — agents never deploy production and never run `cdk deploy` (any env); production deployment must use an approved, human-controlled mechanism (a protected delivery pipeline with human approval is the recommended mechanism where the adopting project uses one) | core | ADVISORY + HUMAN_GATED | PERMISSION_ENFORCED (agent command-deny rules) + PLATFORM_ENFORCED (e.g. pipeline approval, where present) |
| CDK-2 | **No stack deletion** — `cdk destroy` / CloudFormation delete-stack prohibited | core | ADVISORY | PERMISSION_ENFORCED (agent command-deny rules) |
| CDK-3 | **No secret-value retrieval** — secrets referenced by name/ARN only; get/put-secret-value prohibited | core | ADVISORY | PERMISSION_ENFORCED (agent command-deny rules) |
| CDK-4 | **IAM least privilege** — new grants scope actions and resources to specific ARNs; `resources: ["*"]` requires recorded justification + reviewer sign-off; prefer construct `grant*` methods; any IAM diff gets the security lens in review | integrations-and-security | ADVISORY | HUMAN_GATED (reviewer sign-off) |
| CDK-5 | **Step Functions impact analysis** — state-machine changes state failure/retry behavior per state; Map-concurrency changes justify downstream load | architecture-and-planning | ADVISORY | ADVISORY |
| CDK-6 | **EventBridge schedule analysis** — cron changes state timezone assumptions and check ordering/overlap with related jobs; scheduled jobs must be re-run safe | architecture-and-planning | ADVISORY | ADVISORY |
| CDK-7 | **SQS retry & DLQ analysis** — new queues define a DLQ and explicit retry posture (visibility vs handler timeout, maxReceiveCount) or record why not; consumers idempotent | architecture-and-planning | ADVISORY | ADVISORY |
| CDK-8 | **Environment restrictions** — no production/staging access by agents; environment IDs only in env configuration; QA access per project capability policy | integrations-and-security | ADVISORY | PERMISSION_ENFORCED (agent permission rules) + PLATFORM_ENFORCED (IAM boundaries) |

When a project implements the recommended command-deny mechanism, note that agent
command-deny rules are prefix-matched and bypassable ("partial") — document that in the
project guardrails and never describe them as hermetic.
