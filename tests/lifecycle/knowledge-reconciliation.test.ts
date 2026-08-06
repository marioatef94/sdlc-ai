import { describe, expect, it } from "vitest";
import { validateKnowledgeReconciliation } from "../../src/lifecycle/knowledge-reconciliation.js";

const architectureDocument = ".poimen-project/knowledge/architecture/payments.md";

function task(overrides: Record<string, unknown> = {}): any {
  return {
    repository_knowledge_impact: {
      required: true,
      affected_documents: [architectureDocument],
      reason: "Payment component ownership changed.",
    },
    knowledge_reconciliation: {
      required: true,
      planned_documents: [architectureDocument],
      updated_documents: [architectureDocument],
      unchanged_documents: [],
      deviations: [],
      validation: "passed",
    },
    ...overrides,
  };
}

describe("runtime knowledge reconciliation validation", () => {
  it("accepts and records a planned stable architecture or contract update", () => {
    expect(validateKnowledgeReconciliation(task(), "implementation")).toEqual({
      status: "valid", stage: "implementation", findings: [],
    });
  });

  it("accepts an explicit code-only decision with no stable project fact change", () => {
    const value = task({
      repository_knowledge_impact: { required: false, affected_documents: [], reason: "Implementation is internal and changes no stable fact." },
      knowledge_reconciliation: {
        required: false, planned_documents: [], updated_documents: [], unchanged_documents: [], deviations: [], validation: "not-required",
      },
    });
    expect(validateKnowledgeReconciliation(value, "review").status).toBe("valid");
  });

  it("detects a planned knowledge document omitted by Implementation", () => {
    const value = task({ knowledge_reconciliation: { ...task().knowledge_reconciliation, updated_documents: [], unchanged_documents: [] } });
    const check = validateKnowledgeReconciliation(value, "testing");
    expect(check.status).toBe("invalid");
    expect(check.findings.join(" ")).toMatch(/not reconciled/i);
  });

  it("requires an explicit deviation for an unplanned stable-fact change", () => {
    const value = task({
      repository_knowledge_impact: { required: false, affected_documents: [], reason: "Expected code-only change." },
      knowledge_reconciliation: {
        required: true, planned_documents: [], updated_documents: [architectureDocument], unchanged_documents: [], deviations: [], validation: "passed",
      },
    });
    const missing = validateKnowledgeReconciliation(value, "implementation");
    expect(missing.status).toBe("invalid");
    expect(missing.findings.join(" ")).toMatch(/requires a reconciliation deviation/i);
    value.knowledge_reconciliation.deviations = ["Actual diff changed payment ownership; return to Plan if material."];
    expect(validateKnowledgeReconciliation(value, "implementation").status).toBe("valid");
  });

  it("prevents Testing and Review from treating failed reconciliation as successful", () => {
    const value = task({ knowledge_reconciliation: { ...task().knowledge_reconciliation, validation: "failed" } });
    for (const stage of ["testing", "review"] as const) {
      const check = validateKnowledgeReconciliation(value, stage);
      expect(check.status).toBe("invalid");
      expect(check.findings.join(" ")).toMatch(/cannot be treated as successful/i);
    }
  });

  it("rejects missing decisions, unsafe paths, and internally inconsistent Plan data", () => {
    expect(validateKnowledgeReconciliation({}, "plan").status).toBe("invalid");
    const value = task({
      repository_knowledge_impact: { required: true, affected_documents: ["../outside.md"], reason: "Stable fact changed." },
    });
    expect(validateKnowledgeReconciliation(value, "plan").findings.join(" ")).toMatch(/unsafe non-relative path/i);
  });
});
