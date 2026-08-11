# Contributing to Poimen

Poimen is a public beta (`0.1.0-beta.1`), safety-focused by design. Use the `dev` branch unless maintainers specify otherwise, keep changes focused, and do not silently expand an approved scope.

## Commit messages

Prefer conventional, meaningful commit prefixes so history stays scannable:
`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, `security:`. This is a
convention, not enforced tooling — no commit linter is required to contribute.

Before proposing a change, run:

```sh
npm ci
npm run build
npm test
npm run test:package
npm run docs:build
```

Report evidence honestly: distinguish executed, inspected, proposed, unavailable, and human-only results. Preserve append-only architecture decisions and source-audit history; corrections belong in new entries rather than rewritten historical sections.

When a change affects CLI syntax or a public framework catalog/contract, regenerate and
validate the static documentation. `docs/index.html` and
`docs/data/poimen-docs.json` are generated artifacts; edit the authoritative source
instead of either generated file.

Never add credentials, tokens, private keys, or sensitive integration data. Do not autonomously release, publish, deploy, merge, or add release automation. Human approval remains final at requirements, scope, plan, and review gates.
