# Poimen generated documentation site

`index.html` and `data/poimen-docs.json` are generated artifacts. Do not edit them
directly.

The generator uses this precedence:

1. Current executable command definitions.
2. Current framework catalogs and contracts.
3. Approved decision log.
4. Current README and design documentation.
5. Examples.

Run `npm run docs:build` after changing a public command, workflow, adapter,
integration, worker, guardrail, role, or profile. Validation fails on stale output,
conflicting command syntax, duplicate IDs, missing contracts, invented adapter
invocations, automatic lifecycle progression, local-path leakage, and secret-like
generated content.

The generated HTML and JSON are intentionally committed. This makes GitHub Pages and
offline review simple and ensures documentation changes are visible in pull requests.
The trade-off is repository churn when authoritative sources change; deterministic
validation prevents manual edits and drift.

## Local preview

Core content remains readable by opening `docs/index.html` directly. For the complete
search, history, and deep-link experience, run `npm run docs:serve` and open
`http://127.0.0.1:4173/`.

## Static hosting

For GitHub Pages, publish the `docs/` directory from the desired branch. Any static
host can publish the same directory without a backend, credentials, analytics, or
runtime environment variables.
