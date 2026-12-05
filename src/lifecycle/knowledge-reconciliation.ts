export type KnowledgeReconciliationStage = "plan" | "implementation" | "testing" | "review";

export interface KnowledgeReconciliationCheck {
  status: "valid" | "invalid";
  stage: KnowledgeReconciliationStage;
  findings: string[];
}

/**
 * Runtime semantic validation for the task-coupled knowledge contract.
 * JSON Schema validates shape; this verifies the cross-field Plan/Implementation
 * agreement consumed by Implementation, Testing, and independent Review.
 *
 * Supports two shapes of `repository_knowledge_impact`:
 * - flat (standalone / single-repo): the legacy `required`/`affected_documents`/`reason` fields.
 * - `repos[]` (workspace / multi-repo): one entry per affected repo, each validated and
 *   reconciled independently. A task must not be reported as reconciled while any
 *   required repo's reconciliation is missing or failed.
 */
export function validateKnowledgeReconciliation(
  task: any,
  stage: KnowledgeReconciliationStage,
): KnowledgeReconciliationCheck {
  const findings: string[] = [];
  const impact = task?.repository_knowledge_impact;
  if (!impact || typeof impact !== "object") {
    findings.push("Plan must record repository_knowledge_impact with required and affected_documents.");
    return result(stage, findings);
  }

  if (Array.isArray(impact.repos) && impact.repos.length > 0) {
    validateMultiRepo(task, impact.repos, stage, findings);
    return result(stage, findings);
  }

  if (typeof impact.required !== "boolean" || !Array.isArray(impact.affected_documents)) {
    findings.push("Plan must record repository_knowledge_impact with required and affected_documents.");
    return result(stage, findings);
  }

  const affected = normalizedPaths(impact.affected_documents, "repository_knowledge_impact.affected_documents", findings);
  if (typeof impact.reason !== "string" || !impact.reason.trim()) {
    findings.push("repository_knowledge_impact.reason must explain the stable-fact decision.");
  }
  if (impact.required && affected.length === 0) {
    findings.push("A required repository knowledge impact must name at least one affected document.");
  }
  if (!impact.required && affected.length > 0) {
    findings.push("A not-required repository knowledge impact cannot name affected documents.");
  }
  if (stage === "plan") return result(stage, findings);

  const reconciliation = task?.knowledge_reconciliation;
  checkReconciliationAgainstImpact(
    { required: impact.required, affected },
    reconciliation,
    findings,
    "",
  );
  return result(stage, findings);
}

function validateMultiRepo(task: any, impactRepos: unknown[], stage: KnowledgeReconciliationStage, findings: string[]): void {
  const repoIds = new Set<string>();
  const impactByRepo = new Map<string, { required: boolean; affected: string[] }>();

  for (const [index, entry] of impactRepos.entries()) {
    const label = `repository_knowledge_impact.repos[${index}]`;
    const repoId = (entry as any)?.repo_id;
    if (typeof repoId !== "string" || !repoId.trim()) {
      findings.push(`${label}.repo_id must be a non-empty string.`);
      continue;
    }
    if (repoIds.has(repoId)) findings.push(`repository_knowledge_impact.repos contains a duplicate repo_id: ${repoId}.`);
    repoIds.add(repoId);

    const required = (entry as any)?.required;
    const documents = (entry as any)?.affected_documents;
    const reason = (entry as any)?.reason;
    if (typeof required !== "boolean" || !Array.isArray(documents)) {
      findings.push(`${label} must record required and affected_documents.`);
      continue;
    }
    const affected = normalizedPaths(documents, `${label}.affected_documents`, findings);
    if (typeof reason !== "string" || !reason.trim()) {
      findings.push(`${label}.reason must explain the stable-fact decision.`);
    }
    if (required && affected.length === 0) {
      findings.push(`${label} is required but names no affected documents.`);
    }
    if (!required && affected.length > 0) {
      findings.push(`${label} is not required but names affected documents.`);
    }
    impactByRepo.set(repoId, { required, affected });
  }

  if (stage === "plan") return;

  const reconciliation = task?.knowledge_reconciliation;
  const reconciliationRepos = Array.isArray(reconciliation?.repos) ? reconciliation.repos : null;
  if (!reconciliationRepos) {
    findings.push("Implementation must record knowledge_reconciliation.repos for a multi-repo knowledge impact.");
    return;
  }

  const reconByRepo = new Map<string, any>();
  const seenReconciliationRepoIds = new Set<string>();
  for (const [index, entry] of reconciliationRepos.entries()) {
    const repoId = (entry as any)?.repo_id;
    if (typeof repoId !== "string" || !repoId.trim()) {
      findings.push(`knowledge_reconciliation.repos[${index}].repo_id must be a non-empty string.`);
      continue;
    }
    if (seenReconciliationRepoIds.has(repoId)) {
      findings.push(`knowledge_reconciliation.repos contains a duplicate repo_id: ${repoId}.`);
      continue;
    }
    seenReconciliationRepoIds.add(repoId);
    if (!impactByRepo.has(repoId)) {
      findings.push(`knowledge_reconciliation.repos contains repo_id "${repoId}" not present in repository_knowledge_impact.repos; unaffected repos must not be scanned.`);
      continue;
    }
    reconByRepo.set(repoId, entry);
  }

  for (const [repoId, repoImpact] of impactByRepo) {
    const repoReconciliation = reconByRepo.get(repoId);
    if (!repoReconciliation) {
      if (repoImpact.required) {
        findings.push(`Repo "${repoId}" is required but has no knowledge_reconciliation.repos entry.`);
      }
      continue;
    }
    checkReconciliationAgainstImpact(repoImpact, repoReconciliation, findings, `repo "${repoId}": `);
  }
}

function checkReconciliationAgainstImpact(
  impact: { required: boolean; affected: string[] },
  reconciliation: any,
  findings: string[],
  prefix: string,
): void {
  if (!reconciliation || typeof reconciliation.required !== "boolean") {
    findings.push(`${prefix}Implementation must record knowledge_reconciliation.`);
    return;
  }
  const planned = normalizedPaths(reconciliation.planned_documents, `${prefix}knowledge_reconciliation.planned_documents`, findings);
  const updated = normalizedPaths(reconciliation.updated_documents, `${prefix}knowledge_reconciliation.updated_documents`, findings);
  const unchanged = normalizedPaths(reconciliation.unchanged_documents, `${prefix}knowledge_reconciliation.unchanged_documents`, findings);
  const deviations = stringList(reconciliation.deviations, `${prefix}knowledge_reconciliation.deviations`, findings);

  const overlap = updated.filter((document) => unchanged.includes(document));
  if (overlap.length) findings.push(`${prefix}Knowledge documents cannot be both updated and unchanged: ${overlap.join(", ")}.`);

  if (impact.required) {
    if (!reconciliation.required) findings.push(`${prefix}Implementation marked reconciliation not required although Plan requires it.`);
    if (!sameSet(impact.affected, planned)) findings.push(`${prefix}knowledge_reconciliation.planned_documents must match Plan affected_documents.`);
    if (reconciliation.validation === "passed") {
      const reconciled = new Set([...updated, ...unchanged]);
      const missing = planned.filter((document) => !reconciled.has(document));
      if (missing.length) findings.push(`${prefix}Planned knowledge documents are not reconciled: ${missing.join(", ")}.`);
      const extra = [...reconciled].filter((document) => !planned.includes(document));
      if (extra.length) findings.push(`${prefix}Reconciliation names documents outside the planned set: ${extra.join(", ")}.`);
    }
  } else if (reconciliation.required) {
    findings.push(
      `${prefix}Implementation discovered a stable knowledge impact that Plan marked not required. This is a ` +
      "material planning deviation, not a documentable exception: the task must pause, return to Plan to update " +
      "repository_knowledge_impact, and re-evaluate scope, risk, and knowledge reconciliation before resuming.",
    );
    if (deviations.length === 0) findings.push(`${prefix}An unplanned stable-fact change requires a reconciliation deviation.`);
    if (updated.length === 0) findings.push(`${prefix}An unplanned stable-fact reconciliation must name an updated document.`);
    if (planned.length > 0) findings.push(`${prefix}Unplanned reconciliation cannot silently rewrite the Plan's empty planned document set.`);
  } else {
    if (planned.length || updated.length || unchanged.length || deviations.length) {
      findings.push(`${prefix}A not-required reconciliation must not contain document changes or deviations.`);
    }
    if (reconciliation.validation !== "not-required") {
      findings.push(`${prefix}A not-required reconciliation must use validation: not-required.`);
    }
  }

  if (reconciliation.required && !["passed", "failed"].includes(reconciliation.validation)) {
    findings.push(`${prefix}A required reconciliation must record validation as passed or failed.`);
  }
  if (reconciliation.required && reconciliation.validation !== "passed") {
    findings.push(`${prefix}Knowledge reconciliation validation is ${String(reconciliation.validation)}; it cannot be treated as successful.`);
  }
}

function normalizedPaths(value: unknown, field: string, findings: string[]): string[] {
  const values = stringList(value, field, findings).map((entry) => entry.replaceAll("\\", "/"));
  for (const entry of values) {
    if (/^(?:[A-Za-z]:\/|\/)/.test(entry) || entry.split("/").includes("..")) {
      findings.push(`${field} contains an unsafe non-relative path: ${entry}.`);
    }
  }
  if (new Set(values).size !== values.length) findings.push(`${field} contains duplicate documents.`);
  return [...new Set(values)].sort();
}

function stringList(value: unknown, field: string, findings: string[]): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || !entry.trim())) {
    findings.push(`${field} must be an array of non-empty strings.`);
    return [];
  }
  return value.map((entry) => entry.trim());
}

function sameSet(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((entry, index) => entry === right[index]);
}

function result(stage: KnowledgeReconciliationStage, findings: string[]): KnowledgeReconciliationCheck {
  return { status: findings.length ? "invalid" : "valid", stage, findings };
}
