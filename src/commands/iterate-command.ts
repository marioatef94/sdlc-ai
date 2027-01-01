import type { PoimenCommand } from "../cli-routing.js";
import { installationProblem } from "../iterate/installation.js";
import { checkIterate, setupIterate } from "../iterate/setup.js";
import { CliError } from "../types/index.js";

const agentHelp = "codex, claude-code or gemini-cli";
const trust = "Review the commands, trust the project and approve the hooks in your client, then restart it and run Iterate's live probe.";
const recovery = "If the launcher is missing, restore poimen on PATH or manually remove only the Poimen Iterate groups from this file and restart.";
const scope = "Static project and hook checks only. Verify trust in the client. The probe confirms one shell event.";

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
  const iterate = program.command("iterate").description("Install and inspect opt-in Iterate hooks");
  for (const action of ["setup", "check"]) {
    iterate.command(action)
      .description(action === "setup" ? "Install project hooks without granting trust" : "Inspect project hook registrations without changing files")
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
    const command = iterate.command(action).description(`Iterate session ${action} (JSON)`)
      .requiredOption("--token <token>", "session token supplied by the prompt hook");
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
      const { runIterateAction } = await import("../iterate/runtime.js");
      console.log(JSON.stringify(runIterateAction(process.cwd(), action, token, options)));
    });
  }
}
