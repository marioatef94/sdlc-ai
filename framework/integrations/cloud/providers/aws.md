---
scope: framework
capability: cloud
provider: aws
status: draft
owner_role: engineering-governance-owner
load: skill
---

# Provider: aws (cloud)

Maps the cloud capability onto AWS. The project configuration or agent adapter selects
the transport: CLI with restricted credentials, MCP, or API.

## Operation mapping (read)

When enabled and approved per the project's environment policy and permissions:

| Capability operation | AWS mapping |
|---|---|
| Read logs | CloudWatch Logs (`logs filter-log-events`, `logs tail`) |
| Read metrics | CloudWatch Metrics (`cloudwatch get-metric-statistics`) |
| Read workflow state | Step Functions (`stepfunctions list-executions`, `describe-execution`, `get-execution-history`) |
| Read queue metrics | SQS attributes (`sqs get-queue-attributes` — depth, in-flight) |
| Read resource configuration | Describe-level calls (Lambda configuration, EventBridge rules, state machines, CloudFormation stack description) |

## Boundaries

- Environments, read restrictions, approval rules, and credential boundaries come
  from the project configuration (`.poimen-project/project.yaml`,
  `.poimen-project/guardrails.md`) — never from this provider.
- No access to environments outside the project's environment policy.
- No invocation, mutation, or deployment — the parent cloud capability is read-only
  runtime evidence, and a provider mapping never weakens its parent capability. Project
  policy cannot enable these operations through this capability (PG-012 governs
  deployment generally; any future deployment support would be a separate capability).
- No secret-value retrieval (PG-007); secrets are referenced by name/ARN only.

## Notes

- Read access should use a scoped read-only IAM role per environment; until such a role
  exists, cloud evidence scenarios are classified `AUTOMATABLE_WITH_SETUP`.
- Log content may contain application data/PII — quote the minimum needed (per the
  capability's security rules).
