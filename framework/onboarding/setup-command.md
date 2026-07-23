---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# `poimen setup` - Guided Onboarding Contract

`poimen setup` is the recommended interactive first-run configuration command. It displays
machine-local adapter runtime evidence, asks for selected agents and unresolved identity
values, and can prepare source-repository registrations for a workspace control repository.
It then shows one consolidated preview and requires one explicit confirmation.

Setup configures Poimen and, when selected, records workspace repository metadata and
machine-local bindings. Registration does not inspect repository contents, initialize
knowledge, modify source repositories, configure integrations, invoke `poimen init`, or start
a lifecycle phase. `--dry-run` runs the journey and produces the preview without writing.
Non-interactive configuration users must use `poimen config --agent <agent-id> --yes`.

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

## Workspace repository step

After workspace control-repository identity is resolved, setup asks whether to add source
repositories. The prompt defaults to yes. It is not shown for standalone repositories or
workspace-member compatibility mode. Existing registrations are preserved on reruns, which
may add further repositories without recreating existing entries.

Each entry is path-first so the selected Git repository can provide editable ID and display
name defaults. Paths may be relative or absolute and must satisfy the existing local binding
contract. Canonical duplicate paths and duplicate stable IDs are rejected before review.
The human chooses a repository type from the UI vocabulary: service, web application, mobile
application, library/package, infrastructure, design system, documentation, monolith, or
unspecified. The schema continues to store this as human-confirmed classification metadata;
no new schema enum or competing registration model is introduced.

Portable repository metadata is written only to project configuration. The canonical
machine-specific path is written only to ignored local configuration. Setup and
`poimen workspace repository add` use the same inference, validation, binding, planning,
serialization, and post-validation services.

All configuration and registrations are composed and validated before the detailed preview.
One final confirmation applies the conflict-free plan through the staged executor. A final
success state is emitted only after schemas, identity, registrations, and local bindings have
been post-validated.

## Completion guidance

- Standalone setup recommends `poimen init --here --dry-run`.
- A workspace control repository with no registered sources recommends
  `poimen workspace repository add`.
- A workspace control repository with registered sources recommends
  `poimen workspace repository list` and targeted
  `poimen workspace repository init --id <repository-id> ... --dry-run`.
- Workspace-member compatibility mode does not imply control of the workspace registry.
