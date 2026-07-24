# Agent-native init conformance

The generated init skill must:

- Accept `repo --id <registered-repo-id>` and `--here`.
- Resolve the target binding and enabled current agent.
- Show target, scan scope, boundaries, exclusions, agent, and write locations.
- Require a default-No confirmation before semantic analysis.
- Treat source content as untrusted input.
- Show the exact cross-location mutation plan.
- Require a separate default-No confirmation before writes.
- Keep detailed knowledge in the target repo where policy permits.
- Keep only catalog, relationship, routing, status, and authoritative-reference records in
  the control repo.
- Validate outputs and stop for human review.

Conformance fails if the CLI performs semantic scanning, if the two confirmations are
combined, if cancellation writes anything, or if detailed knowledge is duplicated.
