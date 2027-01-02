<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/brand/poimen-wordmark-on-dark.png">
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/brand/poimen-wordmark-on-light.png">
    <img alt="Poimen" src=".github/assets/brand/poimen-wordmark-on-light.png" width="560">
  </picture>
</p>

<h1 align="center">Poimen</h1>

<p align="center">Make your AI coding agent work like a careful engineer, with you in charge.</p>

<p align="center">
  <a href="https://poimen.pages.dev"><strong>📖 Read the documentation →</strong></a>
</p>

## What is Poimen?

AI coding agents are fast, but they often skip steps: they guess how your project works,
change more than you asked, and say "done" without proof.

Poimen gives your agent (Claude Code, OpenAI Codex or Gemini CLI) a clear way of working:

- 🧠 **It learns your repository once.** The agent writes short notes about how your project
  works. You review them, and every later task reuses them.
- 🪜 **Every change follows the same steps.** Requirements → Analysis → Plan → Implementation →
  Testing → AI review → your review.
- 📋 **You get a summary after each step:** what changed, what needs your attention, and what
  to do next.
- 🔍 **Claims need proof.** Tests that ran are kept apart from tests that were only planned.
- 👤 **You decide.** Poimen never pushes, merges or deploys, and only you can approve the
  final result.

> **Beta.** Poimen is in public beta. Expect rough edges, and please report them.

## Before you start

You need:

- **Node.js `^22.13.0 || >=23.5.0`**: 22.13 or newer on the 22 line, or 23.5 and newer. Node.js 23.0 to 23.4 is not supported; use a current LTS release. Check with `node --version`.
- **Git**
- **At least one AI coding agent** installed: Claude Code, OpenAI Codex or Gemini CLI.

## Install

<!-- npm-install: replace the "from source" steps below with this block once the package is
published. See RELEASING.md.

```bash
npm install -g poimen@beta
poimen --version
```

To try Poimen without installing it globally: `npx poimen@beta setup`.
-->

Poimen is not on npm yet, so install it from source:

```bash
git clone https://github.com/marioatef94/sdlc-ai.git poimen
cd poimen
npm ci
npm run build
npm link
poimen --version
```

`npm link` makes the `poimen` command available everywhere on your machine.

## Quick start

### 1. Set up your project

Go to the project you want to work on (not the Poimen folder you just cloned) and run setup:

```bash
cd /path/to/your-project
poimen setup
```

Setup asks which AI agents you use, shows every file it will add, and asks before writing.
It does not read your code or start any work. Add `--dry-run` to only preview.

### 2. Check what to do next

```bash
poimen status
```

`status` never changes anything. It tells you what is ready and the exact next command to
run. Use it whenever you are unsure.

### 3. Teach the agent about your repository (once)

Open your AI agent in the project and run:

| Agent | Command |
|---|---|
| Claude Code or Gemini CLI | `/poimen-knowledge --here` |
| OpenAI Codex | `$poimen-knowledge --here` |

The agent asks before it reads your code and again before it writes anything. Read the notes
it creates, then approve them, ask for changes, or decide later. Run this in one agent only.

### 4. Start your first task

Describe the change in your agent:

```text
/poimen-requirements "Show an error message when login fails"
```

(Codex: `$poimen-requirements "..."`)

Poimen creates a local Git branch for the task and works there. Each step ends with a summary and tells you the command for the next step. You run each
step yourself; this is **Manual mode**, the default and the best way to learn Poimen.

### 5. Review and finish

When the AI review is done, the task waits for you. Look at the changes (for example with
`git diff`), then tell your agent to **approve** or **abandon** the task. The agent records
your choice, or you can record it yourself in a terminal:

```bash
poimen approve --task <task-id> --approve --decided-by "Your Name" --source-reference "<PR or ticket>"
```

Poimen does not commit, push or merge. You do that the way you always do.

## Iterate on small changes

Use `$poimen-iterate` in Codex or `/poimen-iterate` in Claude Code and Gemini CLI
for a handoff to a private session. You can also start directly in a separate
terminal. Each launch handles one request. Other conversations stay independent.

Review the recipes in this CLI checkout. Build on a trusted local Docker daemon
from standard input so the project stays out of the build context.

```sh
docker build -t poimen-worker - < framework/guarded/Dockerfile
IMAGE_ID=$(docker image inspect --format '{{.Id}}' poimen-worker)
```

Set the provider key on the host. Use `OPENAI_API_KEY` for `codex`,
`ANTHROPIC_API_KEY` for `claude-code` or `GEMINI_API_KEY` for `gemini-cli`.
Existing desktop sign-ins and personal settings stay separate. The provider
may receive the request, policy, knowledge, task evidence and scoped source.
Use a trusted local image without credentials. The guest has no project mounts
or external network. On the CLI route Codex relies on the container boundary
for scratch commands. MCP is the default.

In a Git repository with a committed base, run

```sh
poimen setup --local
poimen iterate start --agent codex --intent "Disable Save until the form changes" --scope src
poimen iterate list
```

Local setup stores a registration outside the checkout. Repeat `--agent` to
enable a subset. Use `poimen upgrade --local --dry-run` to inspect an upgrade.
Fresh projects can use bundled guardrails before indexing. Verify shared
knowledge against the scoped source. Checkpoint summaries remain drafts.

The baseline is the locally known default branch tip, excluding uncommitted
changes. Use `--branch` to identify a local base if needed. Repeat `--scope`
for each allowed directory or file. Set `SESSION` and `GENERATION` from status.

```sh
poimen launch --agent codex --session "$SESSION" --generation "$GENERATION" --image "$IMAGE_ID" --request "Explain the current Save behavior"
poimen launch --agent codex --session "$SESSION" --generation "$GENERATION" --image "$IMAGE_ID" --edit --request "Disable Save until the form changes"
poimen iterate review --session "$SESSION"
```

Repeat launch for follow-ups. Add `--cli` for the alternate transport.
Both routes enforce scope, ownership, policy and a fresh read of every target
before a proposal. Review business rules and semantic dependencies yourself.
Legacy hooks can redirect or support recovery. They cannot authorize writes.

Implementation requires `--workflow implementation --task <id>` and current
approvals, readiness and writable areas. Goal requires `--workflow goal --goal <id>`
with an eligible in-progress Goal. In a configured project, preview a new Goal
with `poimen goal start --request "Fix empty field parsing" --scope src --criterion "The parser returns an empty list for an empty field" --validation "Run the empty-field regression test" --dry-run`.
Remove `--dry-run` and confirm in a separate terminal to record it. Use
`poimen goal resume --goal <id>` for an existing eligible Goal.
Testing and standalone testing are read-only
for source. A launch cannot approve, transition or finish a task.

### Check, accept and publish

- Preview static HTML with `poimen iterate preview --session "$SESSION" --entry src/index.html`.
- For npm checks, include `--scope package.json` and the required sources in the
  session. Prepare dependencies under `/opt/node_modules` in a trusted image.
  Run `poimen iterate verify --session "$SESSION" --generation "$GENERATION" --image "$IMAGE_ID" --script test`.
  The offline snapshot supports up to 512 text files totaling 8 MiB, each up to
  256 KiB. Hidden files, links and local dependency trees stay out.
- For an app, use the separate renderer recipe with the same dependency layout.
  Build with `docker build -t poimen-preview - < framework/guarded/Preview.Dockerfile`.
  Set `PREVIEW_ID=$(docker image inspect --format '{{.Id}}' poimen-preview)`.
  Run `poimen iterate preview --session "$SESSION" --image "$PREVIEW_ID" --script dev --port 5173`
  for an app listening on port 5173 in the guest. Its browser sends image frames
  to a local viewer. Reload behavior depends on the app. Keep the URL private,
  never enter credentials and stop with Ctrl+C.
- Use `pause`, `resume` or `transfer` to revoke a generation. Use `checkpoint`,
  `undo` and `restore` for pending work. Repeat `--paths` to select the same subset
  for review and acceptance. Supply the digest from review in a human terminal.

```sh
poimen iterate accept --session "$SESSION" --generation "$GENERATION" --digest "$DIGEST"
poimen iterate review --session "$SESSION" --milestone "$MILESTONE"
poimen iterate publish --session "$SESSION" --generation "$GENERATION" --milestone "$MILESTONE" --digest "$PUBLICATION_DIGEST"
poimen iterate sync --session "$SESSION" --milestone "$MILESTONE"
```

Use the milestone ID returned by acceptance and the **new** digest from milestone
review. Publication creates a local review branch. Earlier milestones must be
integrated into the base first. Sync only reports readiness. Choose a quiet
moment to integrate the reviewed branch after saving open buffers.

## Manual or Auto mode

| | Manual (default) | Auto |
|---|---|---|
| **Start with** | `/poimen-requirements "<request>"` | `/poimen-requirements --mode auto "<request>"` |
| **Between steps** | Stops after each step; you run the next one | Continues on its own and shows each summary |
| **Stops for you** | After every step | When it needs an answer, finds a risk, or the scope grows |
| **Final review** | Always yours | Always yours |

Start with Manual mode until you are comfortable with the steps.

## Supported AI agents

| Agent | Command prefix | Example |
|---|---|---|
| Claude Code | `/` | `/poimen-requirements "fix login validation"` |
| OpenAI Codex | `$` | `$poimen-requirements "fix login validation"` |
| Gemini CLI | `/` | `/poimen-requirements "fix login validation"` |

All three are in beta.

## Everyday commands

In your terminal:

| Command | What it does |
|---|---|
| `poimen status` | Shows what is ready and what to do next. Changes nothing |
| `poimen setup` | First-time setup for a project |
| `poimen config` | Shows your current configuration. Changes nothing |
| `poimen agent add <agent>` | Adds another AI agent to the project later |
| `poimen task summary --last` | Shows the latest step summary again |
| `poimen upgrade --dry-run` | Previews updating Poimen's files in your projects after you update Poimen |
| `poimen --help` | Lists every command |

## What Poimen never does

- Push, merge or deploy your code
- Store passwords, tokens or other credentials
- Approve work on your behalf
- Discard your uncommitted changes without asking. If it must, it saves a backup first

## Troubleshooting

| Problem | Try this |
|---|---|
| `poimen: command not found` | Run `npm link` again in the Poimen folder, and check that npm's global `bin` folder is on your `PATH` |
| Errors or warnings that mention the Node.js version | Install a supported Node.js (`^22.13.0 \|\| >=23.5.0`), then check with `node --version` |
| You don't know what to do next | Run `poimen status` |
| You lost a step summary | Run `poimen task summary --last` |

## Update Poimen

```bash
cd poimen
git pull
npm ci
npm run build
poimen upgrade --dry-run --root ~/code
```

The last command previews updates for the projects under `~/code` that already use Poimen.
Run it again without `--dry-run` to apply them.

## Learn more

- [Documentation site](https://poimen.pages.dev): guides, commands and the interactive setup
  walkthrough
- [Advanced topics](docs/advanced.md): workspaces with several repositories, task branches,
  skills, model routing, upgrades and Smart Merge
- [CHANGELOG.md](CHANGELOG.md): what changed in each release
- [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [SUPPORT.md](SUPPORT.md)

## License

Poimen is licensed under the [MIT License](LICENSE).
