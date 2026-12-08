# Review: <task-id>

<!-- Phase 8 artifact. Role: independent-reviewer — fresh/independent context; not the
     planner, not the implementer. Read-only on code; may rerun safe checks.
     Mandatory sections marked (M). -->

## Review inputs (M)

- Artifacts read: requirements, analysis, clarification, plan, tasks (when present), implementation, testing
- Diff reviewed (ref):
- Reviewer identity/context: fresh-session | independent-subagent
- Blast-radius assessment consulted: `risk.blast_radius` (see `governance/blast-radius.md`)

## Reviewer selection (M)

<!-- Resolved per {{paths.runtime}}/governance/reviewer-routing.md. -->

- Mode: full (default) | auto | explicit
- Specialist reviewers run: <reviewer ids, in run order>
- Mandatory additions applied (if any): <reviewer id — reason, e.g. "architecture-reviewer — high blast radius">
- Specialist artifacts: see `reviewers/<reviewer-id>.md` for each

## Specialist reviewer findings (M — may be empty if no specialists were selected)

<!-- One row per specialist reviewer artifact under reviewers/. Preserve conflicting
     findings between reviewers verbatim — do not silently resolve them here; this
     reviewer's own judgment on any disagreement belongs in Findings/Verdict below. -->

| Reviewer | Status | Summary | Artifact |
|---|---|---|---|

## Scope of review (M)

Requirements compliance · architecture · regression risk · security · financial/balance
logic · error handling · idempotency · retries · observability · tests/evidence honesty ·
cross-repo contracts · knowledge reconciliation · silent scope expansion · planned vs.
actual blast radius (`governance/blast-radius.md` — understated or unplanned high/critical
expansion is a finding).

## Findings (M — may be empty)

| # | Severity | Finding | Location | Resolution (fixed / accepted-by-human / open) |
|---|---|---|---|---|

## Durable-test / evidence integrity (M)

<!-- Verify Plan decision = Implementation test diff = Testing native-runner evidence.
     Detect required tests never created, unauthorized expectation weakening, unsupported
     removal, MCP/browser observation mislabeled as native execution, missing required
     runner evidence, hidden UNAVAILABLE evidence, unsupported severity, and disagreement
     between testing.md, normalized JSON, and HTML. -->

| Check | Status | Evidence / finding |
|---|---|---|

## Verdict (M)

<!-- Rerun: keep this section and append "## Verdict (round N)" after it, in the same layout.
     STATUS takes exactly one word. Approval fails closed: a blocking status anywhere from the
     newest verdict on (fenced or commented too), or an unclosed fence or comment, blocks it.
     Give code snippets in DETAILS a language (```js) or use ~~~, and close them. -->

```
STATUS: PASS | WARN | BLOCKED
SUMMARY: …
DETAILS: …
```

## External Context Used (M)

<!-- Group only manifest capability_context.usage entries by phase and capability. Show the
     logical connection display name. Configured, discovered, or resolved-only integrations
     are not "used". Optional detail: agent, connection id, provider, evidence reference. -->

- Requirements:
- Analysis:
- Clarification:
- Plan:
- Implementation:
- Testing:
- AI Review:

<!-- If human review later requests behavior-affecting changes:
     implementation → relevant testing reruns → AI review reruns → human review repeats. -->

## Human review (M)

### Human Review — Task Changes (M)

<!-- Derive per-phase counts and the current task-level change set from completed
     runtime.yaml phase_change_reviews. Group by repository changes, lifecycle
     artifacts, project knowledge, and local runtime/evidence. List paths and
     classifications only; never paste raw evidence, file contents, secrets, absolute
     paths, or full diffs. Preserve access to each phase-specific review. -->

<!-- Structured human approval record — must agree with the manifest
     approvals.human_review record ({{paths.runtime}}/governance/lifecycle.md
     "Human approval records"). The AI verdict above is a phase result
     (phases.ai_review), never a human approval. -->

- Reviewer/approver:
- Date:
- Decision: pending | approved | rejected | not-required | superseded
  <!-- "changes requested" = rejected with conditions naming the required changes;
       a revised decision supersedes the old one, which stays in the manifest history. -->
- Conditions (may be "none"):
- Source reference (conversation / PR / ticket — mandatory for a decided record):
- Reason (mandatory when the decision is not-required):
- Superseded by (mandatory when a later decision replaces this one):

<!-- Human approval is final authority (PG-005). AI approval never substitutes. -->

## Phase transition (M)

<!-- phase_result block per {{paths.runtime}}/governance/lifecycle.md.
     Next: human review & merge (outside AI control); knowledge-impact verification. -->
