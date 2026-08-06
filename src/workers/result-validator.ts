import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { ValidationFailure } from "../types/index.js";

const NON_COMPLETING = new Set(["FAIL", "BLOCKED", "UNAVAILABLE"]);

export interface WorkerResultValidationOptions {
  taskRoot: string;
  mandatory: boolean;
  requireToolAudit?: boolean;
}

/** Validate inspectable result evidence. This does not prove native host isolation. */
export function validateWorkerResult(envelope: any, result: any, options: WorkerResultValidationOptions): void {
  const problems: string[] = [];
  if (result.worker !== envelope.worker) problems.push("result worker does not match envelope");
  if (result.invocation_id !== envelope.invocation_id) problems.push("result invocation_id does not match envelope");
  if (result.artifact !== envelope.output_contract?.artifact_reference || !(envelope.required_artifacts ?? []).includes(result.artifact)) problems.push("result artifact does not match the envelope");
  const artifactPath = safeArtifactPath(options.taskRoot, result.artifact, problems);
  if (artifactPath && fs.existsSync(artifactPath)) {
    const actualHash = createHash("sha256").update(fs.readFileSync(artifactPath)).digest("hex");
    if (actualHash !== result.artifact_sha256) problems.push("result artifact_sha256 does not match the artifact");
  } else problems.push("mandatory output artifact is missing");
  if (envelope.integration_binding) {
    if (result.integration_id !== envelope.integration_binding.integration_id) problems.push("result integration_id does not match the binding");
    const allowed = new Set(envelope.integration_binding.allowed_tools ?? []);
    for (const tool of result.tools_invoked ?? []) if (!allowed.has(tool)) problems.push(`invoked tool ${tool} exceeds allowed_tools`);
  } else if (result.integration_id !== null) problems.push("non-integration worker result must use integration_id: null");
  if (options.requireToolAudit && result.evidence_status === "unavailable" && result.status !== "UNAVAILABLE") problems.push("missing runtime tool audit must be UNAVAILABLE");
  if (options.mandatory && NON_COMPLETING.has(result.status)) problems.push(`mandatory worker cannot advance with ${result.status}`);
  if (["incomplete", "blocked", "unavailable"].includes(result.completion_state) && result.status === "PASS") problems.push("PASS requires completion_state: complete");
  if (problems.length) throw new ValidationFailure(problems, "Invalid worker result");
}

export function projectWorkerResponse(result: any): string {
  if (!result?.status || !result?.summary || !result?.artifact) throw new ValidationFailure(["malformed STATUS / SUMMARY / DETAILS projection"], "Invalid worker response");
  return `STATUS: ${result.status}\nSUMMARY: ${result.summary}\nDETAILS: ${result.artifact}`;
}

function safeArtifactPath(root: string, artifact: unknown, problems: string[]): string | undefined {
  if (typeof artifact !== "string" || !artifact) return undefined;
  const rootPath = path.resolve(root);
  const resolved = path.resolve(rootPath, artifact);
  if (resolved !== rootPath && !resolved.startsWith(`${rootPath}${path.sep}`)) {
    problems.push("artifact path escapes the task root");
    return undefined;
  }
  return resolved;
}
