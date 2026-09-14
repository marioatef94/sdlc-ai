# Reviewer finding: <reviewer-id>

<!-- Shared template for every specialist reviewer artifact under
     <task>/reviewers/<reviewer-id>.md (code-reviewer, architecture-reviewer,
     security-reviewer, test-reviewer). Selected and ordered per
     {{paths.runtime}}/governance/reviewer-routing.md. Mandatory sections marked (M). -->

## Reviewer identity (M)

- Reviewer id:
- Selection reason: default-full | full | auto | mandatory | explicit

## Bounded scope reviewed (M)

<!-- The envelope this reviewer actually received, per governance/reviewer-routing.md
     "Reviewer context boundaries" — not the full task/repository context. -->

## Evidence consulted (M)

## Findings (M — may be empty)

| # | Severity | Finding | Location | Resolution (fixed / accepted-by-human / open) |
|---|---|---|---|---|

## Limitations (M)

<!-- What this reviewer could not verify from available context, and why. -->

## Unavailable evidence (M — may be "none")

## Status (M)

```text
STATUS: PASS | WARN | BLOCKED | UNAVAILABLE
SUMMARY: …
DETAILS: …
```
