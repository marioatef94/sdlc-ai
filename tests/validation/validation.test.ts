import { describe, expect, it, afterEach } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { cleanup, makeDeps, makeFrameworkFixture, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { loadAdapterDescriptor, loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import {
  validateAdapterReferences,
  validateProjectMembership,
  validateTaskGuardrailReferences,
  validateTaskRepoReferences,
} from "../../src/validation/semantic-validator.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { ValidationFailure } from "../../src/types/index.js";
import { parseTasksArtifact } from "../../src/lifecycle/tasks.js";
import { applyAbandon, applyApprove } from "../../src/lifecycle/task-closure.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

describe("workspace task repo scope", () => {
  const project = { mode: "workspace", workspace: { role: "root", repos: [{ id: "service-a" }, { id: "service-b" }] } };
  it("accepts explicit registered scope and rejects missing, unknown, or duplicate IDs", () => {
    expect(() => validateTaskRepoReferences(project, { repos: { primary: "service-a", affected: [{ name: "service-b" }] } })).not.toThrow();
    expect(() => validateTaskRepoReferences(project, { repos: { primary: "", affected: [] } })).toThrow("explicit primary");
    expect(() => validateTaskRepoReferences(project, { repos: { primary: "unknown", affected: [] } })).toThrow("unknown primary");
    expect(() => validateTaskRepoReferences(project, { repos: { primary: "service-a", affected: [{ name: "service-b" }, { name: "service-b" }] } })).toThrow("unique");
  });
});

function repo(): string {
  const r = makeRepo();
  dirs.push(r);
  return r;
}

describe("schema validation (layer 2)", () => {
  it("all reusable YAML templates validate against their schemas", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const pairs: Array<[string, string]> = [
      ["templates/project.yaml", "project.schema.json"],
      ["templates/local-config.yaml", "local-config.schema.json"],
      ["templates/task-manifest.yaml", "task-manifest.schema.json"],
      ["templates/task-runtime.yaml", "task-runtime.schema.json"],
    ];
    for (const [tpl, schema] of pairs) {
      const doc = parseYaml(ctx.readText(tpl));
      expect(schemas.isValid(schema, doc), `${tpl} vs ${schema}`).toBe(true);
    }
    const tasks = parseTasksArtifact(ctx.readText("templates/tasks.md"));
    expect(schemas.isValid("tasks.schema.json", tasks), "templates/tasks.md vs tasks.schema.json").toBe(true);
  });

  it("an invalid pre-existing project config fails before any write", async () => {
    const r = repo();
    fs.mkdirSync(path.join(r, ".poimen-project"), { recursive: true });
    // Schema-valid YAML shape but an invalid onboarding status.
    fs.writeFileSync(
      path.join(r, ".poimen-project", "project.yaml"),
      [
        "schema_version: 1",
        'poimen: { framework_version: "0.1.0" }',
        "onboarding: { status: half-configured, configured_at: null, initialized_at: null, knowledge_status: absent }",
        "ai_agents: {}",
        "capabilities: {}",
        "profiles: { enabled: [] }",
        "environment_policy: {}",
      ].join("\n"),
    );
    const before = snapshot(r);
    const { deps } = makeDeps();
    await expect(runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: true }, deps)).rejects.toThrow(
      ValidationFailure,
    );
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });
});

describe("semantic validation (layer 3)", () => {
  it("guardrail catalog includes approved-change documentation sync", () => {
    const ctx = loadFramework();
    const guardrail = ctx.guardrailCatalog.rules.get("PG-018");
    expect(guardrail).toMatchObject({
      title: "Approved changes update project context",
      category: "knowledge",
      scope: "universal",
      risk: "high",
      status: "active",
    });
    expect(guardrail!.rule).toContain("documentation and knowledge are reviewed and updated");
  });

  it("unknown agent, capability, provider, and profile all fail membership", () => {
    const ctx = loadFramework();
    expect(() => validateProjectMembership(ctx, { ai_agents: { cursor: { enabled: true } } })).toThrow(/unknown agent/);
    expect(() => validateProjectMembership(ctx, { capabilities: { "not-a-real-capability": { enabled: false } } })).toThrow(/unknown capability/);
    expect(() =>
      validateProjectMembership(ctx, { capabilities: { "issue-tracker": { enabled: true, provider: "linear" } } }),
    ).toThrow(/unknown provider/);
    expect(() => validateProjectMembership(ctx, { profiles: { enabled: ["python-django"] } })).toThrow(/unknown profile/);
    // Valid ids pass.
    expect(() =>
      validateProjectMembership(ctx, {
        ai_agents: {
          "claude-code": { enabled: true },
          codex: { enabled: true },
          "gemini-cli": { enabled: true },
          "antigravity-cli": { enabled: true },
          "github-copilot": { enabled: true },
        },
        capabilities: { "issue-tracker": {
          enabled: false,
          provider: "atlassian",
          permissions: ctx.integrationCatalog["issue-tracker"]!.default_permissions,
        } },
        profiles: { enabled: ["aws-typescript-cdk"] },
      }),
    ).not.toThrow();
  });

  it("a missing renderer fails reference validation before any write", async () => {
    const r = repo();
    const { packageRoot, ctx } = makeFrameworkFixture((dir) => {
      fs.rmSync(path.join(dir, "framework/adapters/claude-code/rendering/worker-rendering.md"));
    });
    dirs.push(packageRoot);
    const before = snapshot(r);
    const { deps } = makeDeps();
    await expect(runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: true }, deps, ctx)).rejects.toThrow(
      /adapter-renderer-resolution: missing/,
    );
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("a missing source contract fails reference validation before any write", async () => {
    const r = repo();
    const { packageRoot, ctx } = makeFrameworkFixture((dir) => {
      fs.rmSync(path.join(dir, "framework/workflows/plan.md"));
    });
    dirs.push(packageRoot);
    const before = snapshot(r);
    const { deps } = makeDeps();
    await expect(runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: true }, deps, ctx)).rejects.toThrow(
      /adapter-source-contract-resolution: missing/,
    );
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("core/adapter ownership overlap is rejected", () => {
    const ctx = loadFramework();
    const descriptor = loadAdapterDescriptor(ctx, "claude-code");
    // Fabricate an overlap in-memory only.
    descriptor.generated_files = [
      { ...descriptor.generated_files[0]!, path: "AGENTS.md" },
      ...descriptor.generated_files.slice(1),
    ];
    expect(() => validateAdapterReferences(ctx, descriptor)).toThrow(/ownership-overlap/);
  });
});

describe("task guardrail references", () => {
  const ctx = loadFramework();
  const validGuardrailsBlock = () => ({
    catalog_version: 2,
    catalog_hash: ctx.guardrailCatalog.catalogHash,
    selected_categories: ["core", "integrations-and-security"],
    selected_rules: ["PG-001", "PG-005", "PG-009", "CDK-4"],
    selection_reasons: [{ subject: "integrations-and-security", reason: "task touches the issue tracker" }],
    conflicts: [],
    exceptions: [],
  });

  it("a manifest with a valid guardrails block passes layer 2 and layer 3", () => {
    const schemas = new SchemaValidator(ctx);
    const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml")) as any;
    manifest.guardrails = validGuardrailsBlock();
    schemas.assertValid("task-manifest.schema.json", manifest, "manifest with guardrails");
    expect(() => validateTaskGuardrailReferences(ctx, manifest)).not.toThrow();
  });

  it("an absent guardrails block stays valid (backwards compatible)", () => {
    const schemas = new SchemaValidator(ctx);
    const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml")) as any;
    schemas.assertValid("task-manifest.schema.json", manifest, "manifest without guardrails");
    expect(() => validateTaskGuardrailReferences(ctx, manifest)).not.toThrow();
  });

  it("copied rule bodies are rejected by shape (references only)", () => {
    const schemas = new SchemaValidator(ctx);
    const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml")) as any;
    manifest.guardrails = { ...validGuardrailsBlock(), rules: [{ id: "PG-001", rule: "copied body" }] };
    expect(schemas.isValid("task-manifest.schema.json", manifest)).toBe(false);
  });

  it("unknown categories, missing kernel, and unknown canonical rules fail membership", () => {
    expect(() =>
      validateTaskGuardrailReferences(ctx, { guardrails: { ...validGuardrailsBlock(), selected_categories: ["core", "made-up"] } }),
    ).toThrow(/unknown category "made-up"/);
    expect(() =>
      validateTaskGuardrailReferences(ctx, {
        guardrails: { ...validGuardrailsBlock(), selected_categories: ["integrations-and-security"] },
      }),
    ).toThrow(/must include the kernel category "core"/);
    expect(() =>
      validateTaskGuardrailReferences(ctx, { guardrails: { ...validGuardrailsBlock(), selected_rules: ["PG-999"] } }),
    ).toThrow(/unknown canonical rule "PG-999"/);
  });

  it("a stale catalog hash is reported for recomputation", () => {
    expect(() =>
      validateTaskGuardrailReferences(ctx, { guardrails: { ...validGuardrailsBlock(), catalog_hash: "a".repeat(64) } }),
    ).toThrow(/catalog_hash does not match/);
  });
});

describe("task lifecycle execution state", () => {
  const manifest = () => parseYaml(loadFramework().readText("templates/task-manifest.yaml")) as any;
  const validAuto = () => {
    const value = manifest();
    value.lifecycle.execution_mode = "auto";
    value.lifecycle.workflow_selection.mode = "auto";
    value.lifecycle.auto_run = {
      status: "running", authorized_by: "human:alex",
      authorized_at: "2026-08-01T10:00:00+02:00", source_reference: "conversation:7177",
      paused_at_phase: null, pause_reason: null, resumed_by: null, resumed_at: null,
    };
    return value;
  };

  it("accepts auditable auto state and rejects impossible mode/status combinations", () => {
    const schemas = new SchemaValidator(loadFramework());
    expect(schemas.isValid("task-manifest.schema.json", validAuto())).toBe(true);
    const manualRunning = manifest();
    manualRunning.lifecycle.auto_run.status = "running";
    expect(schemas.isValid("task-manifest.schema.json", manualRunning)).toBe(false);
    const autoMissingActor = validAuto();
    autoMissingActor.lifecycle.auto_run.authorized_by = null;
    expect(schemas.isValid("task-manifest.schema.json", autoMissingActor)).toBe(false);
    const pausedWithoutReason = validAuto();
    pausedWithoutReason.lifecycle.auto_run.status = "paused";
    expect(schemas.isValid("task-manifest.schema.json", pausedWithoutReason)).toBe(false);
    const manualSkippedGate = manifest();
    manualSkippedGate.approvals.requirements.status = "not-required";
    manualSkippedGate.approvals.requirements.reason = "skip";
    expect(schemas.isValid("task-manifest.schema.json", manualSkippedGate)).toBe(false);
    const completedTooEarly = validAuto();
    completedTooEarly.lifecycle.auto_run.status = "completed";
    expect(schemas.isValid("task-manifest.schema.json", completedTooEarly)).toBe(false);
  });

  it("records how an agent-written resume was answered, quoting the reply", () => {
    const schemas = new SchemaValidator(loadFramework());
    const resumed = validAuto();
    Object.assign(resumed.lifecycle.auto_run, {
      resumed_by: "human:alex", resumed_at: "2026-08-01T11:00:00+02:00",
      resume_channel: "agent-session", resume_source_reference: "SYNTHETIC test answer: option 1",
    });
    expect(schemas.isValid("task-manifest.schema.json", resumed)).toBe(true);
    resumed.lifecycle.auto_run.resume_source_reference = null;
    expect(schemas.isValid("task-manifest.schema.json", resumed)).toBe(false);
    expect(manifest().lifecycle.auto_run).toHaveProperty("resume_channel", null);
    expect(loadFramework().readText("governance/automatic-execution.md")).toContain("resume_source_reference");
  });

  it("keeps a completed auto task schema-valid after human approve or abandon closes it", () => {
    const schemas = new SchemaValidator(loadFramework());
    const awaitingReview = () => {
      const value = validAuto();
      value.lifecycle.auto_run.status = "completed";
      value.lifecycle.current_phase = "human-review";
      for (const gate of ["requirements", "scope", "plan"]) {
        value.approvals[gate].status = "not-required";
        value.approvals[gate].reason = "auto authorization; no pause condition applied";
      }
      for (const phase of Object.keys(value.phases)) value.phases[phase] = "passed";
      value.phases.human_review = "pending";
      for (const phase of value.lifecycle.workflow_selection.selected) {
        if (phase !== "human_review") value.lifecycle.workflow_selection.status[phase] = "completed";
      }
      return value;
    };
    expect(schemas.isValid("task-manifest.schema.json", awaitingReview())).toBe(true);

    const decision = { decidedBy: "human:alex", decidedAt: "2026-08-02T10:00:00Z", sourceReference: "conversation:7177" };
    const approved = applyApprove(awaitingReview(), decision) as any;
    expect(approved.lifecycle.current_phase).toBe("done");
    expect(schemas.isValid("task-manifest.schema.json", approved)).toBe(true);

    const abandoned = applyAbandon(awaitingReview(), decision);
    expect(schemas.isValid("task-manifest.schema.json", abandoned)).toBe(true);

    const approvedButNotClosed = awaitingReview();
    approvedButNotClosed.approvals.human_review = { ...approved.approvals.human_review };
    expect(schemas.isValid("task-manifest.schema.json", approvedButNotClosed)).toBe(false);
  });

  it("keeps pre-Tasks manifests schema-valid for normal upgrade reconciliation", () => {
    const schemas = new SchemaValidator(loadFramework());
    const legacy = manifest();
    delete legacy.phases.tasks;
    delete legacy.implementation_selection;
    expect(schemas.isValid("task-manifest.schema.json", legacy)).toBe(true);
  });

  it("accepts recorded task branches while keeping legacy manifests compatible", () => {
    const schemas = new SchemaValidator(loadFramework());
    const current = manifest();
    current.source_control = {
      branch: "EXAMPLE-123",
      repositories: [{
        repo_id: "api-service",
        branch: "EXAMPLE-123",
        base_branch: "master",
        base_revision: "a".repeat(40),
        outcome: "created",
        dirty_resolution: "isolated-worktree",
      }],
    };
    expect(schemas.isValid("task-manifest.schema.json", current)).toBe(true);

    const preDirtyResolution = structuredClone(current);
    delete preDirtyResolution.source_control.repositories[0].dirty_resolution;
    expect(schemas.isValid("task-manifest.schema.json", preDirtyResolution)).toBe(true);

    current.source_control.repositories[0].dirty_resolution = "auto-stashed";
    expect(schemas.isValid("task-manifest.schema.json", current)).toBe(false);
    current.source_control.repositories[0].dirty_resolution = "isolated-worktree";

    const legacy = manifest();
    delete legacy.source_control;
    expect(schemas.isValid("task-manifest.schema.json", legacy)).toBe(true);

    current.source_control.repositories[0].outcome = "switched";
    expect(schemas.isValid("task-manifest.schema.json", current)).toBe(false);
  });

  it("accepts only machine-local relative isolated-worktree runtime mappings", () => {
    const schemas = new SchemaValidator(loadFramework());
    const runtime = {
      schema_version: 1,
      task_id: "TASK-42",
      worktrees: [{ repo_id: "web-app", branch: "TASK-42", path: ".poimen-local/worktrees/TASK-42/web-app" }],
      phase_executions: [],
    };
    expect(schemas.isValid("task-runtime.schema.json", runtime)).toBe(true);
    expect(schemas.isValid("task-runtime.schema.json", { ...runtime, worktrees: undefined })).toBe(true);
    for (const invalidPath of ["C:\\private\\repo", "/private/repo", "../repo", ".poimen-local/../repo"]) {
      expect(schemas.isValid("task-runtime.schema.json", { ...runtime, worktrees: [{ ...runtime.worktrees[0], path: invalidPath }] })).toBe(false);
    }
  });

  it("accepts optional phase baselines/reviews while rejecting paths, contents, and status synonyms", () => {
    const schemas = new SchemaValidator(loadFramework());
    const identity = { sha256: "a".repeat(64), size: 4, kind: "file" };
    const baseline = {
      execution_id: "run-1", phase: "tasks", started_at: "2026-08-26T10:00:00Z",
      repositories: [{ repo_id: "web-app", files: [{ path: "src/a.ts", identity, dirty_at_start: true }] }],
      authorized_writes: [{ repo_id: "web-app", pattern: "src/**", responsibility: "repository", why: "scope", review_focus: "behavior" }],
    };
    const review = {
      execution_id: "run-0", phase: "analysis", status: "passed",
      started_at: "2026-08-26T09:00:00Z", completed_at: "2026-08-26T09:01:00Z",
      changes: [{ repo_id: "web-app", change: "MODIFIED", path: "src/a.ts", authorization: "expected", responsibility: "repository", why: "scope", review_focus: "behavior", before: identity, after: { ...identity, sha256: "b".repeat(64) } }],
      excluded_preexisting_changes: 2,
    };
    const runtime = { schema_version: 1, task_id: "TASK-42", worktrees: [], phase_executions: [], active_phase_change: baseline, phase_change_reviews: [review] };
    expect(schemas.isValid("task-runtime.schema.json", runtime)).toBe(true);
    expect(schemas.isValid("task-runtime.schema.json", { ...runtime, active_phase_change: { ...baseline, repositories: [{ repo_id: "web-app", files: [{ path: "C:\\secret.txt", identity, dirty_at_start: false }] }] } })).toBe(false);
    expect(schemas.isValid("task-runtime.schema.json", { ...runtime, phase_change_reviews: [{ ...review, status: "cancelled" }] })).toBe(false);
    expect(schemas.isValid("task-runtime.schema.json", { ...runtime, phase_change_reviews: [{ ...review, changes: [{ ...review.changes[0], content: "secret" }] }] })).toBe(false);
  });

  it("never permits final human review to become not-required automatically", () => {
    const schemas = new SchemaValidator(loadFramework());
    const value = validAuto();
    value.approvals.human_review.status = "not-required";
    value.approvals.human_review.reason = "automatic";
    expect(schemas.isValid("task-manifest.schema.json", value)).toBe(false);
  });

  describe("repository_knowledge_impact and knowledge_reconciliation", () => {
    const schemas = new SchemaValidator(loadFramework());

    it("defaults to not-required and is internally consistent when required is false", () => {
      const value = manifest();
      expect(value.repository_knowledge_impact).toEqual({ required: false, affected_documents: [], reason: "" });
      expect(value.knowledge_reconciliation).toEqual({
        required: false, planned_documents: [], updated_documents: [], unchanged_documents: [], deviations: [], validation: "not-required",
      });
      expect(schemas.isValid("task-manifest.schema.json", value)).toBe(true);
    });

    it("a stable-fact change requires at least one affected/planned document", () => {
      const requiredNoDocs = manifest();
      requiredNoDocs.repository_knowledge_impact = { required: true, affected_documents: [], reason: "architecture change" };
      expect(schemas.isValid("task-manifest.schema.json", requiredNoDocs)).toBe(false);

      const requiredWithDocs = manifest();
      requiredWithDocs.repository_knowledge_impact = {
        required: true, affected_documents: ["knowledge/architecture/refunds.md"], reason: "refund service ownership changed",
      };
      requiredWithDocs.knowledge_reconciliation = {
        required: true, planned_documents: ["knowledge/architecture/refunds.md"],
        updated_documents: ["knowledge/architecture/refunds.md"], unchanged_documents: [], deviations: [], validation: "passed",
      };
      expect(schemas.isValid("task-manifest.schema.json", requiredWithDocs)).toBe(true);
    });

    it("a code-only task records required false with no documents on either side", () => {
      const value = manifest();
      value.repository_knowledge_impact = { required: false, affected_documents: [], reason: "no stable project fact changed" };
      value.knowledge_reconciliation = {
        required: false, planned_documents: [], updated_documents: [], unchanged_documents: [], deviations: [], validation: "not-required",
      };
      expect(schemas.isValid("task-manifest.schema.json", value)).toBe(true);

      const inconsistent = manifest();
      inconsistent.repository_knowledge_impact = { required: false, affected_documents: ["knowledge/architecture/refunds.md"], reason: "n/a" };
      expect(schemas.isValid("task-manifest.schema.json", inconsistent)).toBe(false);
    });

    it("required reconciliation must record a passed or failed validation, never not-required", () => {
      const value = manifest();
      value.repository_knowledge_impact = { required: true, affected_documents: ["knowledge/data/refunds.md"], reason: "data model changed" };
      value.knowledge_reconciliation = {
        required: true, planned_documents: ["knowledge/data/refunds.md"], updated_documents: [],
        unchanged_documents: [], deviations: ["planned update not yet applied"], validation: "not-required",
      };
      expect(schemas.isValid("task-manifest.schema.json", value)).toBe(false);
      value.knowledge_reconciliation.validation = "failed";
      expect(schemas.isValid("task-manifest.schema.json", value)).toBe(true);
    });

    it("records an unplanned stable-fact deviation without silently dropping it", () => {
      const value = manifest();
      value.repository_knowledge_impact = { required: false, affected_documents: [], reason: "expected code-only change" };
      value.knowledge_reconciliation = {
        required: true, planned_documents: [], updated_documents: ["knowledge/architecture/refunds.md"],
        unchanged_documents: [], deviations: ["implementation changed refund ownership; Plan did not identify this stable fact"],
        validation: "passed",
      };
      expect(schemas.isValid("task-manifest.schema.json", value)).toBe(true);
      expect(value.knowledge_reconciliation.deviations).toHaveLength(1);
    });
  });
});

describe("worker context envelope", () => {
  const ctx = loadFramework();
  const validEnvelope = () => ({
    schema_version: 1,
    worker: "context-validator",
    objective: "Validate the knowledge claims loaded for task local-x analysis.",
    task: { id: "local-x", phase: "analysis" },
    allowed_scope: { description: "claims under check and their evidence paths", paths: ["src/**", ".poimen-project/knowledge/index.md"] },
    prohibited_actions: ["editing any file", "fetching external systems"],
    required_artifacts: ["tasks/local-x/analysis.md knowledge-validation section"],
    selected_knowledge: [
      { path: ".poimen-project/knowledge/system/architecture.md", status: "draft", trust: "draft", reason: "claims under validation" },
    ],
    selected_guardrails: {
      catalog_version: 2,
      catalog_hash: ctx.guardrailCatalog.catalogHash,
      rules: [{ id: "PG-004", rule: ctx.guardrailCatalog.rules.get("PG-004")!.rule }],
    },
    integration_permissions: {},
    write_boundaries: ["tasks/local-x/analysis.md knowledge-validation section"],
    output_contract: { return_lines: 3, artifact_reference: "tasks/local-x/analysis.md" },
    escalation: { protocol: "STATUS: BLOCKED with DETAILS naming the missing input; the invoking phase decides." },
    provenance: { generated_by_phase: "analysis", generated_at: "2026-07-15T12:00:00Z", context_mode: "knowledge-aware" },
  });

  it("a well-formed envelope validates; knowledge bodies and unknown fields are rejected", () => {
    const schemas = new SchemaValidator(ctx);
    schemas.assertValid("context-envelope.schema.json", validEnvelope(), "envelope");
    // Knowledge entries are references + metadata — a body field is unknown and rejected.
    const withBody = validEnvelope();
    (withBody.selected_knowledge[0] as any).content = "full document body";
    expect(schemas.isValid("context-envelope.schema.json", withBody)).toBe(false);
    // Return contract keeps three labeled fields (PG-015); values may wrap.
    const wrongReturn = validEnvelope();
    wrongReturn.output_contract.return_lines = 5 as any;
    expect(schemas.isValid("context-envelope.schema.json", wrongReturn)).toBe(false);
  });
});

describe("task capability-context semantic invariants", () => {
  const schemas = new SchemaValidator(loadFramework());
  const manifest = () => parseYaml(loadFramework().readText("templates/task-manifest.yaml")) as any;
  const used = () => {
    const value = manifest();
    value.capability_context = {
      phase: "analysis", agent: "codex", frozen_at: "2026-09-01T00:00:00Z",
      requests: [{ capability: "issue-tracker", operations: ["read-work-item"], reason: "task source" }],
      resolution: { "issue-tracker": { connection: "corporate-jira", provider: "atlassian", agent: "codex" } },
      usage: [{ capability: "issue-tracker", connection: "corporate-jira", phase: "analysis", executed: true, evidence_ref: "artifact:ticket" }],
    };
    return value;
  };

  it("accepts evidence-backed usage matching the frozen resolution", () => {
    expect(schemas.isValid("task-manifest.schema.json", used())).toBe(true);
  });

  it("rejects usage with an empty resolution, mismatched connection, or empty agent", () => {
    const noResolution = used(); noResolution.capability_context.resolution = {};
    expect(schemas.isValid("task-manifest.schema.json", noResolution)).toBe(false);
    const mismatch = used(); mismatch.capability_context.usage[0].connection = "client-jira";
    expect(schemas.isValid("task-manifest.schema.json", mismatch)).toBe(false);
    const noAgent = used(); noAgent.capability_context.agent = "";
    expect(schemas.isValid("task-manifest.schema.json", noAgent)).toBe(false);
  });
});
