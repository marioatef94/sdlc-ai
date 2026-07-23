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
