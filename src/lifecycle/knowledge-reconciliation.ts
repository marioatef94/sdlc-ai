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
 */
export function validateKnowledgeReconciliation(
  task: any,
  stage: KnowledgeReconciliationStage,
): KnowledgeReconciliationCheck {
  const findings: string[] = [];
  const impact = task?.repository_knowledge_impact;
  if (!impact || typeof impact.required !== "boolean" || !Array.isArray(impact.affected_documents)) {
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
  if (!reconciliation || typeof reconciliation.required !== "boolean") {
    findings.push("Implementation must record knowledge_reconciliation.");
    return result(stage, findings);
  }
  const planned = normalizedPaths(reconciliation.planned_documents, "knowledge_reconciliation.planned_documents", findings);
  const updated = normalizedPaths(reconciliation.updated_documents, "knowledge_reconciliation.updated_documents", findings);
  const unchanged = normalizedPaths(reconciliation.unchanged_documents, "knowledge_reconciliation.unchanged_documents", findings);
  const deviations = stringList(reconciliation.deviations, "knowledge_reconciliation.deviations", findings);

  const overlap = updated.filter((document) => unchanged.includes(document));
  if (overlap.length) findings.push(`Knowledge documents cannot be both updated and unchanged: ${overlap.join(", ")}.`);

  if (impact.required) {
    if (!reconciliation.required) findings.push("Implementation marked reconciliation not required although Plan requires it.");
    if (!sameSet(affected, planned)) findings.push("knowledge_reconciliation.planned_documents must match Plan affected_documents.");
    if (reconciliation.validation === "passed") {
      const missing = affected.filter((document) => !updated.includes(document) && !unchanged.includes(document));
      if (missing.length) findings.push(`Planned knowledge documents are not reconciled: ${missing.join(", ")}.`);
    }
  } else if (reconciliation.required) {
    if (deviations.length === 0) findings.push("An unplanned stable-fact change requires a reconciliation deviation.");
    if (updated.length === 0) findings.push("An unplanned stable-fact reconciliation must name an updated document.");
    if (planned.length > 0) findings.push("Unplanned reconciliation cannot silently rewrite the Plan's empty planned document set.");
  } else {
    if (planned.length || updated.length || unchanged.length || deviations.length) {
      findings.push("A not-required reconciliation must not contain document changes or deviations.");
    }
    if (reconciliation.validation !== "not-required") {
      findings.push("A not-required reconciliation must use validation: not-required.");
    }
  }

  if (reconciliation.required && !["passed", "failed"].includes(reconciliation.validation)) {
    findings.push("A required reconciliation must record validation as passed or failed.");
  }
  if (reconciliation.required && reconciliation.validation !== "passed") {
    findings.push(`Knowledge reconciliation validation is ${String(reconciliation.validation)}; it cannot be treated as successful.`);
  }
  return result(stage, findings);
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
