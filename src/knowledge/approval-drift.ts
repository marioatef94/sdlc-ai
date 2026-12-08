import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { validateKnowledgeRoot } from "./validator.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export type KnowledgeApprovalState = "matches-approved" | "changed-since-approval" | "not-approved" | "unknown";

/**
 * Compare persisted knowledge with the content revision recorded when a human approved it.
 * `approvalRecord` is the authoritative record when the caller knows it (a workspace member's
 * approval lives in the control repo under `workspace.repos[].knowledge.approval`); otherwise
 * the repository's own `onboarding.knowledge_approval` is read.
 * Read-only. `content_revision` is the semantic identity the approval workflow records; it is
 * stable across the draft -> approved status change, so it is the comparable value.
 */
export function knowledgeApprovalState(repoRoot: string, knowledgeRoot: string, repositoryId: string, approvalRecord?: unknown): KnowledgeApprovalState {
  let approval: any = approvalRecord;
  if (approval === undefined) {
    const discovery = discoverNamespace(repoRoot);
    if (discovery.status !== "configured") return "unknown";
    let project: any;
    try {
      project = readBoundedYaml(path.join(repoRoot, discovery.ns.projectDir, "project.yaml"));
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT" ? "not-approved" : "unknown";
    }
    approval = project?.onboarding?.knowledge_approval;
  }
  if (!approval || typeof approval !== "object" || (approval.repo_id && approval.repo_id !== repositoryId)) return "not-approved";
  const approvedRevision = typeof approval.content_revision === "string" ? approval.content_revision : null;
  if (!approvedRevision) return "unknown";
  const validation = validateKnowledgeRoot(knowledgeRoot, repositoryId, false);
  // Invalid knowledge is never treated as matching an approval, even if its revision hash matches.
  if (validation.status === "invalid") return "unknown";
  return validation.content_revision === approvedRevision ? "matches-approved" : "changed-since-approval";
}
