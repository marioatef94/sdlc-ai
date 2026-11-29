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

export interface ApproveCommandOptions {
  taskId: string;
  disposition: "approve" | "abandon";
  decidedBy: string;
  sourceReference: string;
  reason?: string;
  json: boolean;
}

/**
 * `poimen approve --task <task-id> (--approve | --abandon) --decided-by <name> --source-reference <ref>`
 *
 * Human-only terminal task closure. Reuses `task-closure.ts` for all
 * eligibility/mutation logic — this command is only the fs/CLI boundary.
 * Never deletes files, never touches git, never deploys/merges (PG-007/012/013).
 */
/** Environment markers set by supported coding agents; their shells must not record human approval. */
const AGENT_ENVIRONMENT_MARKERS = ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CODEX_SANDBOX", "CODEX_SANDBOX_NETWORK_DISABLED", "CODEX_THREAD_ID", "GEMINI_CLI"];

/**
 * Closure is human-only. The boundary is enforced mechanically where possible:
 * an interactive terminal, no coding-agent environment, and the task ID typed back.
 * It cannot prove who is typing; the recorded decider remains an attestation.
 */
export async function assertHumanClosureContext(
  taskId: string,
  deps: Pick<Deps, "isInteractive" | "confirm">,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const marker = AGENT_ENVIRONMENT_MARKERS.find((name) => env[name]);
  if (marker) throw new CliError(`poimen approve is human-only and was started inside a coding-agent session (${marker}). Run it yourself in a normal terminal.`);
  if (!deps.isInteractive()) throw new CliError("poimen approve is human-only and requires an interactive terminal. No files were changed.");
  if (!await deps.confirm(`Record the human closure decision for task "${taskId}"?`)) throw new CliError("Cancelled. No files were changed.");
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
  const manifest = parseYaml(fs.readFileSync(manifestPath, "utf8")) as TaskClosureManifest;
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
  };

  if (options.disposition === "approve") {
    const eligibility = checkApproveEligibility(manifest);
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
