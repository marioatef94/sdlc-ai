import { assessTarget, type AccessStatus } from "../knowledge/access.js";
import {
  validateKnowledgeRoot,
  type KnowledgeValidationResult,
} from "../knowledge/validator.js";
import { describeAdoption, listAdoptionSummaries, type AdoptionSummary } from "../knowledge/adoption.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import * as nodePath from "node:path";
import { resolveKnowledgeValidationTarget } from "../knowledge/target-resolver.js";
import type { Deps } from "../types/index.js";

export interface KnowledgeValidateOptions {
  approvalReady: boolean;
  json: boolean;
  repositoryId?: string;
}

export interface KnowledgeValidateCommandResult extends KnowledgeValidationResult {
  access?: AccessStatus;
  approval?: { state: string };
  workspace_id: string | null;
  control_repository_id: string | null;
  target_repository_id: string;
  target_repository_path: string | null;
  target_knowledge_root: string | null;
  validation_ran: boolean;
  /** Existing documentation indexed by `knowledge adopt`; always unverified drafts, never part of approved knowledge. */
  adopted_documents: AdoptionSummary | null;
}

export function runKnowledgeValidateCommand(
  cwd: string,
  options: KnowledgeValidateOptions,
  deps: Pick<Deps, "out">,
): number {
  let result: KnowledgeValidateCommandResult;
  try {
    const target = resolveKnowledgeValidationTarget(cwd, options.repositoryId);
    const validation = validateKnowledgeRoot(
      target.targetKnowledgeRoot,
      target.targetRepositoryId,
      options.approvalReady,
    );
    const access = assessTarget(target, validation);
    result = {
      ...validation,
      access: access.status, approval: { state: access.approval },
      workspace_id: target.workspaceId,
      control_repository_id: target.controlRepositoryId,
      target_repository_id: target.targetRepositoryId,
      target_repository_path: portablePath(target.targetRepositoryPath),
      target_knowledge_root: portablePath(target.targetKnowledgeRoot),
      validation_ran: true,
      adopted_documents: adoptedFor(cwd, target.targetRepositoryId),
    };
  } catch (error) {
    result = invalidResolution(options.repositoryId, error instanceof Error ? error.message : String(error));
  }

  if (options.json) {
    deps.out(JSON.stringify(result, null, 2));
  } else {
    renderHuman(result, options.approvalReady, deps.out);
  }
  return result.status === "valid" ? 0 : 1;
}

function renderHuman(
  result: KnowledgeValidateCommandResult,
  approvalReady: boolean,
  out: (line: string) => void,
): void {
  out(`Knowledge validation: ${result.status.toUpperCase()}${approvalReady ? " (approval-ready)" : ""}`);
  out(`Repository: ${result.target_repository_id}`);
  if (result.workspace_id) out(`Workspace: ${result.workspace_id}  Control repository: ${result.control_repository_id}`);
  if (result.target_knowledge_root) out(`Knowledge root: ${result.target_knowledge_root}`);
  out(`Automated validation: ${result.validation_ran ? "ran" : "not run"}`);
  out(`Layout: ${result.layout ?? "unknown"}  Scan: ${result.scan_mode ?? "unknown"}  Coverage: ${result.coverage ?? "unknown"}`);
  if (result.access) out(`Access: ${result.access} (approval: ${result.approval?.state})`);
  out(`Content revision: ${result.content_revision}`);
  for (const error of result.errors) out(`ERROR: ${error}`);
  for (const warning of result.warnings) out(`WARNING: ${warning}`);
  if (result.adopted_documents) out(`Adopted documentation: ${describeAdoption(result.adopted_documents)}. Adopted documents are not validated or approved by this command.`);
  out(`${result.errors.length} error(s), ${result.warnings.length} warning(s)`);
}

function invalidResolution(repositoryId: string | undefined, reason: string): KnowledgeValidateCommandResult {
  const targetId = repositoryId ?? "unknown";
  return {
    status: "invalid",
    repo_id: targetId,
    workspace_id: null,
    control_repository_id: null,
    target_repository_id: targetId,
    target_repository_path: null,
    target_knowledge_root: null,
    validation_ran: false,
    adopted_documents: null,
    layout: null,
    scan_mode: null,
    coverage: null,
    content_revision: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    artifact_hashes: {},
    errors: [reason],
    warnings: [],
  };
}

function portablePath(value: string): string {
  return value.replaceAll("\\", "/");
}

function adoptedFor(cwd: string, repositoryId: string): AdoptionSummary | null {
  const discovery = discoverNamespace(nodePath.resolve(cwd));
  if (discovery.status !== "configured") return null;
  return listAdoptionSummaries(nodePath.resolve(cwd), discovery.ns.projectDir, repositoryId)[0] ?? null;
}
