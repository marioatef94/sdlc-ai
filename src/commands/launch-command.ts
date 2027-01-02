import type { PoimenCommand } from "../cli-routing.js";
import { CliError } from "../types/index.js";

export function registerLaunch(program: PoimenCommand) {
  program.command("launch").description("Run one explicit agent turn in a private Guarded worker")
    .requiredOption("--session <id>", "local session ID")
    .requiredOption("--generation <n>", "current ownership generation")
    .requiredOption("--agent <id>", "codex, claude-code or gemini-cli")
    .requiredOption("--request <text>", "instructions for this turn")
    .requiredOption("--image <id>", "trusted local worker image pinned by SHA-256 ID")
    .option("--workflow <name>", "iterate, implementation, goal, testing or standalone-test")
    .option("--task <id>", "active task for implementation or testing")
    .option("--goal <id>", "eligible in-progress Goal ID")
    .option("--edit", "allow scoped draft proposals for this turn", false)
    .option("--cli", "use the CLI transport instead of MCP", false)
    .option("--model <id>", "provider model for this turn")
    .action(async options => {
      try {
        const { launch } = await import("../guarded/launch.js");
        await launch(process.cwd(), { ...options, generation: Number(options.generation) });
      } catch (error) {
        throw new CliError(error instanceof Error ? error.message : "Guarded launch failed.");
      }
    });
}
