#!/usr/bin/env node
import { Command } from "commander";
import { createRequire } from "node:module";
import { runConfigCommand } from "./commands/config-command.js";
import { runSetupCommand } from "./commands/setup-command.js";
import { CliError, type Deps } from "./types/index.js";
import { interactiveConfirm, stdinIsInteractive } from "./ui/confirmation.js";
import { probeVersion } from "./utils/process-detection.js";
import { isoNow } from "./utils/timestamps.js";
import { interactiveIntegrationPrompts } from "./ui/integration-prompts.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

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
  .option("--manage-integrations", "interactively configure and verify integrations", false)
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
    manageIntegrations: boolean;
    manageModels: boolean;
    dryRun: boolean;
    yes: boolean;
  }) => {
    process.exitCode = await runConfigCommand(process.cwd(), opts, deps);
  });

if (process.argv.length === 2) {
  if (process.stdout.isTTY) {
    process.stdout.write("POIMEN\nAI-assisted engineering delivery\n\nSet up a workspace and its repos.\n\n");
  }
  program.outputHelp();
} else {
  program.parseAsync(process.argv).catch((error: unknown) => {
  if (error instanceof CliError) {
    process.stderr.write(`ERROR  ${error.message}\n`);
    process.exitCode = error.exitCode;
  } else if (error instanceof Error && error.name === "ExitPromptError") {
    process.stderr.write("Cancelled.\nNo files were changed.\n");
    process.exitCode = 1;
  } else {
    process.stderr.write(`ERROR  ${String(error)}\n`);
    process.exitCode = 1;
  }
  });
}
