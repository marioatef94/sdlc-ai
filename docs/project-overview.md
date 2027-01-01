# How Poimen works

Poimen gives Claude Code, OpenAI Codex and Gemini CLI a common process for making
reviewable changes in Git repositories. It generates instructions for each agent,
selects relevant project knowledge and records what happened during a task.
The agent does the engineering work. A person decides whether to accept it.
Pushing, merging and deploying stay with the team's existing tools.

## Follow one change

Suppose a developer asks an agent to explain a failed login to the user.

1. **Set up the repository.** `poimen setup` reads the [framework catalogs](../framework/)
   and previews a [plan for the files](../src/materialization/planner.ts) the selected
   agents need. The [adapter registry](../src/adapters/registry.ts) defines how each
   agent exposes commands, skills and workers.
2. **Gather context.** The developer runs the agent's knowledge command and reviews
   the resulting notes. For the login task, [context resolution](../src/context/)
   can select an authentication guide based on the changed paths and topics.
   [Knowledge queries](../src/knowledge/query.ts) also support read-only access
   outside a task through the CLI or the [stdio MCP server](../src/mcp/server.ts).
3. **Plan and implement.** The agent follows the [workflow definitions](../framework/workflows/).
   The [full lifecycle](../src/lifecycle/selection.ts) goes through requirements,
   analysis, clarification, planning, task breakdown, implementation, testing,
   AI review and human review. Manual mode pauses between phases. Auto mode can
   continue until it needs a decision. Custom selections that include implementation
   still require a plan and both reviews.
4. **Verify and close.** A proposed login regression test and an executed test have
   different [evidence requirements](../framework/governance/evidence-policy.md).
   [Reports](../src/reporting/) summarize the results. The [closure checks](../src/lifecycle/task-closure.ts)
   evaluate the selected phases and review verdict before the CLI records approval.

## Where the data lives

These are the default paths in a repository **using** Poimen. The
[namespace and storage settings](../src/framework/namespace.ts) determine the actual paths.

| Path | Contents | Git |
| --- | --- | --- |
| `.poimen/` | Generated runtime, workflow contracts, schemas and file generation history | Tracked |
| `.poimen-project/` | Project settings, knowledge and project policies | Tracked |
| `.poimen-local/` | Machine paths, local settings, raw evidence and task history by default | Ignored |

Standalone projects can opt into tracked task history at setup. Multi-repository
workspaces keep task history local and use [repository bindings](../src/workspace/)
to match stable repository IDs to paths on each machine.

## Where to edit

| Change | Start here |
| --- | --- |
| Command, option or terminal output | [CLI definitions](../src/cli-main.ts), [handlers](../src/commands/), [terminal UI](../src/ui/) |
| Agent support | [Adapter architecture](adapter-architecture.md) and [development guide](adapter-development.md) |
| Generated file or upgrade conflict | [File planning, merge and execution](../src/materialization/) |
| Workflow rule or saved data format | [Governance](../framework/governance/), [schemas](../framework/schemas/), [validation](../src/validation/) |
| Agent model or worker selection | [Model routing](../src/models/), [workers](../src/workers/) |

The [CLI package](../package.json) uses Node.js, strict TypeScript and ES modules.
`@inquirer/prompts` handles interactive input and `yaml` reads and writes configuration.
The build compiles TypeScript and [generates standalone validators](../scripts/generate-validators.mjs)
with Ajv. The [tests](../tests/) use Node's built-in test runner.

The separate `poimen-docs` repository builds a static HTML, CSS and JavaScript site
for Cloudflare Pages. Its command reference appears in `site/data/poimen-docs.json`
and `site/index.html`. The docs tests compare documented flags with a saved CLI help
snapshot. [Check against the local build](../CONTRIBUTING.md#contributing-to-the-documentation)
to catch changes since that snapshot. For a new command, add it to the reference
first because the snapshot script only visits commands already listed there.
