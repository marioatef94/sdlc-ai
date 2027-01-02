import type { PoimenCommand } from "../cli-routing.js";
import { installation } from "../guarded/local.js";
import { authority, guardPath, parseChanges, requireClient } from "../guarded/policy.js";
import { runSession, type SessionAction, type SessionOptions } from "../guarded/session.js";
import { CliError, type Deps } from "../types/index.js";
import { assertHumanDecisionContext } from "./approve-command.js";
import { readBoundedInput } from "./summary-hook-input.js";

type Action = Exclude<SessionAction, "write"> | "propose" | "preview" | "sync" | "verify";
interface Flags {
  session?: string;
  generation?: string;
  agent?: string;
  intent?: string;
  scope?: string[];
  paths?: string[];
  branch?: string;
  label?: string;
  checkpoint?: string;
  expectedCheckpoint?: string;
  milestone?: string;
  digest?: string;
  entry?: string;
  port?: string;
  image?: string;
  script?: string;
}

const descriptions = {
  start: "Start a private session at a Git branch tip",
  list: "List local sessions for this repository",
  propose: "Read a JSON array of text changes from stdin into a private checkpoint",
  checkpoint: "Save a named checkpoint",
  pause: "Suspend the session and revoke its current writer",
  resume: "Revalidate the session and issue a fresh generation",
  transfer: "Hand the private draft to another enabled agent",
  restore: "Restore a compatible private checkpoint",
  undo: "Revert selected pending paths or all pending changes",
  review: "Review exact pending changes or prepare a milestone for publication",
  accept: "Accept the reviewed paths locally",
  publish: "Create a local review branch for a reviewed accepted milestone",
  discard: "Archive the session and discard pending work",
  verify: "Run a scoped npm script in a disposable offline worker",
  preview: "Inspect a private draft on loopback",
  sync: "Inspect local integration readiness without changing the checkout",
};

export function registerGuarded(program: PoimenCommand, deps: Deps) {
  const iterate = program.commandNamed("iterate");
  const append = (value: string, prior: string[]) => [...prior, value];
  for (const action of Object.keys(descriptions) as (keyof typeof descriptions)[]) {
    const cmd = iterate.command(action).description(descriptions[action]).option("--json", "emit JSON (default)");
    if (action !== "list" && action !== "start") cmd.requiredOption("--session <id>", "session ID");
    if (!["start", "list", "review", "preview", "sync"].includes(action)) {
      cmd.requiredOption("--generation <number>", "current ownership generation");
    }
    if (action === "start" || action === "transfer") cmd.requiredOption("--agent <id>", "enabled agent receiving ownership");
    if (action === "start") {
      cmd.requiredOption("--intent <text>", "purpose of the session")
        .option("--scope <path>", "allowed path or directory (required, repeatable)", append)
        .option("--branch <name>", "explicit local base branch");
    }
    if (action === "propose") cmd.requiredOption("--expected-checkpoint <id>", "checkpoint used to prepare the changes");
    if (action === "restore") cmd.requiredOption("--checkpoint <id>", "checkpoint to restore");
    if (action === "checkpoint" || action === "propose") cmd.option("--label <text>", "checkpoint name");
    if (["review", "accept", "undo"].includes(action)) cmd.option("--paths <path>", "select a pending path (repeatable)", append);
    if (action === "review") cmd.option("--milestone <id>", "prepare a new local branch for an accepted milestone");
    if (action === "publish" || action === "sync") cmd.requiredOption("--milestone <id>", "accepted milestone");
    if (action === "accept" || action === "publish") cmd.requiredOption("--digest <hash>", "exact digest returned by review");
    if (action === "verify") cmd.requiredOption("--script <name>", "npm script to run")
      .requiredOption("--image <id>", "trusted local worker image pinned by SHA-256 ID");
    if (action === "preview") cmd.option("--entry <path>", "static file to preview")
      .option("--script <name>", "offline application preview npm script")
      .option("--image <id>", "local preview renderer image pinned by SHA-256 ID")
      .option("--port <n>", "application port inside the isolated renderer");
    cmd.action(async flags => {
      const result = await guardedAction(process.cwd(), action, flags, deps);
      if (result !== undefined) deps.out(JSON.stringify(result));
    });
  }
}

function changesFromInput() {
  const input = process.stdin.isTTY ? undefined : readBoundedInput(0, 2 * 1024 * 1024, 2000);
  if (!input) throw new CliError("Pipe a JSON array of changes up to 2 MiB to stdin.");
  try { return parseChanges(JSON.parse(input)); }
  catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError("Invalid proposal JSON.");
  }
}

export async function guardedAction(cwd: string, action: Action, flags: Flags, deps?: Deps): Promise<unknown> {
  try {
    const project = installation(cwd);
    const { root, storage } = project;
    const { session, generation, intent, branch, label, checkpoint, milestone, digest } = flags;
    const paths = flags.paths?.length ? flags.paths : undefined;
    if (milestone && paths) throw new CliError("Review either pending paths or an accepted milestone.");
    if (generation !== undefined && !/^[1-9][0-9]*$/.test(generation)) throw new CliError("Invalid ownership generation.");
    const scope = flags.scope?.map(file => file.replace(/\/$/, ""));
    if (action === "start" && !scope?.length) throw new CliError("Supply at least one --scope path.");
    for (const path of scope ?? []) if (path !== ".") guardPath(project, path);
    const owner = action === "start" ? requireClient(project, flags.agent) : undefined;
    const to = action === "transfer" ? requireClient(project, flags.agent) : undefined;
    const options: SessionOptions = {
      role: "host", session, generation: generation ? Number(generation) : undefined,
      intent, scope, branch, owner, to, label, paths, checkpoint, milestone, digest,
      expectedCheckpoint: flags.expectedCheckpoint,
      policyRevision: "inspection", validate: () => { throw new CliError("Refresh policy before editing."); },
    };
    if (action === "verify") {
      const { verifySnapshot } = await import("../guarded/verify.js");
      const result = await verifySnapshot(root, session!, Number(generation), flags.image!, flags.script!);
      if (result.code !== 0) process.exitCode = 1;
      return result;
    }
    if (action === "preview") {
      if (flags.script || flags.image || flags.port) {
        if (flags.entry || !flags.script || !flags.image || !flags.port) throw new CliError("For an application supply --script, --image and --port together without --entry.");
        const { appPreview } = await import("../guarded/app-preview.js");
        return await appPreview(root, session!, flags.image, flags.script, Number(flags.port));
      }
      if (!flags.entry) throw new CliError("Supply --entry for a static preview.");
      const { runPreview } = await import("../guarded/preview.js");
      return await runPreview(root, session!, flags.entry!);
    }
    if (action === "sync") {
      const { syncPlan } = await import("../guarded/sync.js");
      return syncPlan(root, runSession(root, storage, "status", options).status!, milestone!);
    }
    if (action === "propose") options.changes = changesFromInput();
    if (["accept", "publish", "transfer", "discard"].includes(action)) {
      if (!deps) throw new CliError("A human decision is required.");
      const status = runSession(root, storage, "status", options).status!;
      if (options.generation !== status.generation) throw new CliError("Stale ownership generation.");
      options.expectedCheckpoint = status.checkpoint;
      const target = to ?? digest ?? JSON.stringify(status.pending);
      if (digest !== undefined && !/^[0-9a-f]{64}$/.test(digest)) throw new CliError("Supply the exact review digest.");
      await assertHumanDecisionContext({
        terminalOnly: true, command: "poimen iterate " + action, decision: action + " this session",
        question: "Confirm " + action + " for session " + status.session + " (" + target + ")?",
      }, deps);
    }
    if (!["list", "status", "pause", "discard", "end"].includes(action)) {
      const fresh = installation(root);
      if (fresh.project !== project.project) throw new CliError("Project identity changed.");
      if (to) requireClient(fresh, to);
      const policy = authority(fresh, scope ?? paths);
      options.validate = policy.validate;
      options.policyRevision = policy.policyRevision;
      options.checkPolicy = () => {
        const active = installation(root);
        if (active.project !== project.project || authority(active, scope ?? paths).policyRevision !== policy.policyRevision) {
          throw new CliError("Project or policy changed. Review the current session before continuing.");
        }
      };
    }
    return runSession(root, storage, action === "propose" ? "write" : action, options);
  } catch (error) {
    if (error instanceof CliError) throw error;
    const failure = new CliError(error instanceof Error ? error.message : "Guarded action failed.");
    if (action === "publish") failure.state = "Check Iterate status for the recorded publication outcome. The checkout was not synchronized.";
    throw failure;
  }
}
