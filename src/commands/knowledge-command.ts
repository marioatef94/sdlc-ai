import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import {
  validateKnowledgeTree,
  type KnowledgeValidationResult,
} from "../knowledge/validator.js";
import type { Deps } from "../types/index.js";

export interface KnowledgeValidateOptions {
  approvalReady: boolean;
  json: boolean;
}

export function runKnowledgeValidateCommand(
  cwd: string,
  options: KnowledgeValidateOptions,
  deps: Pick<Deps, "out">,
): number {
  const root = path.resolve(cwd);
  const discovery = discoverNamespace(root);
  let result: KnowledgeValidationResult;

  if (discovery.status !== "configured") {
    const reason = discovery.status === "conflict"
      ? discovery.reason
      : "No configured Poimen namespace was found in this repository.";
    result = {
      status: "invalid",
      repo_id: "unknown",
      layout: null,
      scan_mode: null,
      coverage: null,
      content_revision: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      artifact_hashes: {},
      errors: [reason],
      warnings: [],
    };
  } else if (!discovery.manifest.identity?.repo.id) {
    result = {
      status: "invalid",
      repo_id: "unknown",
      layout: null,
      scan_mode: null,
      coverage: null,
      content_revision: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      artifact_hashes: {},
      errors: ["The runtime manifest does not declare identity.repo.id."],
      warnings: [],
    };
  } else {
    result = validateKnowledgeTree(
      root,
      discovery.ns.projectDir,
      discovery.manifest.identity.repo.id,
      options.approvalReady,
    );
  }

  if (options.json) {
    deps.out(JSON.stringify(result, null, 2));
  } else {
    renderHuman(result, options.approvalReady, deps.out);
  }
  return result.status === "valid" ? 0 : 1;
}

function renderHuman(
  result: KnowledgeValidationResult,
  approvalReady: boolean,
  out: (line: string) => void,
): void {
  out(`Knowledge validation: ${result.status.toUpperCase()}${approvalReady ? " (approval-ready)" : ""}`);
  out(`Repository: ${result.repo_id}`);
  out(`Layout: ${result.layout ?? "unknown"}  Scan: ${result.scan_mode ?? "unknown"}  Coverage: ${result.coverage ?? "unknown"}`);
  out(`Content revision: ${result.content_revision}`);
  for (const error of result.errors) out(`ERROR: ${error}`);
  for (const warning of result.warnings) out(`WARNING: ${warning}`);
  out(`${result.errors.length} error(s), ${result.warnings.length} warning(s)`);
}
