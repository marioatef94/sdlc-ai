#!/usr/bin/env node
/**
 * Poimen bootstrap CLI.
 * Thin Commander entry point — all behavior lives in src/commands/**.
 *
 * VERSION SOURCE (single, documented): the CLI's own package.json. The
 * framework's .poimen/poimen.yaml version is reported per-repository in
 * command output, not by --version.
 */
import { Command } from "commander";
import { createRequire } from "node:module";
import { runConfigCommand } from "./commands/config-command.js";
import { runSetupCommand } from "./commands/setup-command.js";
import { runInitCommand } from "./commands/init-command.js";
import { addWorkspaceRepository, bindWorkspaceRepository, configureWorkspaceRepository, connectRepository, connectWorkspace, initWorkspaceRepository, inspectRepository, listWorkspaceRepositories, removeWorkspaceRepository, runAddWorkspaceRepositoryCommand, showWorkspaceRepository, validateWorkspace } from "./commands/workspace-command.js";
import { CliError, Deps } from "./types/index.js";
import { interactiveConfirm, stdinIsInteractive } from "./ui/confirmation.js";
import { probeVersion } from "./utils/process-detection.js";
import { isoNow } from "./utils/timestamps.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

const deps: Deps = {
  confirm: interactiveConfirm,
  isInteractive: stdinIsInteractive,
  now: isoNow,
  probeVersion,
  out: (l) => process.stdout.write(l + "\n"),
  err: (l) => process.stderr.write(l + "\n"),
};

const program = new Command();
program
  .name("poimen")
  .description(
    "Agent-agnostic CLI for configuring and initializing the Poimen AI-assisted engineering delivery framework.\n" +
      "Install Poimen once, then run it from any target repository.\n" +
      "Version source: package.json.",
  )
  .version(pkg.version);

program
  .command("setup")
  .description("Recommended interactive onboarding: choose agents and configure Poimen (does not initialize knowledge).")
  .option("--dry-run", "run the interactive journey and preview changes without writing", false)
  .action(async (opts: { dryRun: boolean }) => {
    process.exitCode = await runSetupCommand(process.cwd(), opts, deps);
  });

program
  .command("config")
  .description("Select an AI coding agent and materialize its Poimen files (preview → human approval → apply).")
  .requiredOption("--agent <agent-id>", "agent id: claude-code, codex, gemini-cli, antigravity-cli, github-copilot")
  .option(
    "--namespace <id>",
    'project namespace (lower-case kebab-case); defaults to "poimen" on first configuration, locked thereafter',
  )
  .option("--mode <mode>", "repository operating mode: standalone or workspace")
  .option("--workspace-role <role>", "workspace role: root or member (default root)")
  .option("--repository-id <id>", "stable repository identity (otherwise inferred)")
  .option("--workspace-id <id>", "stable workspace identity (otherwise inferred when safe)")
  .option("--dry-run", "full preview; writes nothing anywhere (no files, no timestamps)", false)
  .option("--yes", "skip the interactive apply confirmation (documented automation flag; use with care)", false)
  .action(async (opts: { agent: string; namespace?: string; mode?: "standalone" | "workspace"; workspaceRole?: "root" | "member"; repositoryId?: string; workspaceId?: string; dryRun: boolean; yes: boolean }) => {
    process.exitCode = await runConfigCommand(process.cwd(), opts, deps);
  });

program
  .command("init")
  .description("Initialize an already-configured repository: deterministic discovery + draft knowledge (stops for human review).")
  .option("--here", "operate on the current repository (required in this pilot)", false)
  .option("--dry-run", "full preview; writes nothing anywhere", false)
  .option("--refresh", "reconcile existing draft knowledge with current discovery", false)
  .option("--yes", "skip the interactive apply confirmation (documented automation flag; use with care)", false)
  .action(async (opts: { here: boolean; dryRun: boolean; refresh: boolean; yes: boolean }) => {
    process.exitCode = await runInitCommand(process.cwd(), opts, deps);
  });

const workspace = program.command("workspace").description("Manage a configured workspace registry and local child references.");
workspace.command("add-repository").description("Compatibility alias for workspace repository add.").requiredOption("--id <id>").option("--display-name <name>").option("--role <role>").option("--classification <value>").option("--path <path>").option("--dry-run").option("--yes").action(async (o) => { process.exitCode = await addWorkspaceRepository(process.cwd(), o.id, o, !!o.dryRun, !!o.yes, deps); });
workspace.command("connect-repository").requiredOption("--id <id>").requiredOption("--path <path>").option("--dry-run").option("--yes").action(async (o) => { process.exitCode = await connectRepository(process.cwd(), o.id, o.path, !!o.dryRun, !!o.yes, deps); });
workspace.command("validate").action(() => { process.exitCode = validateWorkspace(process.cwd(), deps); });
workspace.command("inspect-repository").requiredOption("--id <id>").action((o) => { process.exitCode = inspectRepository(process.cwd(), o.id, deps); });
const repository = workspace.command("repository").description("Manage read-only registered source repositories owned by this control repository.");
repository.command("add")
  .description("Register a source repository; omit --id in an interactive terminal for guided registration.")
  .option("--id <id>", "stable lower-case kebab-case repository ID")
  .option("--name <name>", "human-readable repository display name")
  .option("--repository-type <type>", "service, web-application, mobile-application, library, infrastructure, design-system, documentation, monolith, or unspecified")
  .option("--classification <value>", "legacy portable classification value")
  .option("--path <path>", "optional machine-local repository path")
  .option("--dry-run")
  .option("--yes")
  .action(async (o) => {
    process.exitCode = await runAddWorkspaceRepositoryCommand(
      process.cwd(),
      { id: o.id, displayName: o.name, repositoryType: o.repositoryType, classification: o.classification, path: o.path },
      !!o.dryRun,
      !!o.yes,
      deps,
    );
  });
repository.command("bind").requiredOption("--id <id>").requiredOption("--path <path>").option("--dry-run").option("--yes").action(async (o) => { process.exitCode = await bindWorkspaceRepository(process.cwd(), o.id, o.path, !!o.dryRun, !!o.yes, deps); });
repository.command("list").action(() => { process.exitCode = listWorkspaceRepositories(process.cwd(), deps); });
repository.command("show").requiredOption("--id <id>").action((o) => { process.exitCode = showWorkspaceRepository(process.cwd(), o.id, deps); });
repository.command("inspect").requiredOption("--id <id>").action((o) => { process.exitCode = inspectRepository(process.cwd(), o.id, deps); });
repository.command("configure").requiredOption("--id <id>").option("--repository-type <type>").option("--architecture-type <type>").option("--business-role <role>").option("--deployment-model <model>").option("--owner <owner>").option("--allow-agent <id>", "allowed repository agent", (v, p: string[]) => [...p, v], []).option("--preferred-agent <id>").option("--relationship <id>", "proposed related repository", (v, p: string[]) => [...p, v], []).option("--build-command <command>").option("--test-command <command>").option("--dry-run").option("--yes").action(async (o) => { process.exitCode = await configureWorkspaceRepository(process.cwd(), o.id, { repositoryType: o.repositoryType, architectureType: o.architectureType, businessRole: o.businessRole, deploymentModel: o.deploymentModel, owner: o.owner, allowedAgents: o.allowAgent, preferredAgent: o.preferredAgent, relationship: o.relationship, buildCommand: o.buildCommand, testCommand: o.testCommand }, !!o.dryRun, !!o.yes, deps); });
repository.command("init").requiredOption("--id <id>").option("--agent <id>").option("--scan <scope>", "full, business, technical, feature, or targeted").option("--depth <depth>", "inventory, standard, or deep").option("--feature <description>", "semantic business or technical feature for AI-assisted discovery").option("--target <selector>", "explicit path, file, knowledge ID, or technical concern", (v, p: string[]) => [...p, v], []).option("--status").option("--resume").option("--refresh").option("--approve-taxonomy").option("--approve-knowledge").option("--session <id>").option("--approved-by <human>").option("--source-reference <reference>").option("--dry-run").option("--yes").action(async (o) => { process.exitCode = await initWorkspaceRepository(process.cwd(), o.id, !!o.dryRun, !!o.yes, deps, { agent: o.agent, scan: o.scan, depth: o.depth, feature: o.feature, targets: o.target, status: !!o.status, resume: !!o.resume, refresh: !!o.refresh, approveTaxonomy: !!o.approveTaxonomy, approveKnowledge: !!o.approveKnowledge, session: o.session, approvedBy: o.approvedBy, sourceReference: o.sourceReference }); });
repository.command("remove").requiredOption("--id <id>").option("--dry-run").option("--yes").action(async (o) => { process.exitCode = await removeWorkspaceRepository(process.cwd(), o.id, !!o.dryRun, !!o.yes, deps); });
program.command("connect").command("workspace").requiredOption("--workspace-id <id>").requiredOption("--workspace-path <path>").option("--dry-run").option("--yes").action(async (o) => { process.exitCode = await connectWorkspace(process.cwd(), o.workspaceId, o.workspacePath, !!o.dryRun, !!o.yes, deps); });

program.parseAsync(process.argv).catch((e: unknown) => {
  if (e instanceof CliError) {
    process.stderr.write(e.message + "\n");
    process.exitCode = e.exitCode;
  } else if (e instanceof Error && e.name === "ExitPromptError") {
    process.stderr.write("Cancelled.\nNo files were changed.\n");
    process.exitCode = 1;
  } else {
    process.stderr.write(`Unexpected error: ${String(e)}\n`);
    process.exitCode = 1;
  }
});
