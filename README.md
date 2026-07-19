# Poimen

Poimen is a safety-focused, agent-agnostic framework for configuring AI-assisted engineering guidance in a repository. This repository contains a private, pre-release pilot CLI; it is not a published npm package, a production-ready orchestration service, or proof that any coding-agent integration works end to end.

The implemented CLI scope is deliberately small:

- `poimen config` selects and materializes an adapter plus Poimen governance contracts.
- `poimen init` discovers repository signals and initializes project knowledge and task scaffolding.

Lifecycle workflows are generated guidance and contracts. Poimen does not centrally execute phases or automatically move between them. Every phase is human-invoked, and human review is final.

## Status and adapters

Poimen is a **pre-release pilot**. Its adapter catalog contains Claude Code, OpenAI Codex, Gemini CLI, Antigravity CLI, and GitHub Copilot. Each adapter specification is draft, its materializer is partial, and local product-runtime verification remains pending unless an audit explicitly records an executed pilot. Integrations are definitions only until they are connected and verified; no provider connectivity is implied.

## Requirements and source setup

Node.js 22 or newer is required.

```sh
git clone https://github.com/marioatef94/sdlc-ai.git
cd sdlc-ai
git switch dev
npm ci
npm run build
npm test
npm run test:package
```

`test:package` packs the CLI, installs the tarball offline into a temporary npm project, invokes its local `poimen` binary, and verifies a dry run from a separate empty repository. It does not publish or install globally.

## Quick start

Use a disposable target repository and invoke the source build explicitly:

```sh
mkdir poimen-pilot-target
cd poimen-pilot-target
git init
node ../sdlc-ai/dist/cli.js config --agent claude-code --dry-run
node ../sdlc-ai/dist/cli.js config --agent claude-code --yes
node ../sdlc-ai/dist/cli.js init --yes
```

The default namespace is `poimen`. Choose a custom namespace only during first configuration:

```sh
node ../sdlc-ai/dist/cli.js config --agent codex --namespace acme --yes
```

After the first successful configuration, the namespace is locked; changing it requires a future migration operation and is not currently supported. `--dry-run` prints the complete plan and writes nothing. `--yes` is explicit non-interactive approval; without it, an interactive confirmation is required and defaults to no.

Generated content has three tiers:

- `.<namespace>/`: operational governance, guardrails, workflows, roles, and schemas.
- `.<namespace>-project/`: shared project configuration, knowledge, and task artifacts.
- `.<namespace>-local/`: machine-local state, ignored by Git.

Never place credentials, tokens, or secrets in Poimen files. Integration catalogs describe capabilities; they do not store authentication.

## Validation and limitations

Repository checks are `npm ci`, `npm run build`, `npm test`, and `npm run test:package`. Manual product checks are documented in [docs/pilot-validation.md](docs/pilot-validation.md).

Known limitations include partial adapter maturity, no public package name or publication, no license decision, no integration configuration/connectivity, no namespace migration or agent removal workflow, no completed Knowledge Engine, and no central lifecycle orchestration. Generated instructions are not evidence that a product discovered or followed them.

Architecture authority and evidence history are recorded in [the decision log](framework/architecture/decision-log.md) and [the append-only source audit](framework/architecture/source-audit.md).
