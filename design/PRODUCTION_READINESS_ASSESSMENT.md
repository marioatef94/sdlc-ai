# Production readiness — implementation assessment (2026-09-20)

This assessment concerns runtime and framework reliability only. Status is based on
inspected implementation and automated tests in this checkout. It does not treat a
contract, a renderer test, or an agent `--version` check as a real agent pilot.

| Area | Classification | Evidence and remaining gap |
| --- | --- | --- |
| Native-agent end-to-end lifecycle verification | NEEDS REAL-WORLD VALIDATION | `framework/conformance/native-runtime-pilots.md` specifies pilots; no completed native lifecycle result was established in this assessment. |
| Complete Manual Mode E2E | NEEDS REAL-WORLD VALIDATION | Phase contracts and unit tests exist; full human-invoked run in each supported agent remains unproven here. |
| Complete Auto Mode E2E | NEEDS REAL-WORLD VALIDATION | Policy and execution tests exist; uninterrupted agent-native orchestration through final human handoff remains unproven. |
| Pause, resume, cancel recovery | PARTIAL | Policy and local transition tests cover selected states; interruption and cross-session recovery need complete E2E trials. |
| Session interruption/restart | PARTIAL | Persisted manifest and runtime state support recovery; crash-point and real-agent restart matrix is incomplete. |
| Multi-repository E2E | NEEDS REAL-WORLD VALIDATION | Registration, routing, branch provisioning, change review, and derived map have tests; coordinated native multi-repo lifecycle remains unproven. |
| Dirty repository/worktree combinations | PARTIAL | Explicit dirty resolution and worktree provisioning have automated tests; mixed multi-repo states need E2E trials. |
| Integration unavailable/failure cases | PARTIAL | Capability resolution and readiness report unavailability; native permission and recovery behavior need agent trials. |
| Guardrail enforcement | PARTIAL | Core rules are selected and injected; `core.md` explicitly distinguishes advisory from permission, hook, CI, and platform enforcement. Each adapter/project needs proof of actual enforcement. |
| Provider/agent neutrality | PARTIAL | Common lifecycle data contracts and adapter rendering separate neutral behavior from native surfaces; all supported adapters need pilot verification. |
| Corrupted/partial runtime state recovery | PARTIAL | Schema validation and status blockers detect some malformed state; repair procedures and crash matrix need more coverage. |
| Idempotency and safe reruns | PARTIAL | Selected phase change, provisioning, closure, and materialization tests cover reruns; whole-lifecycle replay remains untested. |
| Return to an earlier phase | PARTIAL | Lifecycle contracts describe returns after failed validation, missing test coverage, and scope change; native E2E rollback behavior remains unverified. |
| Task closure/abandonment | PARTIAL | Human-only closure functions and tests exist; real-agent final handoff needs verification. |
| Evidence integrity | PARTIAL | Normalized testing statuses, schema validation, Phase Change Review attribution, and new derived dashboard distinguish executed, proposed, unavailable, and actual changes; complete evidence-chain E2E remains open. |
| Supported-agent runtime verification | NEEDS REAL-WORLD VALIDATION | Beta adapters are declared for Claude Code, Codex, and Gemini CLI; this assessment did not execute a complete pilot in each. |

## PRODUCTION READINESS

**Ready:** Deterministic local build and targeted unit/integration checks for the
new operational views. This is component readiness, not a stable-production claim.

**Partial:** Pause/resume/cancel recovery; interruption recovery; dirty/worktree
combinations; integration failure handling; guardrail enforcement; neutral adapter
behavior; corrupt-state recovery; idempotency; phase return; closure; evidence integrity.

**Missing:** No discrete feature was classified MISSING from source inspection;
the remaining gaps are largely end-to-end and native-runtime validation, plus
hardening of crash/recovery paths.

**Needs native-agent validation:** Complete Manual and Auto runs, coordinated
multi-repository runs, and pilot evidence for every supported adapter.

**Recommended blockers before stable production use:**

1. Complete the native pilot contract for each supported coding agent, including final human review.
2. Run Manual and Auto lifecycle E2E matrices across single and multi-repository tasks, dirty/worktree choices, pauses, cancellation, and restart points.
3. Demonstrate actual guardrail enforcement and recovery from malformed or partially persisted runtime state, with evidence integrity checked end to end.

**Nice-to-have after production:** Broader task dashboard presentation and more
convenient export workflows, provided they stay derived from the same authority.
