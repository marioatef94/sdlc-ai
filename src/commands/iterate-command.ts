import type { PoimenCommand } from "../cli-routing.js";
import { installationProblem } from "../iterate/installation.js";
import { checkIterate, setupIterate } from "../iterate/setup.js";
import { CliError } from "../types/index.js";

const agentHelp = "codex, claude-code or gemini-cli";
const trust = "Legacy hooks redirect to private sessions. Use poimen setup --local, poimen iterate start and poimen launch for changes.";
const recovery = "If the launcher is missing, restore poimen on PATH or manually remove only the Poimen Iterate groups from this file and restart.";
const scope = "Static registration check only. Hooks cannot authorize edits or shell commands.";

function configure(action: string, { agent, json }: { agent: string; json: boolean }): void {
  const cwd = process.cwd();
  const problem = installationProblem(cwd, agent);
  if (action === "setup") {
    if (problem) throw new CliError(problem);
    const result = setupIterate(cwd, agent);
    console.log(json ? JSON.stringify({ ...result, instructions: [trust, recovery] })
      : [`${result.changed ? "Installed" : "Already installed"} Iterate hooks in ${result.path}.`, trust, recovery].join("\n"));
    return;
  }
  const result = problem ? { ok: false, problems: [problem] } : checkIterate(cwd, agent);
  console.log(json ? JSON.stringify({ ...result, scope })
    : [result.ok ? "Iterate registrations match." : result.problems.join("\n"), scope].join("\n"));
  if (!result.ok) process.exitCode = 1;
}

export function registerIterate(program: PoimenCommand): void {
  const iterate = program.command("iterate").description("Manage private Guarded sessions and opt-in Iterate hooks");
  for (const action of ["setup", "check"]) {
    iterate.command(action)
      .description(action === "setup" ? "Install legacy handoff hooks without granting edit access" : "Inspect project hook registrations without changing files")
      .requiredOption("--agent <id>", agentHelp)
      .option("--json", "emit JSON")
      .action(options => configure(action, options));
  }
  iterate.command("hook").hide().description("Handle one native hook event from stdin")
    .requiredOption("--agent <id>", agentHelp)
    .action(async ({ agent }) => {
      const { handleIterateHook } = await import("./iterate-hook.js");
      await handleIterateHook(agent);
    });
  const append = (value: string, previous: string[]) => [...previous, value];
  for (const action of ["probe", "status", "record", "end"]) {
    const command = iterate.command(action).description(`Iterate session ${action} (JSON)`);
    if (action === "status" || action === "end") {
      command.option("--token <token>", "session token supplied by the prompt hook")
        .option("--session <id>", "private Guarded session ID")
        .option("--json", "emit JSON (default)");
      if (action === "end") command.option("--generation <number>", "current Guarded ownership generation");
    } else command.hide().requiredOption("--token <token>", "legacy session token");
    if (action === "status") {
      command.option("--paths <path>", "workspace path (repeatable)", append)
        .option("--topics <topic>", "knowledge topic (repeatable)", append);
    }
    if (action === "record") {
      command.requiredOption("--summary <text>", "summary of changes")
        .requiredOption("--verification <text>", "verification results")
        .option("--knowledge <text>", "knowledge updates");
    }
    if (action === "record" || action === "end") command.option("--review <text>", "review findings");
    command.action(async ({ token, ...options }) => {
      if (options.session) {
        if (token || options.review || options.paths?.length || options.topics?.length) {
          throw new CliError("Use --session separately from hook options.");
        }
        if (action === "end" && !options.generation) throw new CliError("Supply --generation to end a private session.");
        const { guardedAction } = await import("./guarded-command.js");
        console.log(JSON.stringify(await guardedAction(process.cwd(), action === "end" ? "end" : "status", options)));
        return;
      }
      if (!token || options.generation) throw new CliError("Specify --session for a private session or --token for the hook runtime.");
      const { runIterateAction } = await import("../iterate/runtime.js");
      console.log(JSON.stringify(runIterateAction(process.cwd(), action, token, options)));
    });
  }
}
