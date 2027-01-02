# Contributing to Poimen

Poimen is a public beta (`0.1.0-beta.1`), safety-focused by design. Use the `dev` branch
unless maintainers specify otherwise, keep changes focused, and do not silently expand an
approved scope.

## Code of Conduct

Participation in this project is governed by [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## Ways to Contribute

- Bug reports and feature requests via the issue templates in
  [`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE/)
- Repository-documentation fixes (`README.md`, `CONTRIBUTING.md`, and policy files).
  Public-site fixes belong in the separate `poimen-docs` repository.
- Adapter, workflow, guardrail, and integration definitions under `framework/`
- CLI and rendering code under `src/`
- Tests under `tests/`

See [`SUPPORT.md`](SUPPORT.md) for where usage questions and security reports go.

## Before Starting a Large Change

Open an issue (or comment on an existing one) describing the change before investing
significant effort — especially for anything touching public CLI syntax, catalog
contracts, or public documentation, so the change can be agreed before you build it.

## Prerequisites for Running and Testing Code

- **Node.js `^22.13.0 || >=23.5.0`** (see `engines` in [`package.json`](package.json))
- **npm**
- **Git**

## Development Setup

Use `poimen-cli` for the local checkout. The GitHub repository is `sdlc-ai` and
the installed command is `poimen`.

```sh
git clone https://github.com/marioatef94/sdlc-ai.git poimen-cli
cd poimen-cli
npm ci
```

Build and run the CLI directly from source:

```sh
npm run build
node dist/cli.js --help
```

## Repository Structure

The [project overview](docs/project-overview.md) traces a task through the CLI,
the generated files in a user's repository, and the agent that performs the work.

- `src/` — CLI implementation (commands, config, rendering, materialization, workers,
  workflows, etc.)
- `framework/` — versioned framework contracts: adapters, guardrails, roles, profiles,
  templates, workflows and governance
- `scripts/` — product build support, validation, and packaging smoke tests
- `tests/` — `node:test` suites, organized to mirror `src/`; TypeScript test
  sources are compiled into the ignored `.test-dist/` directory before execution

## Branch Naming

```text
feat/<issue-number>-<short-slug>
fix/<issue-number>-<short-slug>
docs/<issue-number>-<short-slug>
test/<issue-number>-<short-slug>
refactor/<issue-number>-<short-slug>
chore/<issue-number>-<short-slug>
```

If no GitHub issue exists yet, a descriptive slug is fine on its own, e.g.
`docs/improve-setup-guide` or `fix/windows-path-detection`. Internal/private ticket
identifiers are never required.

## Making Changes

- Keep changes focused; do not bundle unrelated refactors with a bug fix or feature.
- Use conventional, meaningful commit prefixes so history stays scannable: `feat:`,
  `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, `security:`. This is a convention, not
  enforced tooling — no commit linter is required to contribute.

## Running Automated Checks

```sh
npm ci
npm run typecheck   # type-checks sources and tests
npm run lint        # dependency-free hygiene checks
npm test            # builds, then runs the full suite
npm run test:package
npm run test:coverage   # optional: coverage report (informational)
```

Testing changes must preserve the durable-test boundary: native project runners are the
authority for repository tests, while browser/MCP observations are separately labeled
supplemental evidence. Never replace a native runner with a replay, weaken expectations for
a green result, or commit machine-local raw evidence and generated testing dashboards.

`npm run build` runs the TypeScript compiler (`tsc`). Tests are type-checked too: a type
error in `tests/` fails `npm test`. `npm run lint` runs a small dependency-free hygiene
check (merge markers, focused `.only` tests, `debugger`, trailing whitespace, tabs, final
newline). CI (`.github/workflows/ci.yml`) runs `npm ci`, `lint`, `build`, `test`, and
`test:package` on Ubuntu, macOS, and Windows, plus a whitespace diff check and an
informational coverage report on one leg. There is no coverage threshold today.

## Testing CLI Changes

CLI behavior is covered under `tests/cli.test.ts` and the command-specific suites under
`tests/config/`, `tests/setup/`, `tests/knowledge/`, etc. Run `npm test` for the full
suite, or target one or more files with `npm test -- <path>`.

### Optional Iterate checks

Build the CLI and a trusted worker image as described in [Iterate on small changes](README.md#iterate-on-small-changes).
Run from this checkout with a local Docker daemon and Git.

```sh
npm run build
node scripts/iterate-live.mjs "$IMAGE_ID" --preflight
node scripts/iterate-live.mjs "$IMAGE_ID" --live
```

Preflight drives the broker directly, checks missing-key refusals and runs offline
verification in Docker. The live command makes **billable provider requests** with
the corresponding host API keys. List individual clients to narrow the run.
Omitting the client list selects all three. Each client gets a disposable repository
with randomized knowledge, a project rule and a conflicting developer edit.
The live check uses MCP for discussion and a first proposal, then the CLI route
for a follow-up after pause and resume. Both modes check draft recovery, private
preview, verification, rejection of noninteractive approvals and local publication.
The fixture simulates host acceptance and publication through the session API.
Interactive human confirmation needs a separate manual check.
Missing credentials make the live command exit unsuccessfully.

## Dependency Policy

Runtime dependencies require a clear justification. Prefer stable Node.js built-ins
when they satisfy the requirement without materially reducing correctness,
portability, security, maintainability, or user experience. Third-party packages
remain appropriate when implementing a standard internally would increase those
risks; Poimen does not pursue zero dependencies as a goal.

Evaluate runtime and development dependencies separately. Before adding either,
check its license, maintenance activity, security history, transitive dependency
footprint, Node compatibility, package size, and whether Node core already solves the
problem. Consider transitive dependency count and security posture as part of every
direct-dependency decision. Dependency overrides are an exceptional containment tool,
not the default way to hide a vulnerable dependency chain.

## Adding or Changing an Adapter

Follow [`docs/adapter-development.md`](docs/adapter-development.md). Adapter-specific
behaviour lives in the registry (`src/adapters/registry.ts`), never in shared lifecycle code.

## Contributing to the Documentation

User-facing documentation lives in the separate `poimen-docs` repository (static site;
`npm test` there validates anchors, navigation, search targets and CLI synchronization).
For a change to CLI commands or flags, update the command data **and** the rendered
reference there. With the two checkouts side by side, run the following from
`poimen-cli` to check the site against the local build.

```sh
npm run build
cd ../poimen-docs
POIMEN_CLI_ROOT=../poimen-cli npm test
```

Markdown under `docs/` and the policy files in this repository are edited here.

## Testing Adapter Changes

Adapter catalog, materialization, and rendering behavior is covered under
`tests/materialization/`, `tests/workflows/`, and `tests/product-contract.test.ts`
(which exercises catalog-defined rendering/materialization behavior). Any change
to `framework/adapters/catalog.yaml` or an adapter's rendering/materialization logic
needs corresponding test coverage across the affected adapters, not just one.

## Documentation Impact

Every pull request that changes public behavior must explicitly declare one of:

- `Documentation impact: YES` — identify the exact content that must change in the
  separate `poimen-docs` repository. That change is reviewed and delivered separately.
- `Documentation impact: NO` — explain briefly why the public documentation remains
  accurate.

Poimen does not automatically edit, build, serve, test, or deploy the public website.
Documentation remains evidence-based: product/framework contracts take precedence,
followed by executable CLI behavior and tests, accepted decisions, and finally the
public presentation. Human review is required before publication.

## Public Framework Boundary

Poimen records capability definitions, logical project connections, preferences,
governance, readiness summaries, and evidence. AI coding agents own the concrete access
mechanism. Poimen never installs, configures, downloads, or authenticates an MCP or other
third-party integration, and never stores credentials.
Keep that distinction intact in any documentation or CLI-output change.

## Submitting a Pull Request

1. Fetch `origin` and create a branch from `origin/dev` in the existing checkout.
   Open the CLI pull request against `dev`.
2. Keep scope focused — do not silently expand it.
3. Add or update tests for behavior changes.
4. Declare `Documentation impact: YES` or `Documentation impact: NO`; for **YES**, identify
   the exact separate `poimen-docs` work required.
5. Run the checks in [Running Automated Checks](#running-automated-checks).
6. Explain the behavior change and why it's needed in the PR description.
7. Include validation evidence, and be explicit about what was executed vs. only
   inspected.
8. Call out any breaking or public-contract change explicitly.
9. Never include credentials, tokens, private keys, or private repository data.
10. Submit the PR for human review — see
    [`.github/pull_request_template.md`](.github/pull_request_template.md) for the exact
    checklist your PR description should satisfy.

## Pull Request Review Expectations

Human review is the final authority at every gate — requirements, scope, plan, and
review. CI enforces build, test, and package-smoke on three operating
systems plus the lint check; it enforces no coverage threshold.
Reviewers may ask for evidence of manual verification for changes CI cannot exercise
(e.g. actual agent-native command output).

## AI-Assisted Contributions

Poimen is itself an AI-assisted engineering project, so AI-assisted contributions are
welcome. Contributors remain fully responsible for:

- understanding the change they submit, not just the prompt that produced it
- reviewing generated code before opening a PR
- actually executing the validation they claim to have run
- disclosing material AI assistance when it materially shaped the change
- never submitting fabricated test results or evidence
- never submitting secrets, credentials, or private/client context
- final accountability for the change, regardless of how it was produced

## Security Issues

Do not open a public issue for a suspected vulnerability. Follow the process in
[`SECURITY.md`](SECURITY.md).

## Getting Help

See [`SUPPORT.md`](SUPPORT.md) for bug reports, feature requests, and usage questions.
