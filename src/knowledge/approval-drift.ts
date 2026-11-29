import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { validateKnowledgeRoot } from "./validator.js";

export type KnowledgeApprovalState = "matches-approved" | "changed-since-approval" | "not-approved" | "unknown";

/**
 * Compare persisted knowledge with the content revision recorded when a human approved it.
 * Read-only. `content_revision` is the semantic identity the approval workflow records; it is
 * stable across the draft -> approved status change, so it is the comparable value.
 */
export function knowledgeApprovalState(repoRoot: string, knowledgeRoot: string, repositoryId: string): KnowledgeApprovalState {
  const discovery = discoverNamespace(repoRoot);
  if (discovery.status !== "configured") return "unknown";
  let project: any;
  try {
    project = parseYaml(fs.readFileSync(path.join(repoRoot, discovery.ns.projectDir, "project.yaml"), "utf8"));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "not-approved" : "unknown";
  }
  const approval = project?.onboarding?.knowledge_approval;
  if (!approval || (approval.repo_id && approval.repo_id !== repositoryId)) return "not-approved";
  const approvedRevision = typeof approval.content_revision === "string" ? approval.content_revision : null;
  if (!approvedRevision) return "unknown";
  const currentRevision = validateKnowledgeRoot(knowledgeRoot, repositoryId, false).content_revision;
  return currentRevision === approvedRevision ? "matches-approved" : "changed-since-approval";
}
