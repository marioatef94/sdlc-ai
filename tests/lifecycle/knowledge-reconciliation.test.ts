import { describe, expect, it } from "../test-api.js";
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
  });

  it("never treats an unexpected stable knowledge impact as resolvable at Implementation, even fully documented", () => {
    const value = task({
      repository_knowledge_impact: { required: false, affected_documents: [], reason: "Expected code-only change." },
      knowledge_reconciliation: {
        required: true,
        planned_documents: [],
        updated_documents: [architectureDocument],
        unchanged_documents: [],
        deviations: ["Actual diff changed payment ownership; return to Plan if material."],
        validation: "passed",
      },
    });
    const check = validateKnowledgeReconciliation(value, "implementation");
    expect(check.status).toBe("invalid");
    expect(check.findings.join(" ")).toMatch(/material planning deviation.*return to Plan/i);
  });

  it("rejects reconciliation documents outside the Plan's planned set", () => {
    const value = task({
      knowledge_reconciliation: {
        ...task().knowledge_reconciliation,
        updated_documents: [architectureDocument, "extra-doc.md"],
      },
    });
    const check = validateKnowledgeReconciliation(value, "implementation");
    expect(check.status).toBe("invalid");
    expect(check.findings.join(" ")).toMatch(/outside the planned set/i);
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

const apiDocument = ".poimen-project/knowledge/contracts/http-api.md";
const webDocument = ".poimen-project/knowledge/architecture/authentication.md";

function multiRepoTask(overrides: Record<string, unknown> = {}): any {
  return {
    repository_knowledge_impact: {
      required: true,
      affected_documents: [],
      reason: "see repos[]",
      repos: [
        { repo_id: "api", required: true, affected_documents: [apiDocument], reason: "API contract changed." },
        { repo_id: "web", required: true, affected_documents: [webDocument], reason: "Authentication flow changed." },
      ],
    },
    knowledge_reconciliation: {
      required: true,
      planned_documents: [],
      updated_documents: [],
      unchanged_documents: [],
      deviations: [],
      validation: "not-required",
      repos: [
        {
          repo_id: "api", required: true, planned_documents: [apiDocument], updated_documents: [apiDocument],
          unchanged_documents: [], deviations: [], validation: "passed",
        },
        {
          repo_id: "web", required: true, planned_documents: [webDocument], updated_documents: [webDocument],
          unchanged_documents: [], deviations: [], validation: "passed",
        },
      ],
    },
    ...overrides,
  };
}

describe("workspace multi-repo knowledge reconciliation", () => {
  it("accepts every affected repo independently reconciled", () => {
    expect(validateKnowledgeReconciliation(multiRepoTask(), "review")).toEqual({
      status: "valid", stage: "review", findings: [],
    });
  });

  it("does not require unaffected registered repos to appear at all", () => {
    const value = multiRepoTask();
    expect(validateKnowledgeReconciliation(value, "review").status).toBe("valid");
  });

  it("flags a required repo missing entirely from knowledge_reconciliation.repos", () => {
    const value = multiRepoTask();
    value.knowledge_reconciliation.repos = value.knowledge_reconciliation.repos.filter((r: any) => r.repo_id !== "web");
    const check = validateKnowledgeReconciliation(value, "review");
    expect(check.status).toBe("invalid");
    expect(check.findings.join(" ")).toMatch(/"web" is required but has no knowledge_reconciliation\.repos entry/i);
  });

  it("does not let one required repo's failure be masked by another repo's success", () => {
    const value = multiRepoTask();
    value.knowledge_reconciliation.repos[1].validation = "failed";
    const check = validateKnowledgeReconciliation(value, "review");
    expect(check.status).toBe("invalid");
    expect(check.findings.join(" ")).toMatch(/repo "web".*cannot be treated as successful/i);
  });

  it("treats an unavailable repo binding as blocking, not silently skipped", () => {
    const value = multiRepoTask();
    value.knowledge_reconciliation.repos[0].validation = "unavailable";
    const check = validateKnowledgeReconciliation(value, "review");
    expect(check.status).toBe("invalid");
  });

  it("rejects a duplicate repo_id within knowledge_reconciliation.repos deterministically, not last-write-wins", () => {
    const value = multiRepoTask();
    value.knowledge_reconciliation.repos.push({
      repo_id: "api", required: true, planned_documents: [], updated_documents: [],
      unchanged_documents: [], deviations: [], validation: "not-required",
    });
    const check = validateKnowledgeReconciliation(value, "review");
    expect(check.status).toBe("invalid");
    expect(check.findings.join(" ")).toMatch(/knowledge_reconciliation\.repos contains a duplicate repo_id: api/i);
  });

  it("rejects a duplicate repo_id within repository_knowledge_impact.repos deterministically, not last-write-wins", () => {
    const value = multiRepoTask();
    value.repository_knowledge_impact.repos.push({ repo_id: "api", required: true, affected_documents: [apiDocument], reason: "duplicate" });
    const check = validateKnowledgeReconciliation(value, "plan");
    expect(check.status).toBe("invalid");
    expect(check.findings.join(" ")).toMatch(/repository_knowledge_impact\.repos contains a duplicate repo_id: api/i);
  });

  it("rejects a reconciliation entry for a repo never named in the Plan's impact", () => {
    const value = multiRepoTask();
    value.knowledge_reconciliation.repos.push({
      repo_id: "notifications", required: true, planned_documents: [], updated_documents: [],
      unchanged_documents: [], deviations: [], validation: "not-required",
    });
    const check = validateKnowledgeReconciliation(value, "review");
    expect(check.status).toBe("invalid");
    expect(check.findings.join(" ")).toMatch(/"notifications".*not present in repository_knowledge_impact\.repos/i);
  });

  it("stops at Plan stage for multi-repo shape validation without requiring Implementation data", () => {
    const value = { repository_knowledge_impact: multiRepoTask().repository_knowledge_impact };
    expect(validateKnowledgeReconciliation(value, "plan").status).toBe("valid");
  });
});
