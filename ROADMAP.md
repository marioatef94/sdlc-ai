# Roadmap

This roadmap lists only work that maintainers have approved. It is not a promise of dates,
and anything not listed here is not planned. Propose new work through an issue first (see
[`CONTRIBUTING.md`](CONTRIBUTING.md)).

## Approved engineering-improvement program

Delivered for review (human review and CI remain the final gate):

- Registry-based adapter architecture ([`docs/adapter-architecture.md`](docs/adapter-architecture.md))
- Lifecycle-aware approval eligibility with transparent governance reporting
- Bounded, safe YAML parsing and filesystem operations
- Centralized knowledge-path resolution and adoption of existing documentation
- CLI argument validation, simplified help (`--help-all` for advanced commands)
- Quick and Advanced setup with read-only workspace repository discovery
- Ownership-verified `poimen uninstall`
- Type-checked tests, a hygiene lint, and coverage reporting
- Documentation navigation and CLI-reference synchronization
- Contribution experience: templates, guides and this roadmap

## Open follow-ups from that program

These are known gaps, recorded so they are not lost. They are candidates for maintainer
approval, not commitments:

- Verify native model dispatch for the remaining adapters against their real runtimes (two have
  been checked live; see `docs/adapter-architecture.md`).
- Introduce coverage thresholds once a baseline is agreed (current baseline is reported by
  `npm run test:coverage`).
- Migrate the remaining `--repository-id` references in workflow documentation to `--repo`.
