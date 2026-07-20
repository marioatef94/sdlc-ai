# Poimen Pilot Validation Runbook

This runbook separates repository evidence from product-runtime evidence. Record each result as `EXECUTED-PASS`, `EXECUTED-FAIL`, `INSPECTED`, `PROPOSED`, or `UNAVAILABLE`; never infer one class of evidence from another.

## Automated repository validation

- [ ] On Node.js 22 or newer, run `npm ci`.
- [ ] Run `npm run build`.
- [ ] Run `npm test` and record totals and OS.
- [ ] Run focused filesystem retry/rollback tests repeatedly on Windows.
- [ ] Record remote GitHub Actions separately from local execution.

## Packed-package validation

- [ ] Run `npm run test:package`.
- [ ] Confirm the tarball contains `dist/**`, `framework/**`, and `package.json`.
- [ ] Confirm an offline isolated install can run `poimen --version` and `poimen --help`.
- [ ] Confirm `config --agent claude-code --dry-run` runs from a separate empty repository and leaves it byte-for-byte unchanged.
- [ ] Confirm temporary projects and the tarball are removed.

## Clean target repository

- [ ] Create a disposable, empty Git repository outside the package checkout.
- [ ] Run `poimen config --agent <agent> --dry-run`; confirm zero writes.
- [ ] Run `poimen config --agent <agent> --yes`, inspect all three generated directory tiers, then run `poimen init --yes`.
- [ ] Repeat config/init to verify idempotency.
- [ ] Attempt a different namespace and verify namespace locking rejects it without partial writes.
- [ ] Inspect adapter-native outputs against the adapter descriptor. Materialization alone is not runtime validation.

## Claude Code checklist

- [ ] Materialize the `claude-code` adapter in a disposable repository.
- [ ] Open that repository in the actual Claude Code product and record product/version.
- [ ] Verify the product discovers the generated commands, skills, workers, and policy files. Do not infer discovery from file presence.
- [ ] Invoke each phase explicitly: `/<namespace>-requirements`, `/<namespace>-analyze`, `/<namespace>-clarify`, `/<namespace>-plan`, `/<namespace>-implement`, `/<namespace>-test`, `/<namespace>-review`.
- [ ] For every phase, verify it performs only its own phase, creates or updates its owned artifact, recommends the next phase, and stops.
- [ ] Verify requirements, scope, plan, and review remain human approval gates and that human review is final.
- [ ] Verify evidence is distinguished as executed, inspected, proposed, unavailable, and human-only.
- [ ] Use an independent or fresh review context where Claude Code supports it.

## OpenAI Codex checklist

- [ ] Materialize the `codex` adapter in a disposable repository.
- [ ] Open that repository in the actual Codex product and record product/version.
- [ ] Verify the product discovers the generated skills, agents, and policy files. Do not infer discovery from file presence.
- [ ] Invoke each phase explicitly: `$<namespace>-requirements`, `$<namespace>-analyze`, `$<namespace>-clarify`, `$<namespace>-plan`, `$<namespace>-implement`, `$<namespace>-test`, `$<namespace>-review`.
- [ ] For every phase, verify it performs only its own phase, creates or updates its owned artifact, recommends the next phase, and stops.
- [ ] Verify requirements, scope, plan, and review remain human approval gates and that human review is final.
- [ ] Verify evidence is distinguished as executed, inspected, proposed, unavailable, and human-only.
- [ ] Use an independent or fresh review context where Codex supports it.

## Lifecycle pilot record

For each product and phase, record the invocation, owned artifact, observed writes, recommendation, stopping behavior, approval behavior, evidence classifications, product/version, OS, date, and reviewer. A documented checklist is `PROPOSED` validation, not an executed lifecycle pilot.
# Workspace control-repository pilot

Use three disposable Git repositories: two sources and one control repository. Configure
only the control repository, register both source paths with `poimen workspace repository
add`, then exercise `list`, `show`, `inspect`, `init`, repeated `init`, unavailable status,
and `remove`. Snapshot source content and inspect Git status before and after; timestamps
alone are insufficient evidence. Confirm all generated knowledge remains under the control
repository. Coding-agent sibling access is `UNAVAILABLE` unless the scenario is executed
inside that specific product.

For the onboarding pilot, configure repository classification and `allowed`/`preferred`
agent policy, then prepare a `full/standard` session for the backend repository. Inspect the
evidence manifest and proposed taxonomy, record taxonomy approval, produce modular draft
business and technical items through the selected native agent, and record knowledge review.
Verify the confirmed architecture was not overwritten by discovered modules. Then run a
feature/deep session and technical/standard refresh. For a task whose primary repository is
the backend, verify the frontend index is not loaded and any expansion is merely proposed.
Before and after every operation compare commit, Git status, tracked fingerprint, untracked
inventory, and a content snapshot for both sources. Record actual Codex discovery and sibling
access as `UNAVAILABLE` until manually executed in Codex.
