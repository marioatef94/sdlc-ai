# Shared testing engine

Lifecycle Testing (`workflows/testing.md`) and standalone testing (`workflows/standalone-test.md`) use the same capability and evidence rules, with separate orchestrators and state ownership.

1. Resolve the repository, policy, knowledge, technology profile, environment, and available test capabilities. A registered workspace source repository is an explicit read-only reference until a bounded execution scope is approved.
2. Select applicable techniques and native commands from those sources. Record why each was selected or excluded; `full` means broadest *applicable* coverage.
3. Apply guardrails and environment restrictions before execution. Never infer authorization for deployed or destructive activity.
4. Run bounded checks with `evidence-runner` where available. Capture command, result, duration if measured, and local raw evidence references. Keep browser, API, and native runner observations distinct.
5. Classify each scenario using `governance/evidence-policy.md`: EXECUTED-PASS, EXECUTED-FAIL, INSPECTED, PROPOSED, or UNAVAILABLE. A check without a runnable environment is UNAVAILABLE with its reason.
6. Validate normalized output before generating HTML. The two reports have separate titles and schemas. Standalone evidence never changes lifecycle completion; lifecycle reuse requires documented relevance, freshness, code/environment/scope match, and an explicit reference.
