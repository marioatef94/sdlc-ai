# Contributing to Poimen

Poimen is a pre-release safety-focused pilot. Use the `dev` branch unless maintainers specify otherwise, keep changes focused, and do not silently expand an approved scope.

Before proposing a change, run:

```sh
npm ci
npm run build
npm test
npm run test:package
```

Report evidence honestly: distinguish executed, inspected, proposed, unavailable, and human-only results. Preserve append-only architecture decisions and source-audit history; corrections belong in new entries rather than rewritten historical sections.

Never add credentials, tokens, private keys, or sensitive integration data. Do not autonomously release, publish, deploy, merge, or add release automation. Human approval remains final at requirements, scope, plan, and review gates.
