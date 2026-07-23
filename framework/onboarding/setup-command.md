---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# `poimen setup` - Guided Onboarding Contract

`poimen setup` is the recommended interactive first-run configuration command. It displays
machine-local adapter runtime evidence, asks for selected agents and only unresolved identity
values, shows one consolidated configuration preview, and requires explicit confirmation.

Setup configures Poimen only. It does not scan repository source, register repositories,
configure integrations, initialize knowledge, invoke `poimen init`, or start a lifecycle
phase. `--dry-run` runs the interactive journey and produces the preview without writing.
Non-interactive users must use `poimen config --agent <agent-id> --yes` instead.

The selected adapter command/version contract determines runtime detection. Evidence and an
optional detected version remain machine-local. Color is presentation-only: `NO_COLOR`, CI,
non-TTY streams, and dumb terminals receive the same readable text without ANSI sequences.
The detection summary and selection list use one status mapping: verified and available
runtimes are `detected`; available runtimes are explicitly `verification pending` or
`verification failed`; unavailable runtimes are `not available`. A version is displayed only
for consistent, passed verification evidence. Symbols retain these distinctions without color,
and contradictory evidence fails closed rather than claiming detection.

Ctrl+C during any prompt is an intentional cancellation: setup reports cancellation and
zero writes. The effective-value review and planned file changes are separate labeled
sections followed by one apply confirmation. Existing stable identities take precedence;
low-confidence repository/workspace fallbacks require a prompt, and ambiguous workspace
connections are never selected silently.
