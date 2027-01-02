import { registerGoal } from "./commands/goal-command.js";
import { registerGuarded } from "./commands/guarded-command.js";
import { registerLaunch } from "./commands/launch-command.js";
import { registerIterate } from "./commands/iterate-command.js";
import { phaseSummaryHook } from "./commands/summary-hook.js";
import { readBoundedInput } from "./commands/summary-hook-input.js";
import { PoimenCommand } from "./cli-routing.js";
import { runConfigCommand, runFocusedModelManagement } from "./commands/config-command.js";
import { runSetupCommand } from "./commands/setup-command.js";
import { CliError, type Deps } from "./types/index.js";
import { discoverNamespace } from "./framework/namespace-discovery.js";
import { interactiveConfirm, stderrConfirm, stderrIsInteractive, stdinIsInteractive } from "./ui/confirmation.js";
import { renderError } from "./ui/presenters/error.js";
import { renderWordmark } from "./ui/brand.js";
import { renderCommandBrand } from "./ui/command-brand.js";
import { POIMEN_VERSION } from "./version.js";
import { runUpgradeCommand } from "./commands/upgrade-command.js";
import { interactiveUpgradePrompts } from "./ui/upgrade-prompts.js";
import { probeVersion } from "./utils/process-detection.js";
import { describeUnexpectedError } from "./utils/friendly-error.js";
import { isoNow } from "./utils/timestamps.js";
import { interactiveIntegrationPrompts } from "./ui/integration-prompts.js";
import {
  runAgentListCommand,
  runAgentRemoveCommand,
  runAgentStatusCommand,
  runAgentVerifyCommand,
  runConfigValidateCommand,
  runIntegrationAddCommand,
  runIntegrationRemoveCommand,
  runIntegrationStateCommand,
  runModelListCommand,
  runModelRemoveCommand,
  runModelSetCommand,
  runModelSetGlobalCommand,
  runProfileListCommand,
  runProfileRecommendCommand,
  runProfileStateCommand,
  runRepoEditCommand,
  runIntegrationListCommand,
  runIntegrationStatusCommand,
  runIntegrationDetailStatusCommand,
  runRepoListCommand,
  runRepoRemoveCommand,
  runRepoStateCommand,
} from "./commands/resource-commands.js";
import { runKnowledgeValidateCommand } from "./commands/knowledge-command.js";
import { runKnowledgeRefreshCommand } from "./commands/knowledge-refresh-command.js";
import { runKnowledgeStatusCommand } from "./commands/knowledge-status-command.js";
import { runUninstallCommand } from "./commands/uninstall-command.js";
import { runRepoDiscoverCommand } from "./commands/repo-discover-command.js";
import { runKnowledgeAdoptCommand } from "./commands/knowledge-adopt-command.js";
import { runKnowledgeApproveAdoptedCommand, runKnowledgeRevokeAdoptedCommand } from "./commands/knowledge-adopted-approval-command.js";
import { runKnowledgeSourcesCommand } from "./commands/knowledge-sources-command.js";
import { runStatusCommand } from "./commands/status-command.js";
import { runWorkspaceReadinessCommand, runTaskDashboardCommand } from "./commands/task-view-command.js";
import { runContextResolveCommand } from "./commands/context-command.js";
import { runContextResolvePathsCommand } from "./commands/context-paths-command.js";
import { runKnowledgeReadCommand } from "./commands/knowledge-read-command.js";
import { runMcpCommand } from "./commands/mcp-command.js";
import { resolveTaskRouting, recordTaskRouting } from "./models/runtime.js";
import { parseHostCapabilities } from "./adapters/registry.js";
import { runPhaseChangeEndCommand, runPhaseChangeStartCommand } from "./commands/phase-change-command.js";
import { runTaskBranchCommand } from "./commands/task-branch-command.js";
import { assertHumanClosureContext, runApproveCommand } from "./commands/approve-command.js";
import { colorsEnabled } from "./ui/terminal.js";
import { loadPhaseSummary, renderPhaseSummaryMarkdown, renderPhaseSummaryText } from "./reporting/phase-summary.js";
import { runSkillAddCommand, runSkillListCommand, runSkillRemoveCommand, runSkillMapSetCommand, runSkillMapRemoveCommand, runSkillMapListCommand } from "./skills/skill-commands.js";
import { runInteractiveSelection, terminalSelectionPrompts } from "./lifecycle/interactive-selection.js";
import { createWorkflowSelection } from "./lifecycle/selection.js";
import { interactiveSkillAddPrompts } from "./skills/prompts.js";

// A closed pipe (e.g. `poimen config --dry-run | head`) is a normal way to
// consume long output, not a CLI failure.
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") process.exit(0);
    throw error;
  });
}

// The setup wizard already renders its own equivalent welcome banner.
// Other human-facing commands share this one-time terminal-only introduction.
let commandBrandPrinted = false;
function printCommandBrandOnce(): void {
  if (commandBrandPrinted) return;
  commandBrandPrinted = true;
  if (process.argv[2] === "setup") return;
  const lines = renderCommandBrand(process.argv.slice(2), {
    isTty: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    env: process.env,
  });
  if (lines.length) process.stdout.write(lines.join("\n") + "\n");
}

const deps: Deps = {
  confirm: interactiveConfirm,
  isInteractive: stdinIsInteractive,
  now: isoNow,
  probeVersion,
  out: (line) => { printCommandBrandOnce(); process.stdout.write(`${line}\n`); },
  err: (line) => { printCommandBrandOnce(); process.stderr.write(`${line}\n`); },
  replaceLine: (line) => {
    if (process.stdout.isTTY) {
      process.stdout.write(`\r\x1b[K${line}`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  },
  clearLine: () => {
    if (process.stdout.isTTY) {
      process.stdout.write(`\r\x1b[K`);
    }
  },
};

const program = new PoimenCommand();
program
  .name("poimen")
  .description("Configure Poimen, check readiness, and manage focused resources.")
  .version(POIMEN_VERSION)
  .showHelpAfterError();

program.addHelpText("after", `
Responsibilities:
  poimen setup      Initial setup (interactive terminal; "--quick" skips the experience question)
                    Non-interactive or scripted configuration: poimen config --agent <id> --yes
  poimen config     View and manage existing configuration (read-only dashboard; "config validate")
  poimen status     Inspect readiness and health, and the next recommended action

More:
  poimen --help-all           Also list advanced and internal agent commands
  poimen <command> --help     Options and examples for one command

Examples:
  poimen setup
  poimen status
  poimen agent add claude-code
  poimen repo add --path ../service-a --dry-run
  poimen knowledge adopt --mode index --dry-run
  poimen upgrade --dry-run
`);

program
  .command("setup")
  .description("Initial setup for the current repository (interactive); use config for existing configuration")
  .option("--dry-run", "preview the complete setup without writing", false)
  .option("--local", "register private Guarded sessions without editing the checkout", false)
  .option("--agent <id>", "local agent to enable (repeatable, defaults to all three)", (value, previous = []) => [...previous, value])
  .option("--quick", "use Quick Setup (default namespace) without asking which experience to use", false)
  .action(async (opts: { dryRun: boolean; quick: boolean; local: boolean; agent: string[] }) => {
    if (opts.local) {
      if (opts.quick) throw new CliError("Use --local or --quick separately.");
      const { localSetup } = await import("./guarded/local.js");
      console.log(JSON.stringify(localSetup(process.cwd(), opts)));
      return;
    }
    if (opts.agent?.length) throw new CliError("Use --agent with --local or poimen config.");
    process.exitCode = await runSetupCommand(
      process.cwd(), opts, deps, undefined, undefined, undefined, undefined, interactiveIntegrationPrompts,
    );
  });

registerIterate(program);
registerGuarded(program, deps);
registerLaunch(program);
registerGoal(program, deps);

program.command("uninstall")
  .description("Remove Poimen's framework files from this repository; project data is kept unless you select it")
  .option("--dry-run", "preview exactly what would be removed and kept", false)
  .option("--yes", "confirm the removal without prompting", false)
  .option("--include-data <category>", "also remove selected Poimen project data: knowledge, tasks, configuration, local-state (repeatable)", (value: string, previous: string[] = []) => [...previous, value], [])
  .option("--json", "emit a stable machine-readable result", false)
  .addHelpText("after", `
Only content verified as Poimen-owned is removed; modified or shared files are kept.
Source code, Git branches and worktrees, custom skills, your documentation and other
namespaces are never touched. Safe to repeat after an interruption.

Examples:
  poimen uninstall --dry-run
  poimen uninstall --yes
  poimen uninstall --yes --include-data knowledge --include-data tasks`)
  .action(async (opts: { dryRun: boolean; yes: boolean; includeData: string[]; json: boolean }) => {
    process.exitCode = await runUninstallCommand(process.cwd(), opts, deps);
  });

program.command("upgrade")
  .option("--local", "refresh this private local installation without editing project settings", false)
  .description("Discover configured workspaces, show versions, and upgrade selected workspaces safely")
  .option("--workspace <path>", "upgrade exactly one workspace")
  .option("--root <directory>", "discover direct child workspaces in this directory")
  .option("--all", "select every eligible workspace without prompting for selection", false)
  .option("--dry-run", "preview upgrades without changing files", false)
  .option("--yes", "confirm reviewed updates (requires --all or --workspace)", false)
  .option("--diff", "show a unified diff for each generated-file conflict", false)
  .option("--resolve <path=decision>", "resolve one generated-file conflict: <path>=merge (accept the Smart Merge proposal), <path>=generated, or <path>=keep (repeatable; requires --workspace)",
    (value: string, previous: string[] = []) => [...previous, value])
  .option("--strategy <name>", "smart: apply only verified, guardrail-safe merges; every other conflict still needs a decision")
  .option("--recover", "restore an interrupted upgrade from its journal and backups (requires --workspace)", false)
  .addHelpText("after", [
    "",
    "Interactive Smart Merge: after analyzing every generated file, upgrade prints a summary",
    "(safely merged, unresolved conflicts, special review, unchanged) and offers:",
    "  Accept All Safe Merges (default)   approve only validated safe merges together;",
    "                                     every other file is still decided one by one",
    "  Review & Accept One by One         decide every file individually",
    "  Review Only Unresolved Conflicts   decide only files that are not safe; safe merges",
    "                                     are left unchanged for this run",
    "  Cancel                             write nothing for this workspace",
    "Overlaps, heuristic proposals, adoptions, TOML, malformed files, and guardrail findings",
    "are never bulk-approved. Every run still previews and confirms before writing, with",
    "originals backed up. With --dry-run, --yes, or no terminal, nothing is prompted;",
    "use --strategy smart (verified merges only) or --resolve instead.",
  ].join("\n"))
  .action(async (opts: { local: boolean; workspace?: string; root?: string; all: boolean; dryRun: boolean; yes: boolean; diff: boolean; resolve?: string[]; strategy?: string; recover: boolean }) => {
    if (opts.local) {
      if (opts.workspace || opts.root || opts.all || opts.diff || opts.resolve?.length || opts.strategy || opts.recover) {
        throw new CliError("Use --local in the target repository without workspace or merge options.");
      }
      const { localSetup } = await import("./guarded/local.js");
      console.log(JSON.stringify(localSetup(process.cwd(), opts, true)));
      return;
    }
    process.exitCode = await runUpgradeCommand(process.cwd(), opts, deps, interactiveUpgradePrompts);
  });

program.command("status")
  .description("Inspect readiness and health: blockers, current task and the next action (read-only)")
  .option("--json", "emit a stable machine-readable result", false)
  .addHelpText("after", "\nA successful inspection exits 0 even when the rendered state contains blockers or is not ready.\nUse poimen config validate for deterministic persisted-configuration validation.\n")
  .action((opts: { json: boolean }) => { process.exitCode = runStatusCommand(process.cwd(), deps, opts.json); });

program.command("lifecycle")
  .description("Provider-neutral lifecycle selection tools")
  .command("select")
  .description("Preview and confirm a full or interactive custom workflow; print the selection as JSON")
  .option("--mode <mode>", "manual or auto")
  .option("--phase <phase>", "full or custom")
  .action(async (opts: { mode?: string; phase?: string }) => {
    const mode = opts.mode ?? "manual";
    const phase = opts.phase ?? "full";
    if (mode !== "manual" && mode !== "auto") throw new CliError("--mode requires manual or auto.");
    if (phase !== "full" && phase !== "custom") throw new CliError("--phase requires full or custom.");
    const selection = phase === "custom"
      ? await runInteractiveSelection(mode, deps.isInteractive(), terminalSelectionPrompts, deps.out)
      : createWorkflowSelection("full", mode);
    if (selection) deps.out(JSON.stringify(selection));
    else deps.out("Cancelled. No task was started.");
  });

const workspaceView = program.command("workspace").description("Inspect operational workspace state without lifecycle transitions");
workspaceView.command("readiness")
  .description("Check task repositories, knowledge, agent, integrations, and local state")
  .option("--task <task-id>", "task to inspect; defaults to the sole active task")
  .option("--json", "emit structured readiness", false)
  .action((opts: { task?: string; json: boolean }) => { process.exitCode = runWorkspaceReadinessCommand(process.cwd(), opts.task, opts.json, deps); });

const taskView = program.command("task").description("Task views (read-only) and local task branch provisioning");
taskView.command("dashboard")
  .description("Render the full task dashboard from authoritative task artifacts")
  .requiredOption("--task <task-id>", "task ID")
  .option("--format <format>", "text, json, or html; defaults to text")
  .action((opts: { task: string; format: string }) => {
    const format = opts.format ?? "text";
    if (!["text", "json", "html"].includes(format)) throw new CliError("Task dashboard format must be text, json, or html.");
    process.exitCode = runTaskDashboardCommand(process.cwd(), opts.task, format as "text" | "json" | "html", deps);
  });

taskView.command("summary")
  .description("End-of-phase summary: status, what needs your attention, decisions, risks, changed files by repo, and what to do next")
  .option("--task <task-id>", "task ID (required unless using --last)")
  .option("--last", "recover the latest recorded phase of the most recently updated active task as Markdown", false)
  .option("--phase <phase>", "phase to summarize (default: the most recently recorded phase)")
  .option("--format <format>", "text (coloured when a terminal), markdown (for agent chats), or json; defaults to text")
  .option("--all", "also list machine-local evidence files", false)
  .action((opts: { task?: string; last: boolean; phase?: string; format?: string; all: boolean }) => {
    if (!opts.task && !opts.last) throw new CliError("Required option '--task <task-id>' is missing. Use --last to recover the latest phase instead.");
    if (opts.last && (opts.task || opts.phase || (opts.format && opts.format !== "markdown"))) {
      throw new CliError("--last selects the task and phase and requires Markdown output.");
    }
    const format = opts.last ? "markdown" : opts.format ?? "text";
    if (!["text", "markdown", "json"].includes(format)) throw new CliError("Task summary format must be text, markdown, or json.");
    const summary = loadPhaseSummary(process.cwd(), opts.task, { phase: opts.phase, includeLocal: opts.all });
    deps.out(format === "json" ? JSON.stringify(summary, null, 2) : format === "markdown" ? renderPhaseSummaryMarkdown(summary) : renderPhaseSummaryText(summary, colorsEnabled()));
  });

taskView.command("branch")
  .description("Create the local task branch in each repo; dirty repos wait for an explicit human choice (exit 2)")
  .requiredOption("--task <task-id>", "task ID")
  .requiredOption("--branch <name>", "task branch name")
  .option("--repo-path <repo-id=path>", "repo to branch, bound to a local path (repeatable; default: the current repo)", (value: string, previous: string[] = []) => [...previous, value], [])
  .option("--repo <repo-id=path>", "deprecated alias of --repo-path", (value: string, previous: string[] = []) => [...previous, value], [])
  .option("--base <repo-id=branch>", "override the base branch for one repo (repeatable)", (value: string, previous: string[] = []) => [...previous, value], [])
  .option("--resolve <repo-id=choice>", "dirty-repo choice: carry, stage-and-carry, discard-and-switch, manual-clean (repeatable)", (value: string, previous: string[] = []) => [...previous, value], [])
  .option("--confirm-discard <repo-id>", "required with discard-and-switch: the repo whose tracked changes may be discarded (a patch backup is saved first)", (value: string, previous: string[] = []) => [...previous, value], [])
  .option("--dry-run", "plan only", false)
  .option("--json", "machine-readable output", false)
  .action((opts: { task: string; branch: string; repo: string[]; repoPath: string[]; base: string[]; resolve: string[]; confirmDiscard: string[]; dryRun: boolean; json: boolean }) => {
    process.exitCode = runTaskBranchCommand(process.cwd(), { ...opts, repo: [...opts.repoPath, ...opts.repo] }, deps);
  });

const repo = program.command("repo").description("Manage workspace repository registrations and local bindings");
repo.command("list")
  .description("List every registered workspace repo")
  .option("--json", "emit a stable machine-readable result", false)
  .action((opts: { json: boolean }) => { process.exitCode = runRepoListCommand(process.cwd(), deps, opts.json); });
repo.command("add")
  .description("Register source repos in a workspace control repo (interactive, or one repo from flags with --path)")
  .option("--path <path>", "register one repo non-interactively (no terminal required with --yes)")
  .option("--id <repo-id>", "stable repo ID (default: the repo's Poimen identity, package name, or folder)")
  .option("--display-name <name>", "display name")
  .option("--repo-type <type>", "repo type, e.g. service, web-application, library, unspecified")
  .option("--knowledge-placement <policy>", "target-repo or reference-only")
  .option("--base-branch <branch>", "base branch for task branches")
  .option("--disabled", "register the repo as disabled", false)
  .option("--dry-run", "preview changes without writing", false)
  .option("--yes", "approve the reviewed registration changes", false)
  .action(async (opts: { path?: string; id?: string; displayName?: string; repoType?: string; knowledgePlacement?: string; baseBranch?: string; disabled: boolean; dryRun: boolean; yes: boolean }) => {
    if (!opts.path && (opts.id || opts.displayName || opts.repoType || opts.knowledgePlacement || opts.baseBranch || opts.disabled)) {
      throw new CliError("Repo registration flags require --path.");
    }
    process.exitCode = await runConfigCommand(process.cwd(), {
      agent: [], manageRepos: true, integration: false, manageModels: false,
      dryRun: opts.dryRun, yes: opts.yes,
      ...(opts.path ? { scriptedRepo: {
        path: opts.path, id: opts.id, displayName: opts.displayName,
        repoType: opts.repoType as any, knowledgePlacementPolicy: opts.knowledgePlacement as any,
        baseBranch: opts.baseBranch, enabled: opts.disabled ? false : undefined,
      } } : {}),
    }, deps);
  });
repo.command("discover")
  .description("List Git repositories found under the control repo and optional extra folders (read-only; registers nothing)")
  .option("--root <directory>", "extra folder to scan, anywhere on disk (repeatable)", (value: string, previous: string[] = []) => [...previous, value], [])
  .option("--json", "emit a stable machine-readable result", false)
  .addHelpText("after", `
The scan is bounded (shallow depth, dependency and generated folders skipped) and read-only.
Register what you find with: poimen repo add --path <path>`)
  .action(async (opts: { root: string[]; json: boolean }) => {
    process.exitCode = runRepoDiscoverCommand(process.cwd(), opts, deps);
  });

repo.command("update")
  .description("Update tracked policy or the machine-local binding for one registered repo")
  .argument("<repo-id>")
  .option("--display-name <name>", "tracked display name")
  .option("--repo-type <type>", "tracked repository type")
  .option("--base-branch <branch>", "tracked base branch for local task branches")
  .option("--knowledge-placement <policy>", "target-repo or reference-only")
  .option("--path <path>", "machine-local path binding")
  .option("--dry-run", "preview changes without writing", false)
  .option("--yes", "approve the reviewed configuration change", false)
  .action(async (repoId: string, opts) => {
    process.exitCode = await runRepoEditCommand(process.cwd(), repoId, { ...opts, placement: opts.knowledgePlacement }, deps);
  });
repo.command("enable").description("Enable a registered workspace repository").argument("<repo-id>").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed change", false).action(async (id, opts) => { process.exitCode = await runRepoStateCommand(process.cwd(), id, true, opts, deps); });
repo.command("disable").description("Disable a registered workspace repository").argument("<repo-id>").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed change", false).action(async (id, opts) => { process.exitCode = await runRepoStateCommand(process.cwd(), id, false, opts, deps); });
repo.command("remove").description("Remove only Poimen registration and local binding").argument("<repo-id>").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed removal", false).action(async (id, opts) => { process.exitCode = await runRepoRemoveCommand(process.cwd(), id, opts, deps); });

const agent = program.command("agent").description("Manage enabled AI coding agents");
agent.command("list").description("List catalog and enabled coding agents").option("--json", "emit a stable machine-readable result", false).action((opts: { json: boolean }) => { process.exitCode = runAgentListCommand(process.cwd(), deps, opts.json); });
agent.command("add").description("Enable and materialize a coding agent").argument("<agent-id>").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed change", false).action(async (id, opts) => { process.exitCode = await runConfigCommand(process.cwd(), { agent: [id], manageRepos: false, integration: false, manageModels: false, dryRun: opts.dryRun, yes: opts.yes }, deps); });
agent.command("remove").description("Remove Poimen's agent selection; preserve native user configuration").argument("<agent-id>").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed removal", false).action(async (id, opts) => { process.exitCode = await runAgentRemoveCommand(process.cwd(), id, opts, deps); });
agent.command("status").description("Show specification, materialization, availability, and verification state").argument("[agent-id]").action((id) => { process.exitCode = runAgentStatusCommand(process.cwd(), id, deps); });
agent.command("verify").description("Run an adapter-defined local CLI availability check (not an end-to-end product pilot)").argument("[agent-id]").option("--dry-run", "preview the readiness write", false).option("--yes", "approve the reviewed readiness write", false).action(async (id, opts) => { process.exitCode = await runAgentVerifyCommand(process.cwd(), id, opts, deps); });

const integration = program.command("integration").description("Manage shared integration intent and agent-specific native readiness");
integration.command("list")
  .description("List declarative catalog integrations and project selection")
  .option("--filter <query>", "filter by ID, name, purpose, or capability")
  .action((opts: { filter?: string }) => {
    process.exitCode = runIntegrationListCommand(process.cwd(), opts.filter, deps);
  });
integration.command("add")
  .description("Select project integration intent; native setup remains pending")
  .argument("[integration-id]")
  .option("--connection-id <id>", "logical project connection id (required when this provider already has a connection)")
  .option("--display-name <name>", "human-readable logical connection name")
  .option("--dry-run", "preview changes without writing", false)
  .option("--yes", "approve the reviewed intent changes", false)
  .action(async (integrationId: string | undefined, opts: { connectionId?: string; displayName?: string; dryRun: boolean; yes: boolean }) => {
    if (integrationId) { process.exitCode = await runIntegrationAddCommand(process.cwd(), integrationId, opts, deps); return; }
    process.exitCode = await runConfigCommand(process.cwd(), {
      agent: [], manageRepos: false, integration: true, manageModels: false,
      dryRun: opts.dryRun, yes: opts.yes,
    }, deps, undefined, undefined, {
      ...interactiveIntegrationPrompts,
      action: async () => "select",
    });
  });
integration.command("remove")
  .description("Remove only Poimen project intent; native agent configuration is unchanged")
  .argument("<integration-id>")
  .option("--dry-run", "preview changes without writing", false)
  .option("--yes", "approve the reviewed intent removal", false)
  .action(async (integrationId: string, opts: { dryRun: boolean; yes: boolean }) => {
    process.exitCode = await runIntegrationRemoveCommand(process.cwd(), integrationId, opts, deps);
  });
integration.command("status")
  .description("Show stored agent-native readiness without discovery")
  .argument("[integration-id]")
  .option("--detail", "show the derived desired-state/binding/connectivity/authentication/trust/inventory/conformance/runtime breakdown", false)
  .action((integrationId?: string, opts?: { detail: boolean }) => {
    process.exitCode = opts?.detail
      ? runIntegrationDetailStatusCommand(process.cwd(), integrationId, deps)
      : runIntegrationStatusCommand(process.cwd(), integrationId, deps);
  });
integration.command("enable").description("Enable existing Poimen integration intent").argument("<integration-id>").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed change", false).action(async (id, opts) => { process.exitCode = await runIntegrationStateCommand(process.cwd(), id, true, opts, deps); });
integration.command("disable").description("Disable existing Poimen integration intent").argument("<integration-id>").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed change", false).action(async (id, opts) => { process.exitCode = await runIntegrationStateCommand(process.cwd(), id, false, opts, deps); });

const config = program
  .command("config")
  .description("Configuration dashboard (read-only); with --agent and --yes, the non-interactive setup for scripts and CI")
  .option(
    "--agent <agent-id>",
    "non-interactive setup: AI coding agent to configure (repeatable)",
    (value: string, previous: string[]) => [...previous, value],
    [],
  )
  .option("--namespace <id>", "non-interactive setup: framework namespace (default poimen)")
  .option("--mode <mode>", "non-interactive setup: standalone or workspace")
  .option("--workspace-role <role>", "non-interactive setup: workspace role (root or member)")
  .option("--repo-id <id>", "non-interactive setup: stable repo ID (required when it cannot be inferred with high confidence)")
  .option("--workspace-id <id>", "non-interactive setup: stable workspace ID")
  .option("--base-branch <branch>", "compatibility alias: default task base branch; prefer poimen repo update")
  .option(
    "--context-strategy <strategy>",
    "compatibility alias for existing automation: knowledge-aware or cost-optimized",
  )
  .option(
    "--task-history <storage>",
    "standalone task history storage (local or tracked); set it with this option at first configuration, it is locked afterward (setup has no equivalent)",
  )
  .option("--manage-repos", "compatibility alias: prefer poimen repo add", false)
  .option("--integration", "compatibility alias: prefer poimen integration add", false)
  .option("--manage-models", "compatibility alias: prefer poimen model set", false)
  .option("--dry-run", "preview the non-interactive setup without writing", false)
  .option("--yes", "apply the reviewed non-interactive setup", false)
  .action(async (opts: {
    agent: string[];
    namespace?: string;
    mode?: "standalone" | "workspace";
    workspaceRole?: "root" | "member";
    repoId?: string;
    workspaceId?: string;
    baseBranch?: string;
    contextStrategy?: string;
    taskHistory?: string;
    manageRepos: boolean;
    integration: boolean;
    manageModels: boolean;
    dryRun: boolean;
    yes: boolean;
  }) => {
    process.exitCode = await runConfigCommand(process.cwd(), opts, deps);
  });
config.command("validate").description("Validate persisted tracked and machine-local configuration without writing").option("--json", "emit deterministic machine-readable output", false).action((opts: { json: boolean }) => { process.exitCode = runConfigValidateCommand(process.cwd(), opts.json, deps); });

const model = program.command("model").description("Manage optional machine-local capability-to-model mappings (models are not coding agents)");
model.command("resolve").description("Resolve task capability routing; never executes or verifies a model")
  .requiredOption("--task <task-id>", "active task")
  .requiredOption("--agent <agent-id>", "active coding agent; no cross-agent fallback")
  .requiredOption("--phase <phase>", "active lifecycle phase")
  .option("--worker <worker-id>", "bounded worker")
  .option("--accept-escalation", "deliberately accept the deterministic task-risk capability recommendation", false)
  .option("--source-input <kind>", "Requirements administrative input: file, pasted or external")
  .option("--host-capability <list>", "what the host's native spawn tool exposes: agent-type=<true|false>,effort=<true|false> (unset keeps the adapter default)")
  .option("--json", "machine-readable output", false)
  .action(opts => { const result = resolveTaskRouting(process.cwd(), opts.task, opts.phase, opts.worker, opts.agent, opts.acceptEscalation, opts.sourceInput, parseHostCapabilities(opts.hostCapability)); deps.out(JSON.stringify(result, null, 2)); process.exitCode = result.status === "blocked" ? 1 : 0; });
model.command("record").description("Record honest native completion metadata in ignored task runtime")
  .requiredOption("--task <task-id>", "owning task")
  .requiredOption("--invocation <id>", "resolved local invocation ID")
  .option("--observed-model <model>", "actual model from trustworthy native metadata")
  .option("--observed-provider <provider>", "actual provider from native metadata")
  .option("--evidence <path>", "non-secret native evidence reference")
  .option("--failure <reason>", "native invocation failure")
  .option("--artifacts-validated", "required artifacts and result contract have passed validation", false)
  .option("--json", "machine-readable output", false)
  .action(opts => { const result = recordTaskRouting(process.cwd(), opts.task, opts.invocation, { model: opts.observedModel, provider: opts.observedProvider, evidenceReference: opts.evidence, failure: opts.failure, artifactsValidated: opts.artifactsValidated }, deps.now()); deps.out(JSON.stringify(result, null, 2)); process.exitCode = result.may_finalize ? 0 : 1; });
model.command("list").description("List mappings and evidence state").option("--json", "emit a stable machine-readable result", false).action((opts: { json: boolean }) => { process.exitCode = runModelListCommand(process.cwd(), deps, opts.json); });
model.command("set").description("Interactively map a capability to a model, or set a pending mapping with all arguments").argument("[agent-id]").argument("[capability]").argument("[model]").option("--scope <project|global>", "with all three arguments: machine-local project mapping (default) or machine-global default").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed change", false).addHelpText("after", `
With no arguments, choose a coding agent, capability and discovered or custom model.
New mappings and changed model IDs record pending evidence. Existing mappings offer
Change, Verify (local execution attestation), Remove and Back. With all three arguments,
records pending evidence; it never infers that a model is available.

Coding agent = the native execution/tool environment. Model = its reasoning engine.
Mappings are optional for Workspace Knowledge; the coding agent may use native model selection.`).action(async (agentId: string | undefined, capability: string | undefined, modelId: string | undefined, opts) => {
  const supplied = [agentId, capability, modelId].filter((value) => value !== undefined).length;
  if (supplied === 0) { process.exitCode = await runFocusedModelManagement(process.cwd(), opts, deps); return; }
  if (supplied !== 3) throw new CliError("Provide all three values—<agent-id> <capability> <model>—or omit all values for the interactive journey.");
  const modelScope = opts.scope ?? "project"; if (modelScope !== "project" && modelScope !== "global") throw new CliError("--scope requires project or global.");
  process.exitCode = modelScope === "global"
    ? await runModelSetGlobalCommand(agentId!, capability!, modelId!, opts, deps)
    : await runModelSetCommand(process.cwd(), agentId!, capability!, modelId!, opts, deps);
});
model.command("remove").description("Remove one or all machine-local mappings for an agent").argument("<agent-id>").argument("[capability]").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed removal", false).action(async (agentId, capability, opts) => { process.exitCode = await runModelRemoveCommand(process.cwd(), agentId, capability, opts, deps); });

const profile = program.command("profile").description("Inspect and activate technology profiles");
profile.command("list").description("List catalog profiles and activation state").action(() => { process.exitCode = runProfileListCommand(process.cwd(), deps); });
profile.command("recommend").description("Read-only evidence-based profile recommendation").action(() => { process.exitCode = runProfileRecommendCommand(process.cwd(), deps); });
profile.command("enable").description("Enable tracked profile activation").argument("<profile-id>").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed change", false).action(async (id, opts) => { process.exitCode = await runProfileStateCommand(process.cwd(), id, true, opts, deps); });
profile.command("disable").description("Disable tracked profile activation").argument("<profile-id>").option("--dry-run", "preview changes without writing", false).option("--yes", "approve the reviewed change", false).action(async (id, opts) => { process.exitCode = await runProfileStateCommand(process.cwd(), id, false, opts, deps); });

const skill = program.command("skill").description("Manage custom Poimen skills (global or project scope)");
skill.command("add")
  .description("Import a skill and materialize it to every configured coding agent")
  .option("--scope <global|project>", "skill scope; must be explicit in non-interactive mode")
  .option("--path <path>", "path to a skill directory or SKILL.md/Markdown file")
  .option("--name <name>", "skill name")
  .option("--request <notes>", "optional notes to preserve alongside the skill")
  .option("--policy <on-demand|suggest>", "project routing policy; Require is unavailable")
  .option("--phase <phase>", "suggest in a lifecycle phase; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--path-prefix <path>", "match a repository-relative path prefix; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--topic <topic>", "match an exact task topic; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--allow-model-invocation", "let the coding agent auto-load this skill (default: explicit-only, because imported content is untrusted)", false)
  .option("--source-url <url>", "optional upstream URL recorded as provenance")
  .option("--source-revision <revision>", "optional pinned upstream version or revision recorded as provenance")
  .option("--dry-run", "preview changes without writing", false)
  .option("--yes", "approve the reviewed change", false)
  .action(async (opts: { scope?: string; path?: string; name?: string; request?: string; policy?: string; phase: string[]; pathPrefix: string[]; topic: string[]; sourceUrl?: string; sourceRevision?: string; allowModelInvocation?: boolean; dryRun: boolean; yes: boolean }) => {
    process.exitCode = await runSkillAddCommand(process.cwd(), opts, deps, interactiveSkillAddPrompts);
  });
skill.command("list").description("List global and project custom skills").action(() => {
  process.exitCode = runSkillListCommand(process.cwd(), deps);
});
const skillMap = skill.command("map").description("Inspect or change this project's custom-skill suggestions");
skillMap.command("list").description("List project skill mappings").action(() => { process.exitCode = runSkillMapListCommand(process.cwd(), deps); });
skillMap.command("set").description("Suggest an installed skill in matching phases")
  .argument("<skill-id>")
  .requiredOption("--scope <global|project>", "skill ownership")
  .option("--phase <phase>", "delivery phase; repeatable (required). Also give at least one --path-prefix or --topic", (value: string, previous: string[]) => [...previous, value], [])
  .option("--path-prefix <path>", "repository-relative path prefix; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--topic <topic>", "exact task topic; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--dry-run", "preview mapping", false).option("--yes", "approve reviewed mapping", false)
  .action(async (id, opts) => { process.exitCode = await runSkillMapSetCommand(process.cwd(), id, opts, deps); });
skillMap.command("remove").description("Remove a project mapping without deleting the skill")
  .argument("<skill-id>").requiredOption("--scope <global|project>", "skill ownership")
  .option("--dry-run", "preview removal", false).option("--yes", "approve reviewed removal", false)
  .action(async (id, opts) => { process.exitCode = await runSkillMapRemoveCommand(process.cwd(), id, opts.scope, opts.dryRun, opts.yes, deps); });
skill.command("remove")
  .description("Remove a custom skill and its native materializations")
  .argument("<skill-id>")
  .option("--scope <global|project>", "required when the id exists in both scopes")
  .option("--dry-run", "preview changes without writing", false)
  .option("--yes", "approve the reviewed removal", false)
  .action(async (id: string, opts: { scope?: string; dryRun: boolean; yes: boolean }) => {
    process.exitCode = await runSkillRemoveCommand(process.cwd(), id, opts, deps);
  });

const knowledge = program.command("knowledge").description("Inspect and validate project knowledge");
knowledge.command("validate")
  .description("Validate the configured repository knowledge tree without writing")
  .option("--repo <registered-repository-id>", "select a registered repository by stable ID from a workspace control repository")
  .option("--repository-id <registered-repository-id>", "alias of --repo (kept for compatibility)")
  .option("--approval-ready", "enforce the approval gate, including unresolved-conflict checks", false)
  .option("--json", "emit a stable machine-readable validation result", false)
  .addHelpText("after", `
Without --repo, validates the current configured repository.
In workspace mode, run from the configured control repository and use --repo
to resolve a registered member through its stable ID and machine-local binding.
The member keeps its knowledge/ directory and does not require its own project configuration.`)
  .action((opts: { repo?: string; repositoryId?: string; approvalReady: boolean; json: boolean }) => {
    if (opts.repo && opts.repositoryId && opts.repo !== opts.repositoryId) throw new CliError("--repo and --repository-id name different repositories; use --repo only.");
    process.exitCode = runKnowledgeValidateCommand(process.cwd(), { ...opts, repositoryId: opts.repo ?? opts.repositoryId }, deps);
  });

knowledge.command("refresh")
  .description("Re-validate persisted repository knowledge, demoting changed approved items back to draft")
  .option("--repo <registered-repository-id>", "select a single registered repository by stable ID")
  .option("--all", "refresh every enabled registered repository (or the single configured repository in standalone mode)", false)
  .option("--dry-run", "report what would be demoted without writing anything", false)
  .option("--json", "emit a stable machine-readable refresh result", false)
  .addHelpText("after", `
Refresh never approves knowledge: any previously approved item whose content changed
is demoted to draft and requires a subsequent knowledge-approve run. Unchanged knowledge
causes zero writes. Never provide both --repo and --all.`)
  .action((opts: { repo?: string; all: boolean; dryRun: boolean; json: boolean }) => {
    if (opts.repo && opts.all) throw new CliError("Provide either --repo <repo-id> or --all, not both.");
    process.exitCode = runKnowledgeRefreshCommand(process.cwd(), { repositoryId: opts.repo, all: opts.all, dryRun: opts.dryRun, json: opts.json }, deps);
  });

knowledge.command("status")
  .description("Report, without scanning source, whether a knowledge refresh is recommended")
  .option("--repo <registered-repository-id>", "select a single registered repository by stable ID")
  .option("--all", "report on every enabled registered repository (or the single configured repository in standalone mode)", false)
  .option("--json", "emit a stable machine-readable status result", false)
  .action((opts: { repo?: string; all: boolean; json: boolean }) => {
    process.exitCode = runKnowledgeStatusCommand(process.cwd(), { repositoryId: opts.repo, all: opts.all, json: opts.json }, deps);
  });

knowledge.command("adopt")
  .description("Index existing repository documentation in place, without modifying it")
  .option("--repo <registered-repository-id>", "adopt a registered workspace member's documentation by stable ID")
  .option("--dir <path>", "additional repository-relative documentation directory (repeatable)", (value: string, previous: string[]) => [...previous, value], [] as string[])
  .option("--mode <index|migrate|cancel>", "index in place (recommended), copy into the canonical structure, or cancel")
  .option("--dry-run", "preview the adoption without writing", false)
  .option("--yes", "confirm writing the managed index", false)
  .option("--json", "emit a stable machine-readable result", false)
  .addHelpText("after", `
Existing documents keep their names, content and structure; no Poimen frontmatter is required.
Poimen records them in a managed index as unverified drafts, reported by "poimen status" and
"knowledge status" and used only as selective context. A human can approve a document's exact
content with "knowledge approve-adopted"; a changed, moved or deleted document loses that approval.
Documents that share a title are reported as a warning, not a conflict.
Re-run to detect changed, deleted, moved and duplicate documents.`)
  .action(async (opts: { repo?: string; dir: string[]; mode?: string; dryRun: boolean; yes: boolean; json: boolean }) => {
    process.exitCode = await runKnowledgeAdoptCommand(process.cwd(), { repositoryId: opts.repo, dirs: opts.dir, mode: opts.mode, dryRun: opts.dryRun, yes: opts.yes, json: opts.json }, deps);
  });

knowledge.command("approve-adopted")
  .description("Record your human approval of adopted documents, bound to their exact current content")
  .option("--repo <registered-repository-id>", "approve a registered workspace member's adopted documents by stable ID")
  .option("--path <path>", "adopted document to approve, as listed in the adoption index (repeatable)", (value: string, previous: string[]) => [...previous, value], [] as string[])
  .option("--all", "approve every adopted document that is not a duplicate", false)
  .option("--decided-by <name>", "the human identity making the decision; never an AI identity (required unless --dry-run)")
  .option("--source-reference <ref>", "where the decision was recorded: conversation, PR, ticket (required unless --dry-run)")
  .option("--revision <revision>", "the revision shown by the dry run you reviewed; approval is refused if the documents differ (required with --agent-session)")
  .option("--agent-session", "used by your coding agent to record the choice you made in its Approve menu", false)
  .option("--dry-run", "show the documents, content hashes and revision without recording anything", false)
  .option("--json", "emit a stable machine-readable result", false)
  .addHelpText("after", `
Approval is a human decision, recorded like "poimen approve": confirm it in an interactive terminal
outside any coding-agent session, or let your coding agent record the choice you made in its menu
with --agent-session and the --revision of the dry run you reviewed. Each approval covers one
document's exact content: if it changes, moves or is deleted, it is an unverified draft again, and
re-running "knowledge adopt" drops the stale approval. Documents changed since they were indexed are
refused; re-run "knowledge adopt" first. Withdraw approvals with "knowledge revoke-adopted".`)
  .action(async (opts: { repo?: string; path: string[]; all: boolean; decidedBy?: string; sourceReference?: string; revision?: string; agentSession: boolean; dryRun: boolean; json: boolean }) => {
    // --json keeps stdout a single JSON document: the confirmation prompt moves to stderr.
    const approveDeps: Deps = opts.json ? { ...deps, confirm: stderrConfirm, isInteractive: stderrIsInteractive } : deps;
    process.exitCode = await runKnowledgeApproveAdoptedCommand(process.cwd(), { repositoryId: opts.repo, paths: opts.path, all: opts.all, decidedBy: opts.decidedBy, sourceReference: opts.sourceReference, revision: opts.revision, agentSession: opts.agentSession, dryRun: opts.dryRun, json: opts.json }, approveDeps);
  });

knowledge.command("revoke-adopted")
  .description("Withdraw human approvals of adopted documents; they become unverified drafts again")
  .option("--repo <registered-repository-id>", "select a registered workspace member by stable ID")
  .option("--path <path>", "adopted document whose approval to withdraw (repeatable)", (value: string, previous: string[]) => [...previous, value], [] as string[])
  .option("--all", "withdraw every recorded approval for the repository", false)
  .option("--dry-run", "preview without writing", false)
  .option("--yes", "confirm the reviewed change", false)
  .option("--json", "emit a stable machine-readable result", false)
  .action(async (opts: { repo?: string; path: string[]; all: boolean; dryRun: boolean; yes: boolean; json: boolean }) => {
    process.exitCode = await runKnowledgeRevokeAdoptedCommand(process.cwd(), { repositoryId: opts.repo, paths: opts.path, all: opts.all, dryRun: opts.dryRun, yes: opts.yes, json: opts.json }, opts.json ? { ...deps, confirm: stderrConfirm, isInteractive: stderrIsInteractive } : deps);
  });

knowledge.command("read")
  .description("Read one knowledge document (frontmatter plus whole body or one section); read-only")
  .argument("<doc-id-or-path>")
  .option("--section <heading-id>", "return only this section (the slug of its heading)")
  .option("--repo <registered-repository-id>", "read a registered workspace member's knowledge by stable ID")
  .option("--json", "emit a stable machine-readable result", false)
  .addHelpText("after", `
<doc-id-or-path> is a document id (frontmatter feature/id, else the file name) or a path relative to
the knowledge root. Absolute paths, "..", and symlinks that leave the root are refused. Only indexed
documents are readable. Output is limited to 64 KiB; a larger document is truncated (read a section).

Section ids are slugs of the heading text: inline links keep their text, backticks are dropped,
text is lower-cased, anything that is not a letter, digit, space or hyphen is removed, runs of
spaces/hyphens become one "-", and an empty result is "section". Repeated slugs in one document get
-2, -3, ... in document order. A section is its heading and everything up to the next heading of the
same or higher level (sub-sections included). Headings inside code fences are ignored.`)
  .action((doc: string, opts: { section?: string; repo?: string; json: boolean }) => { process.exitCode = runKnowledgeReadCommand(process.cwd(), doc, opts, deps); });

knowledge.command("sources")
  .description("Show which registered external sources of truth apply to each repository, without contacting providers")
  .option("--repo <registered-repository-id>", "report a single registered repository by stable ID")
  .option("--all", "report every enabled registered repository (the default)", false)
  .option("--json", "emit a stable machine-readable result", false)
  .addHelpText("after", `
Sources are registered in project.yaml external_sources and validated by poimen config validate.
The command reads only local configuration and Git HEADs. Coding agents retrieve each source
live through its logical connection; a recorded baseline is never a cached copy.`)
  .action((opts: { repo?: string; all: boolean; json: boolean }) => {
    process.exitCode = runKnowledgeSourcesCommand(process.cwd(), { repositoryId: opts.repo, all: opts.all, json: opts.json }, deps);
  });

program.command("mcp")
  .description("Serve read-only knowledge tools over MCP (stdio): knowledge_index, knowledge_resolve, knowledge_read")
  .option("--repo <registered-repository-id>", "serve a registered workspace member's knowledge by stable ID")
  .addHelpText("after", `
Read-only: no write tools, no shell, no network. Every read is jailed to the resolved knowledge root
and responses are size-limited. Run it from the repository (or workspace control repository) whose
knowledge should be served; stdout carries protocol messages only.`)
  .action(async (opts: { repo?: string }) => { process.exitCode = await runMcpCommand(process.cwd(), opts); });

const context = program.command("context").description("Resolve deterministic task context without executing a lifecycle phase");
context.command("resolve")
  .description("Resolve and persist index-selected context for one active task phase, or (without --task) read-only knowledge sections for --paths/--topics")
  .option("--task <task-id>", "active task ID (omit for the task-less, read-only form)")
  .option("--paths <path>", "task-less: changed file path to match against path triggers; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--topics <topic>", "task-less: topic to match against topic triggers; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--min-trust <approved|draft|any>", "task-less: lowest trust to return; approved keeps only human-approved knowledge (default any)")
  .option("--with-sections", "task-less: include the text of matching sections (size-limited)", false)
  .option("--repo <registered-repository-id>", "task-less: resolve a registered workspace member's knowledge by stable ID")
  .option("--active-agent <agent-id>", "current native coding agent for routing; never selects another agent")
  .option("--accept-routing-escalation", "deliberately accept the deterministic task-risk capability recommendation", false)
  .option("--host-capability <list>", "what the host's native spawn tool exposes: agent-type=<true|false>,effort=<true|false> (unset keeps the adapter default)")
  .option("--source-input <kind>", "Requirements administrative input: file, pasted or external")
  .option("--phase <phase>", "active phase; defaults to the task manifest")
  .option("--topic <topic>", "topic trigger; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--changed-path <path>", "changed-path trigger; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--role <role-id>", "explicit specialist-role selection; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--agent-context <repo_id:relative_path:reason>", "additional knowledge the coding agent independently loaded; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--worker <worker-id>", "also generate one bounded worker envelope")
  .option("--objective <text>", "bounded worker objective")
  .option("--artifact <path>", "required worker output artifact")
  .option("--read <path>", "allowed worker read path; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--write <path>", "allowed worker write path; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--json", "emit stable machine-readable output", false)
  .addHelpText("after", `
Without --task nothing is written: no manifest, telemetry or envelope. The task-less form matches
--paths against path triggers and --topics against topic triggers of the knowledge index, ranks
with the same deterministic rules, and lists the matching section ids (heading slugs). Bodies are
omitted unless --with-sections is given. Task-only options are refused in the task-less form.`)
  .action((opts) => {
    if (opts.task) {
      if (opts.paths.length || opts.topics.length || opts.withSections || opts.repo || opts.minTrust) throw new CliError("--paths, --topics, --with-sections, --min-trust and --repo belong to the task-less form; with --task use --topic and --changed-path.");
      process.exitCode = runContextResolveCommand(process.cwd(), opts, deps);
      return;
    }
    if (!opts.paths.length && !opts.topics.length) throw new CliError("Provide --task <task-id>, or at least one --paths/--topics for the task-less form. Run: context resolve --help");
    const taskOnly = ["phase", "worker", "objective", "artifact", "role", "agentContext", "activeAgent", "hostCapability", "sourceInput", "topic", "changedPath", "read", "write"].filter((key) => { const value = (opts as any)[key]; return Array.isArray(value) ? value.length : Boolean(value); });
    if (taskOnly.length || opts.acceptRoutingEscalation) throw new CliError("These options need --task and are not valid in the task-less form: " + [...taskOnly, ...(opts.acceptRoutingEscalation ? ["acceptRoutingEscalation"] : [])].join(", "));
    process.exitCode = runContextResolvePathsCommand(process.cwd(), { paths: opts.paths, topics: opts.topics, withSections: opts.withSections, minTrust: opts.minTrust, repo: opts.repo, json: opts.json }, deps);
  });
context.command("phase-start")
  .description("Capture the machine-local pre-write baseline for one lifecycle phase execution")
  .requiredOption("--task <task-id>", "active task ID")
  .requiredOption("--phase <phase>", "lifecycle phase")
  .option("--repo-path <repo-id=path>", "repository root; repeatable and required before Requirements creates a manifest", (value: string, previous: string[]) => [...previous, value], [])
  .option("--repo <repo-id=path>", "deprecated alias of --repo-path", (value: string, previous: string[]) => [...previous, value], [])
  .option("--authorized-write <repo-id=glob>", "approved phase write path/glob; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--resume", "reuse the unfinished baseline for this phase", false)
  .option("--json", "emit stable machine-readable output", false)
  .action((opts) => { process.exitCode = runPhaseChangeStartCommand(process.cwd(), { ...opts, repo: [...(opts.repoPath ?? []), ...(opts.repo ?? [])] }, deps); });
context.command("summary-hook").hide()
  .description("Claude Code hook: show the ended phase summary to the engineer")
  .action(() => {
    const input = process.stdin.isTTY ? undefined : readBoundedInput(0);
    const message = input === undefined ? undefined : phaseSummaryHook(input);
    if (message) deps.out(message);
  });
context.command("phase-end")
  .description("Persist phase file changes and report the ended phase summary and NEXT directive")
  .requiredOption("--task <task-id>", "active task ID")
  .requiredOption("--phase <phase>", "lifecycle phase")
  .requiredOption("--status <status>", "persisted phase status")
  .option("--repo-path <repo-id=path>", "repository root fallback; repeatable", (value: string, previous: string[]) => [...previous, value], [])
  .option("--repo <repo-id=path>", "deprecated alias of --repo-path", (value: string, previous: string[]) => [...previous, value], [])
  .option("--json", "emit stable machine-readable output", false)
  .action((opts) => { process.exitCode = runPhaseChangeEndCommand(process.cwd(), { ...opts, repo: [...(opts.repoPath ?? []), ...(opts.repo ?? [])] }, deps); });

program
  .command("approve")
  .description("Record your closure decision: approve a task awaiting human review, or abandon any task that has no closure decision yet")
  .requiredOption("--task <task-id>", "task ID to close")
  .option("--approve", "record disposition.state: approved (requires human_review.status: pending, a recorded lifecycle selection that satisfies the selection rules, every selected phase completed and passed, no BLOCKED findings; manifests without a recorded selection still need passed testing and ai_review)", false)
  .option("--abandon", "record disposition.state: abandoned (never deletes artifacts, branches, or worktrees)", false)
  .requiredOption("--decided-by <name>", "the human identity making the decision; never an AI identity")
  .requiredOption("--source-reference <ref>", "where the decision was recorded (conversation, PR, ticket)")
  .option("--reason <text>", "free-form justification")
  .option("--json", "emit stable machine-readable output", false)
  .option("--agent-session", "used by your coding agent to record the choice you made in its Approve/Abandon menu", false)
  .action(async (opts: { task: string; approve: boolean; abandon: boolean; decidedBy: string; sourceReference: string; reason?: string; json: boolean; agentSession: boolean }) => {
    if (opts.approve === opts.abandon) {
      throw new CliError("Specify exactly one of --approve or --abandon.");
    }
    // --json keeps stdout a single JSON document: the confirmation prompt moves to stderr.
    const approveDeps: Deps = opts.json ? { ...deps, confirm: stderrConfirm, isInteractive: stderrIsInteractive } : deps;
    await assertHumanClosureContext(opts.task, approveDeps, process.env, opts.agentSession);
    process.exitCode = await runApproveCommand(
      process.cwd(),
      {
        taskId: opts.task,
        disposition: opts.approve ? "approve" : "abandon",
        decidedBy: opts.decidedBy,
        sourceReference: opts.sourceReference,
        reason: opts.reason,
        json: opts.json,
        agentSession: opts.agentSession,
      },
      approveDeps,
    );
  });

function renderFirstRun(): void {
  const wordmark = renderWordmark();
  if (wordmark) {
    deps.out(wordmark);
    deps.out("");
  }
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
    deps.out("  2. In your agent: /poimen-knowledge --here   Build repo knowledge (Codex: $poimen-knowledge)");
    deps.out("  3. In your agent: /poimen-requirements \"<request>\"   Start a task");
  }
  deps.out("");
}

const COMMAND_GROUPS: Record<string, string> = {
  setup: "Getting started", status: "Getting started", config: "Getting started",
  launch: "Daily operations", task: "Daily operations", iterate: "Daily operations", knowledge: "Daily operations", approve: "Daily operations",
  repo: "Resource management", agent: "Resource management", integration: "Resource management",
  model: "Resource management", profile: "Resource management", skill: "Resource management",
  upgrade: "Maintenance", uninstall: "Maintenance",
  mcp: "Daily operations", lifecycle: "Advanced / internal", workspace: "Advanced / internal", context: "Advanced / internal",
};
for (const [name, group] of Object.entries(COMMAND_GROUPS)) {
  const command = program.commandNamed(name);
  command.group(group);
  if (group === "Advanced / internal") command.hide();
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
      renderError(deps, { what: describeUnexpectedError(error), state: [] });
      process.exitCode = 1;
    }
  });
}
