import * as fs from "node:fs";
import * as path from "node:path";
import { knowledgeApprovalState, type KnowledgeApprovalState } from "./approval-drift.js";
import { resolveKnowledgeValidationTarget, type KnowledgeValidationTarget } from "./target-resolver.js";
import { validateKnowledgeRoot, type KnowledgeValidationResult } from "./validator.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText, resolveManagedPath } from "../utils/filesystem.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { sourceChangesSince } from "./source-drift.js";

export type AccessStatus = "absent" | "invalid" | "stale" | "conflicted" | "draft" | "approved";

export interface KnowledgeAccess {
  status: AccessStatus;
  approval: KnowledgeApprovalState;
  validation: KnowledgeValidationResult;
  warnings: string[];
  errors: string[];
  sourceChanges: string[] | null;
  baselineRevision: string | null;
}

export interface KnowledgeAccessOptions {
  /** Guarded sessions use a pinned base and must never inspect checkout drift. */
  inspectCheckout?: boolean;
}

export function assessKnowledge(cwd: string, repositoryId?: string, options: KnowledgeAccessOptions = {}): KnowledgeAccess {
  return assessTarget(resolveKnowledgeValidationTarget(cwd, repositoryId), undefined, options);
}

export function assessTarget(target: KnowledgeValidationTarget, validation = validateKnowledgeRoot(target.targetKnowledgeRoot, target.targetRepositoryId), options: KnowledgeAccessOptions = {}): KnowledgeAccess {
  const { controlRoot, projectDir, targetRepositoryId: id, targetRepositoryPath: root, targetKnowledgeRoot: knowledge } = target;
  const warnings = [...validation.warnings];
  const errors = [...validation.errors];
  let approval: KnowledgeApprovalState;
  try {
    const record = target.selectedByRepositoryId
      ? readBoundedYaml(resolveManagedPath(controlRoot, path.join(projectDir, "project.yaml")))?.workspace?.repos?.find((repo: any) => repo?.id === id)?.knowledge?.approval ?? null
      : undefined;
    approval = knowledgeApprovalState(root, knowledge, id, record, validation);
  } catch { approval = "unknown"; }

  const declared = validation.declared_status;
  let status: AccessStatus;
  // A migration can create the independent snapshots folder before first initialization.
  const contents = fs.existsSync(knowledge) && fs.statSync(knowledge).isDirectory() ? fs.readdirSync(knowledge, { withFileTypes: true }) : [];
  const onlySnapshots = contents.length === 1 && contents[0]?.name === "adopted" && contents[0].isDirectory();
  if (!fs.existsSync(knowledge) || onlySnapshots) {
    status = "absent";
    errors.length = 0;
    warnings.push("No canonical knowledge has been initialized. Use guardrails and verify facts against source.");
  } else if (validation.status !== "valid") status = "invalid";
  else if (declared === "conflicted" || declared === "stale") {
    status = declared;
    errors.push(`Knowledge is ${status}. Reconcile it before use.`);
  } else if (declared === "approved" && approval === "matches-approved") status = "approved";
  else {
    status = "draft";
    if (declared === "approved") warnings.push(`Approval unverified (${approval}). Treat the current revision as draft.`);
    warnings.push("Draft knowledge is unapproved. Verify against source before relying on it.");
  }

  let sourceChanges: string[] | null = null;
  let baselineRevision: string | null = null;
  const discovery = options.inspectCheckout === false ? undefined : discoverNamespace(controlRoot);
  if (discovery?.status === "configured") {
    const file = resolveManagedPath(controlRoot, `${discovery.ns.localDir}/knowledge-refresh/${id}.json`);
    try {
      const baseline = JSON.parse(readBoundedText(file, MAX_REPOSITORY_TEXT_BYTES, "Knowledge baseline"));
      if (typeof baseline.content_revision === "string") baselineRevision = baseline.content_revision;
      if (typeof baseline.source_head === "string") sourceChanges = sourceChangesSince(root, baseline.source_head, discovery.ns, path.relative(fs.realpathSync.native(root), knowledge));
    } catch { /* A missing or unreadable baseline cannot establish freshness. */ }
  }
  if (sourceChanges === null) warnings.push("Source freshness unverified. Check affected source before editing.");
  else if (sourceChanges.length) warnings.push("Source changed since refresh. Reconcile affected facts and propose updates. " + sourceChanges.slice(0, 10).join(", "));
  return { status, approval, validation, warnings, errors, sourceChanges, baselineRevision };
}
