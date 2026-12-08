import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { createHash } from "node:crypto";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { computeBindingFingerprint, resolveIntegrationBinding } from "../../src/integrations/binding-resolver.js";
import { assertReadableEnvelope, createEnvelopeV2, validateEnvelopeSemantics } from "../../src/workers/envelope-validator.js";
import { projectWorkerResponse, validateWorkerResult } from "../../src/workers/result-validator.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true }); });

describe("worker catalog v2", () => {
  const ctx = loadFramework();
  it("has exactly fifteen active logical workers and only one integration worker", () => {
    expect(Object.keys(ctx.workerCatalog)).toHaveLength(15);
    expect(ctx.workerCatalog).toHaveProperty("task-structure-validator");
    expect(ctx.workerCatalog).toHaveProperty("test-failure-triager");
    expect(ctx.workerCatalog).toHaveProperty("security-reviewer");
    expect(ctx.workerCatalog).toHaveProperty("code-reviewer");
    expect(ctx.workerCatalog).toHaveProperty("architecture-reviewer");
    expect(ctx.workerCatalog).toHaveProperty("test-reviewer");
    expect(Object.entries(ctx.workerCatalog).filter(([, worker]) => worker.group === "integrations").map(([id]) => id)).toEqual(["integration-agent"]);
    expect(Object.keys(ctx.workerLegacyAliases)).toHaveLength(5);
    for (const alias of Object.values(ctx.workerLegacyAliases)) expect(alias).toMatchObject({ target: "integration-agent", status: "deprecated" });
  });

  it("defines complete phase-aware routing and truthful adapter support", () => {
    for (const worker of Object.values(ctx.workerCatalog)) {
      expect(worker.contract).toBeTruthy();
      expect(worker.default_capability).toBeTruthy();
      expect(worker.allowed_phases.length).toBeGreaterThan(0);
      expect(Object.keys(worker.activation).sort()).toEqual([...worker.allowed_phases].sort());
      expect(["required", "not-required"]).toContain(worker.await_policy);
      expect(["independent-read", "serialized-write", "not-parallel"]).toContain(worker.parallelism);
      expect(["parent-execution", "blocked", "human-required"]).toContain(worker.fallback);
      expect(Object.values(worker.adapter_support).every((support) => support.runtime_verified === false)).toBe(true);
    }
    expect((ctx.workerCatalog["task-structure-validator"] as any).activation.tasks.mode).toBe("mandatory");
    expect((ctx.workerCatalog["evidence-runner"] as any).activation.testing.mode).toBe("mandatory");
  });
});

describe("provider-neutral integration resolver", () => {
  const ctx = loadFramework();
  const resolve = (provider: "atlassian" | "github", operations = ["read-work-item"], permission = "allowed", override: any = {}) => {
    const mapping = { "read-work-item": [`mcp__${provider}__read_issue`], "write-comment": [`mcp__${provider}__comment`] };
    const binding = {
      provider, transport: "mcp", connection_reference: `${provider}-work`, connected: true,
      authenticated: true, available: true, verification_status: "verified", tool_mapping: mapping,
      binding_fingerprint: computeBindingFingerprint({ integrationId: "issue-tracker", capability: "issue-tracker", agentId: "codex", provider, transport: "mcp", connectionRef: `${provider}-work`, toolMapping: mapping }),
      ...override,
    };
    return resolveIntegrationBinding(ctx, {
      ai_agents: { codex: { enabled: true } },
      capabilities: { "issue-tracker": { configured: true, enabled: true, activation: "on-demand", providers: [provider], allowed_agents: ["codex"], permissions: { "read-work-item": permission, "write-comment": permission } } },
    }, { integrations: { "issue-tracker": { bindings: { codex: binding } } } }, {
      integrationId: "issue-tracker", capability: "issue-tracker", agentId: "codex", phase: "requirements",
      purpose: "Read one issue", operations, outputArtifact: "requirements/integration.md", resolvedAt: "2026-08-04T10:00:00Z",
      approvalEvidence: permission === "approval-required" ? { "write-comment": { approved_by: "human:alex", approved_at: "2026-08-04T09:00:00Z", source_reference: "task approval" } } : undefined,
    });
  };

  it("maps Atlassian and GitHub to isolated scoped bindings", () => {
    const jira = resolve("atlassian");
    const github = resolve("github");
    expect(jira.status).toBe("resolved");
    expect(github.status).toBe("resolved");
    if (jira.status === "resolved" && github.status === "resolved") {
      expect(jira.binding.allowed_tools).toEqual(["mcp__atlassian__read_issue"]);
      expect(github.binding.allowed_tools).toEqual(["mcp__github__read_issue"]);
      expect(jira.binding.binding_fingerprint).not.toBe(github.binding.binding_fingerprint);
    }
  });

  it("blocks disabled, missing mappings, prohibited writes, stale fingerprints, and secret-like values", () => {
    expect(resolve("atlassian", ["read-work-item"], "prohibited").status).toBe("blocked");
    expect(resolve("atlassian", ["read-work-item"], "allowed", { tool_mapping: undefined }).status).toBe("blocked");
    expect(resolve("atlassian", ["read-work-item"], "allowed", { binding_fingerprint: "0".repeat(64) }).status).toBe("blocked");
    expect(resolve("atlassian", ["read-work-item"], "allowed", { connection_reference: "token=abc123456789" }).status).toBe("blocked");
  });
});

describe("v2 envelope and worker result", () => {
  const ctx = loadFramework();
  const artifact = "artifacts/context-validation.md";
  const input: any = {
    worker: "context-validator", objective: "Validate bounded context", task: { id: "TASK-1", phase: "analysis" },
    allowed_scope: { description: "bounded", paths: ["src/**"] }, prohibited_actions: ["editing source"], required_artifacts: [artifact],
    selected_knowledge: [], selected_guardrails: { catalog_version: 2, catalog_hash: ctx.guardrailCatalog.catalogHash, rules: [{ id: "PG-004", rule: "Record honest evidence." }] },
    integration_permissions: {}, write_boundaries: [artifact], output_contract: { return_lines: 3, artifact_reference: artifact },
    escalation: { protocol: "Return BLOCKED and name missing context." }, provenance: { generated_by_phase: "analysis", generated_at: "2026-08-04T10:00:00Z", context_mode: "knowledge-aware" },
  };

  it("generates schema-valid unique v2 envelopes while retaining v1 readability", () => {
    const one = createEnvelopeV2(input, 1); const two = createEnvelopeV2(input, 2);
    expect(one.invocation_id).not.toBe(two.invocation_id);
    new SchemaValidator(ctx).assertValid("context-envelope.schema.json", one, "v2 envelope");
    expect(() => assertReadableEnvelope({ schema_version: 1 })).not.toThrow();
    expect(() => validateEnvelopeSemantics(ctx, one, { allowedScope: ["src/**"], allowedWrites: [artifact], allowedArtifacts: [artifact], guardrailHash: ctx.guardrailCatalog.catalogHash })).not.toThrow();
    expect(() => validateEnvelopeSemantics(ctx, { ...one, task: { ...one.task, phase: "testing" } }, { allowedScope: ["src/**"], allowedWrites: [artifact], allowedArtifacts: [artifact], guardrailHash: ctx.guardrailCatalog.catalogHash })).toThrow(/not permitted/);
  });

  it("requires one integration binding only for integration-agent", () => {
    const base = createEnvelopeV2(input, 1);
    expect(() => validateEnvelopeSemantics(ctx, { ...base, integration_binding: {} }, { allowedScope: ["src/**"], allowedWrites: [artifact], allowedArtifacts: [artifact], guardrailHash: ctx.guardrailCatalog.catalogHash })).toThrow(/forbidden/);
    expect(() => validateEnvelopeSemantics(ctx, { ...base, worker: "integration-agent" }, { allowedScope: ["src/**"], allowedWrites: [artifact], allowedArtifacts: [artifact], guardrailHash: ctx.guardrailCatalog.catalogHash })).toThrow(/requires exactly one/);
  });

  it("verifies artifact hashes and prevents incomplete mandatory completion", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-worker-result-")); dirs.push(root);
    const full = path.join(root, artifact); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, "validated\n");
    const envelope = createEnvelopeV2(input, 1);
    const result = { schema_version: 1, worker: envelope.worker, invocation_id: envelope.invocation_id, status: "PASS", summary: "Context validated", completion_state: "complete", artifact, artifact_sha256: createHash("sha256").update(fs.readFileSync(full)).digest("hex"), evidence_status: "inspected", integration_id: null, tools_invoked: [], started_at: "2026-08-04T10:00:00Z", completed_at: "2026-08-04T10:01:00Z" };
    new SchemaValidator(ctx).assertValid("worker-result.schema.json", result, "worker result");
    expect(() => validateWorkerResult(envelope, result, { taskRoot: root, mandatory: true })).not.toThrow();
    expect(projectWorkerResponse(result)).toContain("STATUS: PASS");
    expect(() => validateWorkerResult(envelope, { ...result, status: "BLOCKED", completion_state: "blocked" }, { taskRoot: root, mandatory: true })).toThrow(/cannot advance/);
    expect(() => validateWorkerResult(envelope, { ...result, artifact_sha256: "0".repeat(64) }, { taskRoot: root, mandatory: true })).toThrow(/sha256/);
  });
});
