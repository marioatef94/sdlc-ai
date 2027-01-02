import * as fs from "node:fs";
import * as path from "node:path";
import { applyStaged, resolveManagedPath } from "../utils/filesystem.js";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { CliError, type Deps } from "../types/index.js";
import {
  applyApprove,
  applyAbandon,
  checkApproveEligibility,
  checkAbandonEligibility,
  type TaskClosureManifest,
  type ClosureDecision,
} from "../lifecycle/task-closure.js";
import { parseReviewVerdict, readReviewReport } from "../lifecycle/review-verdict.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { agentSessionEnvironmentMarkers } from "../adapters/registry.js";

export interface ApproveCommandOptions {
  taskId: string;
  disposition: "approve" | "abandon";
  decidedBy: string;
  sourceReference: string;
  reason?: string;
  json: boolean;
  /** The human chose this in their coding agent's choice menu; the agent records it (D-093). */
  agentSession?: boolean;
}

/**
 * `poimen approve --task <task-id> (--approve | --abandon) --decided-by <name> --source-reference <ref>`
 *
 * Human-only terminal task closure. Reuses `task-closure.ts` for all
 * eligibility/mutation logic — this command is only the fs/CLI boundary.
 * Never deletes files, never touches git, never deploys/merges (PG-007/012/013).
 */
/** Environment markers set by supported coding agents; their shells must not record human approval. */
const AGENT_ENVIRONMENT_MARKERS = agentSessionEnvironmentMarkers();

/**
 * Closure is always a human decision. Two channels record it (D-093):
 * - terminal: an interactive terminal outside any coding-agent session, confirmed here;
 * - agent session (`--agent-session`): the human picked Approve or Abandon in their coding
 *   agent's structured choice menu, and the agent records that choice. The record says so
 *   (`channel: agent-session`), the decider must still be a human identity, and the agent
 *   contract forbids using this without an explicit human choice in the same session.
 * Neither channel can prove who is typing; the recorded decider remains an attestation.
 */
export async function assertHumanClosureContext(
  taskId: string,
  deps: Pick<Deps, "isInteractive" | "confirm">,
  env: NodeJS.ProcessEnv = process.env,
  agentSession = false,
): Promise<void> {
  await assertHumanDecisionContext({ command: "poimen approve", decision: "approve or abandon the task", question: `Record the human closure decision for task "${taskId}"?` }, deps, env, agentSession);
}

/** What a human-only command records, for the shared gate's messages. */
export interface HumanDecisionPrompt {
  /** Command name in the "requires an interactive terminal" refusal. */
  command: string;
  /** What the agent asks the human to choose ("approve or abandon the task"). */
  decision: string;
  /** Terminal confirmation question. */
  question: string;
  terminalOnly?: boolean;
}

/** The D-093 human-decision gate shared by every human-only record (task closure, adopted-document approval). */
export async function assertHumanDecisionContext(
  prompt: HumanDecisionPrompt,
  deps: Pick<Deps, "isInteractive" | "confirm">,
  env: NodeJS.ProcessEnv = process.env,
  agentSession = false,
): Promise<void> {
  const marker = AGENT_ENVIRONMENT_MARKERS.find((name) => env[name]);
  if (prompt.terminalOnly && (agentSession || marker)) throw new CliError(prompt.command + " is human-only. Run it in a separate interactive terminal outside the coding-agent session.");
  if (agentSession) return;
  if (marker) throw new CliError(`This is a coding-agent session (${marker}). Ask your agent to ${prompt.decision} for you: it asks you to choose first and records your choice with --agent-session. Or run this command yourself in a normal terminal.`);
  if (!deps.isInteractive()) throw new CliError(`${prompt.command} is human-only and requires an interactive terminal. No files were changed.`);
  if (!await deps.confirm(prompt.question)) throw new CliError("Cancelled. No files were changed.");
}

export async function runApproveCommand(cwd: string, options: ApproveCommandOptions, deps: Pick<Deps, "out" | "now">): Promise<number> {
  const root = path.resolve(cwd);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(options.taskId)) throw new CliError("Invalid task ID.");
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Poimen task closure requires a configured repository.");
  const { ns } = discovery;
  if (discovery.manifest.identity?.mode === "workspace" && discovery.manifest.identity.workspace?.role === "member") {
    throw new CliError("Workspace members cannot own lifecycle task closure. Run this command from the workspace control repo.");
  }
  const manifestRel = `${ns.tasksDir}/${options.taskId}/manifest.yaml`;
  // Rejects a task directory or manifest that is a symlink out of the repository (SEC-04).
  const manifestPath = resolveManagedPath(root, manifestRel);
  if (!fs.existsSync(manifestPath)) {
    throw new CliError(`No manifest found for task "${options.taskId}" at ${manifestRel}.`);
  }
  const manifest = readBoundedYaml(manifestPath) as TaskClosureManifest;
  if (manifest?.task?.id !== options.taskId) {
    throw new CliError(`Task manifest identity mismatch: ${options.taskId}.`);
  }
  const humanReview = (manifest as any)?.approvals?.human_review;
  if (!humanReview || typeof humanReview !== "object") {
    throw new CliError(`Task "${options.taskId}" manifest is missing approvals.human_review; run poimen task dashboard --task ${options.taskId} to see the schema errors.`);
  }
  if (!Array.isArray(humanReview.history)) humanReview.history = [];

  const decision: ClosureDecision = {
    decidedBy: options.decidedBy,
    decidedAt: deps.now(),
    sourceReference: options.sourceReference,
    reason: options.reason,
    channel: options.agentSession ? "agent-session" : "terminal",
  };

  if (options.disposition === "approve") {
    const review = readReviewReport(root, ns.tasksDir, options.taskId);
    const parsed = parseReviewVerdict(review.text);
    const eligibility = checkApproveEligibility(manifest, { verdict: parsed.verdict, problem: parsed.problem, unreadable: review.unreadable });
    if (!eligibility.eligible) {
      report(deps, options.json, { task_id: options.taskId, disposition: "approve", ok: false, reasons: eligibility.reasons });
      return 1;
    }
    const next = applyApprove(manifest, decision);
    applyStaged(root, [{ relPath: manifestRel, content: stringifyYaml(next) }]);
    report(deps, options.json, { task_id: options.taskId, disposition: "approve", ok: true, reasons: [] });
    return 0;
  }

  const eligibility = checkAbandonEligibility(manifest);
  if (!eligibility.eligible) {
    report(deps, options.json, { task_id: options.taskId, disposition: "abandon", ok: false, reasons: eligibility.reasons });
    return 1;
  }
  const next = applyAbandon(manifest, decision);
  applyStaged(root, [{ relPath: manifestRel, content: stringifyYaml(next) }]);
  report(deps, options.json, { task_id: options.taskId, disposition: "abandon", ok: true, reasons: [] });
  return 0;
}

function report(
  deps: Pick<Deps, "out">,
  json: boolean,
  result: { task_id: string; disposition: string; ok: boolean; reasons: string[] },
): void {
  if (json) {
    deps.out(JSON.stringify(result, null, 2));
    return;
  }
  if (result.ok) {
    deps.out(`Task ${result.task_id}: ${result.disposition} recorded.`);
  } else {
    deps.out(`Task ${result.task_id}: ${result.disposition} blocked — ${result.reasons.join("; ")}`);
  }
}
