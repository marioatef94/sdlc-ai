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

Use Iterate for related edits in one conversation. For a new project, complete setup
and create valid indexed knowledge in step 3 first. Draft knowledge is allowed with
a warning. Check draft claims against source. Reconcile stale or conflicting facts
or rescan with the knowledge workflow, then run `poimen knowledge validate`.
Enable a missing agent with `poimen agent add codex` (or the corresponding agent ID).
Run `poimen upgrade` for missing or outdated generated files.

1. In the project root, run `poimen iterate setup --agent codex`. Substitute
   `claude-code` or `gemini-cli` for the other clients. Gemini ACP is unsupported.
2. Review and trust the project hooks in your client, enable them and restart.
   Run `poimen iterate check --agent codex` with the same agent ID. This checks
   project settings only.
3. Start a prompt with `$poimen-iterate Keep the Save button disabled until the form changes`
   in Codex or `/poimen-iterate Keep the Save button disabled until the form changes`
   in Claude Code or Gemini CLI. If the client consumes that command before the hook
   sees it, send `POIMEN_ITERATE_START Keep the Save button disabled until the form changes`
   as a plain message yourself. A missing first-line request stops activation.
4. Follow up naturally, for example “Disable it again after saving.” Say “End Iterate”
   for a final review of the cumulative changes. Start another session explicitly.

Each turn requires a fresh prompt token and a successful shell probe before edits.
The probe confirms only that shell event. Tool hooks must also run. Disabled or
bypassed hooks cannot protect a session. If the launcher cannot find `poimen`,
it requests a block. Restore the client’s PATH or remove just the Iterate entries
from `.codex/hooks.json`, `.claude/settings.json` or `.gemini/settings.json` and restart.

Before editing, the agent runs `poimen iterate status` with `--paths` for each target,
including both sides of a move. This saves the paths reviewed this turn.
The agent makes focused changes and records verification
and proposed knowledge in `.poimen-local/iterate/`. Review proposals before promoting
them through the knowledge workflow. Iterate never starts lifecycle tasks, pushes,
merges or deploys. Take risky or broad changes to Requirements.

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
