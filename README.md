# Poimen

Poimen is a safety-focused, agent-agnostic framework for configuring AI-assisted engineering guidance in a repository. This repository contains a private, pre-release pilot CLI; it is not a published npm package, a production-ready orchestration service, or proof that any coding-agent integration works end to end.

The implemented CLI scope is deliberately small:

- `poimen setup` is the recommended interactive first-run experience; it selects agents and configures Poimen only.
- `poimen config` is the advanced deterministic and automation-friendly configuration interface.
- `poimen init` discovers repository signals and initializes project knowledge and task scaffolding.

Lifecycle workflows are generated guidance and contracts. Poimen does not centrally execute phases or automatically move between them. Every phase is human-invoked, and human review is final.

## Workspace control repositories

Poimen supports both repository-local `standalone` operation and a workspace root that acts
as a control repository. The control repository owns every Poimen-generated framework,
configuration, knowledge, task, evidence, adapter, and local-state file. Registered source
repositories remain independent Git repositories and receive no Poimen files during
registration, inspection, or knowledge discovery.

```bash
poimen config --agent codex --namespace konovo --mode workspace --workspace-role root \
  --repository-id organization-sdlc --workspace-id organization
poimen workspace repository add
poimen workspace repository add --id service-a --path ../Service-A --repository-type service --dry-run
poimen workspace repository add --id service-a --path ../Service-A --repository-type service --yes
poimen workspace repository list
poimen workspace repository show --id service-a
poimen workspace repository inspect --id service-a
poimen workspace repository configure --id service-a --architecture-type monolith --allow-agent codex --preferred-agent codex --yes
poimen workspace repository init --id service-a --agent codex --scan full --depth standard --yes
poimen workspace repository init --id service-a --status
poimen workspace repository init --id service-a --resume
poimen workspace repository bind --id service-a --path "D:\\Sources\\Service A" --yes
poimen workspace repository remove --id service-a --yes
```

`add` creates portable registration metadata. With `--path`, it atomically adds the
machine-local binding in the same plan. `bind` only creates or replaces the local binding
for an existing registration. Paths are canonicalized and stored only in the ignored local
tier. Reported local states are `unbound`, `missing`, `unreadable`, `not-git`, and
`available`; one unavailable repository does not block unrelated repository operations.

`configure` records human-asserted classification, ownership, verified commands, and the
repository's allowed/preferred agent policy. `init` prepares deterministic evidence and a
resumable control-owned session, emits a native-agent handoff, and stops. The default scan
is `full/standard`; `feature` and `targeted` require explicit selectors. Taxonomy and final
knowledge are separate human gates. The CLI does not claim to launch or sandbox every agent.

`--feature "Identity and Professional Validation"` is a semantic description: the native
agent's repository-analyst role discovers relevant paths across layers. It is never resolved
as a filename. `--target src/identity` is the advanced explicit-selector form. Relationship
hints never authorize silent inspection of another registered repository.

Native continuation normally addresses only the repository, for example
`/konovo-init repository=service-a`. Durable session IDs remain internal unless multiple
compatible active sessions require explicit human selection or an advanced diagnostic run.
Poimen automatically resolves a session only when exactly one matches the workspace,
repository, adapter, `evidence-prepared` stage, valid evidence, and unchanged source snapshot.

The older `workspace add-repository`, `workspace connect-repository`, and
`workspace inspect-repository` forms remain compatible aliases. Existing workspace-member
installations are not silently migrated. Lifecycle files carry repository scope as a
contract, but generated guidance does not prove coding-agent runtime enforcement. Actual
coding-agent discovery and sibling-repository access remain unavailable until manually
verified in each product.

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
node ../sdlc-ai/dist/cli.js setup
node ../sdlc-ai/dist/cli.js init --yes
```

For scripts and CI, use the flag-based advanced interface (older `config agent add`,
`config model set`, and `config integration add` forms are not current commands):

```sh
node ../sdlc-ai/dist/cli.js config --agent claude-code --dry-run
node ../sdlc-ai/dist/cli.js config --agent claude-code --yes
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
