#!/usr/bin/env node
import { Command } from "commander";
import { createRequire } from "node:module";
import { runConfigCommand } from "./commands/config-command.js";
import { runSetupCommand } from "./commands/setup-command.js";
import { CliError, type Deps } from "./types/index.js";
import { discoverNamespace } from "./framework/namespace-discovery.js";
import { interactiveConfirm, stdinIsInteractive } from "./ui/confirmation.js";
import { renderError } from "./ui/presenters/error.js";
import { createTerminalPresentation } from "./ui/terminal.js";
import { probeVersion } from "./utils/process-detection.js";
import { isoNow } from "./utils/timestamps.js";
import { interactiveIntegrationPrompts } from "./ui/integration-prompts.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

// A closed pipe (e.g. `poimen config --dry-run | head`) is a normal way to
// consume long output, not a CLI failure.
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") process.exit(0);
    throw error;
  });
}

const deps: Deps = {
  confirm: interactiveConfirm,
  isInteractive: stdinIsInteractive,
  now: isoNow,
  probeVersion,
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};

const program = new Command();
program
  .name("poimen")
  .description("Configure Poimen workspaces, AI coding agents, and repos.")
  .version(pkg.version)
  .showHelpAfterError();

program.addHelpText("after", `
Examples:
  poimen setup
  poimen config --agent claude-code --yes
`);

program
  .command("setup")
  .description("Configure Poimen, a workspace, AI coding agents, and repos")
  .option("--dry-run", "preview the complete setup without writing", false)
  .action(async (opts: { dryRun: boolean }) => {
    process.exitCode = await runSetupCommand(
      process.cwd(), opts, deps, undefined, undefined, undefined, undefined, interactiveIntegrationPrompts,
    );
  });

program
  .command("config")
  .description("View or change Poimen configuration")
  .option(
    "--agent <agent-id>",
    "enable an AI coding agent; repeat to enable several",
    (value: string, previous: string[]) => [...previous, value],
    [],
  )
  .option("--namespace <id>", "framework namespace (lower-case kebab-case)")
  .option("--mode <mode>", "repo operating mode: standalone or workspace")
  .option("--workspace-role <role>", "workspace role: root or member")
  .option("--repo-id <id>", "stable repo identity")
  .option("--workspace-id <id>", "stable workspace identity")
  .option("--manage-repos", "interactively register workspace repos", false)
  .option("--integration", "open interactive integration management", false)
  .option("--manage-models", "interactively configure machine-local model mappings", false)
  .option("--dry-run", "preview changes without writing", false)
  .option("--yes", "approve the reviewed configuration changes", false)
  .action(async (opts: {
    agent: string[];
    namespace?: string;
    mode?: "standalone" | "workspace";
    workspaceRole?: "root" | "member";
    repoId?: string;
    workspaceId?: string;
    manageRepos: boolean;
    integration: boolean;
    manageModels: boolean;
    dryRun: boolean;
    yes: boolean;
  }) => {
    process.exitCode = await runConfigCommand(process.cwd(), opts, deps);
  });

function renderFirstRun(): void {
  const terminal = createTerminalPresentation();
  deps.out(terminal.wordmark());
  deps.out(terminal.line("muted", "AI-assisted engineering delivery"));
  deps.out("");
  let configured = false;
  try {
    configured = discoverNamespace(process.cwd()).status === "configured";
  } catch {
    configured = false;
  }
  if (configured) {
    deps.out("This repo is configured. View current state:  poimen config");
  } else {
    deps.out("Poimen configures your AI coding agents and runs every change");
    deps.out("through a traceable, evidence-driven engineering lifecycle.");
    deps.out("This repo is not configured yet.");
    deps.out("");
    deps.out("Get started");
    deps.out("  1. poimen setup                     Configure agents and identity");
    deps.out("  2. <agent>: <namespace>-init        Initialize repo knowledge");
    deps.out("  3. <agent>: <namespace>-requirements   Begin the lifecycle");
  }
  deps.out("");
}

if (process.argv.length === 2) {
  if (process.stdout.isTTY) renderFirstRun();
  program.outputHelp();
} else {
  program.parseAsync(process.argv).catch((error: unknown) => {
    if (error instanceof CliError) {
      renderError(deps, {
        what: error.message,
        state: error.state === undefined ? [] : [error.state],
      });
      process.exitCode = error.exitCode;
    } else if (error instanceof Error && error.name === "ExitPromptError") {
      deps.err("Cancelled. No files were changed.");
      process.exitCode = 1;
    } else {
      renderError(deps, { what: String(error), state: [] });
      process.exitCode = 1;
    }
  });
}
