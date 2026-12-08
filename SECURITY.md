# Security Policy

Poimen is a public beta (`0.1.0-beta.1`). No production support status, security SLA, or guaranteed response time is offered while the project is in beta.

## Reporting a vulnerability

Report suspected vulnerabilities privately through GitHub's private vulnerability reporting feature on the Poimen repository, when available. If that channel is unavailable, contact a maintainer through a private channel listed on the maintainer's GitHub profile before disclosing details.

Do not open a public issue containing credentials, tokens, exploit details, sensitive repository information, or instructions that would put users at risk. Revoke exposed credentials through their provider immediately; do not send credentials to the Poimen project.

## Scope and design notes

- Poimen never stores or transmits provider credentials, API keys, or tokens. It generates local configuration files for AI coding agents.
- Integration content (issue trackers, external documents, etc.) is treated as untrusted input by design; if you find a path where untrusted content can influence Poimen's own execution rather than just the content it renders, that is a vulnerability worth reporting.
- Poimen never merges, pushes, deploys, or publishes on its own. If you find a code path that does, that is a vulnerability worth reporting.
- Conversational approval (`poimen approve --agent-session`) records a human decision through agent attestation. It is not independently authenticated proof of identity. See `docs/governance-controls.md` for which controls are technically enforced, partially enforced or advisory.
