import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { runContextBenchmark } from "../../src/context/benchmark.js";
import { defaultContextResolverIo } from "../../src/context/index-reader.js";
import { resolveTaskContext } from "../../src/context/resolver.js";
import { validateKnowledgeRoot } from "../../src/knowledge/validator.js";
import { normalizeTaskManifestContext, recordContextSelection } from "../../src/context/selection-recorder.js";
import { serializeContextTelemetry } from "../../src/context/telemetry.js";
import { normalizeKnowledgePlacementPolicy } from "../../src/context/repository-router.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { serializeProjectConfig } from "../../src/config/project-config.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { generateWorkerEnvelope } from "../../src/workers/envelope-generator.js";
import { runContextResolveCommand } from "../../src/commands/context-command.js";
import { resolveRepositoryFile } from "../../src/context/repository-router.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true }); });

function gitRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-context-")); roots.push(root);
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  return root;
}

function knowledgeDoc(feature: string, options: { category?: string; status?: string; trust?: string; topics?: string[]; paths?: string[]; size?: number } = {}): string {
  const body = "x".repeat(options.size ?? 80);
  return `---\nfeature: ${feature}\ncategory: ${options.category ?? "business"}\nstatus: ${options.status ?? "approved"}\ntrust: ${options.trust ?? "approved"}\ntopic_triggers: [${(options.topics ?? []).join(", ")}]\npath_triggers: [${(options.paths ?? []).join(", ")}]\nlast_validated: 2026-08-01\nevidence: [source]\n---\n# ${feature}\n${body}\n`;
}

function installKnowledge(root: string, _namespace: string, docs: Record<string, string>): void {
  const knowledge = path.join(root, "knowledge");
  fs.mkdirSync(knowledge, { recursive: true });
  const links = Object.keys(docs).sort().map((file) => `- [${file}](${file})`).join("\n");
  fs.writeFileSync(path.join(knowledge, "index.md"), `---\nlayout: repo-feature-oriented\nrepo_id: managed-service\nscan_mode: full\ncoverage: fixture\nstatus: approved\ntrust: approved\n---\n${links}\n`);
  for (const [relative, content] of Object.entries(docs)) {
    const file = path.join(knowledge, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content);
  }
}

function workspaceFixture() {
  const control = gitRepo();
  const managed = gitRepo();
  const reference = gitRepo();
  installKnowledge(managed, "atlas", {
    "business/refunds.md": knowledgeDoc("refunds", { topics: ["refunds", "payment-reversals"], paths: ["src/payments/**"], size: 1400 }),
    "business/settlement.md": knowledgeDoc("settlement", { topics: ["settlement"], paths: ["src/settlement/**"], size: 1800 }),
    "architecture/refund-flow.md": knowledgeDoc("refund-flow", { category: "architecture", topics: ["refunds"], paths: ["src/payments/**"], size: 1200 }),
    "testing/conflicted.md": knowledgeDoc("conflicted-tests", { category: "testing", status: "conflicted", trust: "conflicted", topics: ["refunds"], size: 900 }),
  });
  const project = {
    repo: { id: "control-hub" }, context: { mode: "knowledge-aware" }, workspace: { role: "root", repos: [
      { id: "managed-service", enabled: true, knowledge: { initialization_status: "initialized", placement_policy: "target-repo" }, relationships: [{ repo_id: "unscoped-consumer", status: "approved" }] },
      { id: "reference-docs", enabled: true, knowledge: { initialization_status: "registered", placement_policy: "reference-only" } },
    ] },
  };
  const local = { repo_connections: { "managed-service": { path: managed }, "reference-docs": { path: reference } } };
  return { control, managed, reference, project, local };
}

function input(fixture: ReturnType<typeof workspaceFixture>, override: Record<string, unknown> = {}) {
  return {
    controlRoot: fixture.control, namespace: "atlas", project: fixture.project, local: fixture.local,
    taskId: "TASK-42", phase: "analysis", repositories: { primary: "managed-service", supporting: ["reference-docs"] },
    contextMode: "knowledge-aware" as const, changedPaths: ["src/payments/RefundService.ts"], topics: ["refunds"],
    mandatoryContext: [{ kind: "guardrail" as const, id: "core", relative_path: ".atlas/guardrails/core.yaml" }],
    now: "2026-08-04T12:00:00.000Z", ...override,
  };
}

describe("deterministic federated context resolution", () => {
  it("uses canonical reference-only placement while reading and rewriting the legacy value safely", () => {
    expect(normalizeKnowledgePlacementPolicy("control-repo-routing-only")).toBe("reference-only");
    const serialized = serializeProjectConfig({ workspace: { repos: [{ id: "legacy-repo", knowledge: { placement_policy: "control-repo-routing-only" } }] } } as any);
    expect(serialized).toContain("placement_policy: reference-only");
    expect(serialized).not.toContain("control-repo-routing-only");
  });

  it("opens indexes and candidate metadata first and never loads unrelated or conflicted bodies", () => {
    const fixture = workspaceFixture();
    const base = defaultContextResolverIo();
    const bodies: string[] = [];
    const result = resolveTaskContext(input(fixture, { io: { ...base, readDocument: (file: string) => { bodies.push(file.replaceAll("\\", "/")); return base.readDocument(file); }, monotonicMs: (() => { let value = 10; return () => value++; })() } }));
    expect(result.status).toBe("resolved");
    expect(result.selected_context.map((entry) => entry.knowledge_id)).toEqual(["refund-flow", "refunds"]);
    expect(bodies).toHaveLength(2);
    expect(bodies.some((file) => file.endsWith("settlement.md"))).toBe(false);
    expect(bodies.some((file) => file.endsWith("conflicted.md"))).toBe(false);
    expect(result.telemetry.candidate_documents_identified).toBe(4);
    expect(result.telemetry.document_bodies_loaded).toBe(2);
    expect(result.mandatory_context).toHaveLength(1);
    expect(result.scope_expansion_proposals).toEqual([{ candidate_repo: "unscoped-consumer", from_repo: "managed-service", reason: "approved one-hop repository relationship" }]);
  });

  it("records agent-reported supplemental context honestly without validating, ranking, or budgeting it", () => {
    const fixture = workspaceFixture();
    const reported = [{ repo_id: "managed-service", relative_path: "knowledge/business/settlement.md", reason: "cross-checked settlement rules while implementing refund reversal" }];
    const result = resolveTaskContext(input(fixture, { agentReportedContext: reported }));
    expect(result.agent_reported_context).toEqual(reported);
    expect(result.telemetry.agent_reported_context_count).toBe(1);
    // Never merged into index-selected context — it is a separate, honestly-labeled record.
    expect(result.selected_context.some((entry) => entry.relative_path.endsWith("settlement.md"))).toBe(false);

    const withNone = resolveTaskContext(input(fixture));
    expect(withNone.agent_reported_context).toEqual([]);
    expect(withNone.telemetry.agent_reported_context_count).toBe(0);
  });

  it("matches topics and globs, orders stably, and makes cost-optimized selection stricter", () => {
    const fixture = workspaceFixture();
    const first = resolveTaskContext(input(fixture));
    const second = resolveTaskContext(input(fixture));
    expect(first.selected_context.map((entry) => `${entry.repo_id}:${entry.relative_path}`)).toEqual(second.selected_context.map((entry) => `${entry.repo_id}:${entry.relative_path}`));
    expect(first.selected_context.every((entry) => entry.selection_reasons.some((reason) => reason.startsWith("path:")))).toBe(true);
    const cost = resolveTaskContext(input(fixture, { contextMode: "cost-optimized" }));
    expect(cost.selected_context.length).toBeLessThanOrEqual(first.selected_context.length);
    expect(cost.mandatory_context).toEqual(first.mandatory_context);
  });

  it("records stale freshness in knowledge-aware mode and excludes draft or stale optional context in cost-optimized mode", () => {
    const fixture = workspaceFixture();
    const knowledgeRoot = path.join(fixture.managed, "knowledge");
    fs.appendFileSync(path.join(knowledgeRoot, "index.md"), "- [stale refunds](business/stale-refunds.md)\n- [draft refunds](business/draft-refunds.md)\n");
    fs.writeFileSync(path.join(knowledgeRoot, "business", "stale-refunds.md"), knowledgeDoc("stale-refunds", { status: "stale", trust: "stale", topics: ["refunds"] }));
    fs.writeFileSync(path.join(knowledgeRoot, "business", "draft-refunds.md"), knowledgeDoc("draft-refunds", { status: "draft", trust: "draft", topics: ["refunds"] }));

    const aware = resolveTaskContext(input(fixture));
    expect(aware.selected_context.find((entry) => entry.knowledge_id === "stale-refunds")?.freshness.state).toBe("stale");
    expect(aware.selected_context.some((entry) => entry.knowledge_id === "draft-refunds")).toBe(true);
    const cost = resolveTaskContext(input(fixture, { contextMode: "cost-optimized" }));
    expect(cost.selected_context.some((entry) => ["stale-refunds", "draft-refunds"].includes(entry.knowledge_id))).toBe(false);
    expect(cost.diagnostics.filter((entry) => ["stale-refunds", "draft-refunds"].includes(entry.knowledge_id ?? "")).every((entry) => entry.state === "stale" || entry.state === "rejected")).toBe(true);
  });

  it("does not trust approved labels in knowledge that changed since human approval (R09)", () => {
    const fixture = workspaceFixture();
    const base = defaultContextResolverIo();
    const matching = resolveTaskContext(input(fixture, { contextMode: "cost-optimized", io: { ...base, approvalState: () => "matches-approved" } }));
    expect(matching.selected_context.some((entry) => entry.knowledge_id === "refunds")).toBe(true);
    expect(matching.selected_context.find((entry) => entry.knowledge_id === "refunds")?.trust).toBe("approved");

    const drifted = resolveTaskContext(input(fixture, { contextMode: "cost-optimized", io: { ...base, approvalState: () => "changed-since-approval" } }));
    expect(drifted.selected_context.some((entry) => entry.knowledge_id === "refunds")).toBe(false);
    expect(drifted.diagnostics.some((entry) => entry.repo_id === "managed-service" && entry.reasons.some((reason) => reason.includes("changed since human approval")))).toBe(true);

    const unverifiable = resolveTaskContext(input(fixture, { contextMode: "cost-optimized", io: { ...base, approvalState: () => { throw new Error("Knowledge document main.md is too large"); } } }));
    expect(unverifiable.selected_context.some((entry) => entry.knowledge_id === "refunds")).toBe(false);
    expect(unverifiable.diagnostics.some((entry) => entry.reasons.some((reason) => reason.includes("could not be verified")))).toBe(true);

    const aware = resolveTaskContext(input(fixture, { io: { ...base, approvalState: () => "changed-since-approval" } }));
    for (const entry of aware.selected_context.filter((item) => item.repo_id === "managed-service")) {
      expect(["approved", "verified"].includes(entry.trust)).toBe(false);
    }
  });

  it("binds workspace-member trust to the control repo's approval record and fails closed on invalid knowledge (F04, H2)", () => {
    const fixture = workspaceFixture();
    const knowledgeRoot = path.join(fixture.managed, "knowledge");
    const refundsSelected = (project: any) => resolveTaskContext(input(fixture, { project, contextMode: "cost-optimized" }))
      .selected_context.some((entry) => entry.knowledge_id === "refunds");
    const withApproval = (revision: string) => {
      const project: any = structuredClone(fixture.project);
      project.workspace.repos[0].knowledge.approval = { repo_id: "managed-service", approved_at: "2026-08-01T00:00:00Z", actor_type: "human", content_revision: revision, artifact_hashes: {}, approved_coverage: "fixture" };
      return project;
    };
    // No approval record: frontmatter alone cannot claim approval.
    expect(refundsSelected(fixture.project)).toBe(false);
    // This fixture is structurally invalid (no owners, incomplete category coverage). The real
    // approval workflow refuses invalid revisions, so a hash-matching record on invalid knowledge
    // can only come from tampering: it must fail closed (final review H2). The positive path,
    // a matching record on valid knowledge, is covered through the approvalState hook above.
    const validation = validateKnowledgeRoot(knowledgeRoot, "managed-service", false);
    expect(validation.status).toBe("invalid");
    expect(refundsSelected(withApproval(validation.content_revision))).toBe(false);
    // Editing the member's knowledge after approval keeps it unapproved.
    fs.appendFileSync(path.join(knowledgeRoot, "business", "refunds.md"), "Edited after approval.\n");
    expect(refundsSelected(withApproval(validation.content_revision))).toBe(false);
  });

  it("never selects an indexed knowledge document that is a symlink, even inside the knowledge root (H2)", () => {
    const fixture = workspaceFixture();
    const doc = path.join(fixture.managed, "knowledge", "business", "refunds.md");
    const hidden = path.join(fixture.managed, "knowledge", "business", "refunds-body.txt");
    fs.renameSync(doc, hidden);
    try { fs.symlinkSync("refunds-body.txt", doc); } catch { return; }
    const result = resolveTaskContext(input(fixture, { contextMode: "cost-optimized" }));
    expect(result.selected_context.some((entry) => entry.knowledge_id === "refunds")).toBe(false);
    expect(result.diagnostics.some((entry) => entry.state === "blocked" && entry.reasons.some((reason) => reason.includes("symlink")))).toBe(true);
  });

  it("never selects a knowledge document whose on-disk name differs in case (re-review H2)", () => {
    const fixture = workspaceFixture();
    const dir = path.join(fixture.managed, "knowledge", "business");
    fs.renameSync(path.join(dir, "refunds.md"), path.join(dir, "refunds.MD"));
    if (!fs.existsSync(path.join(dir, "refunds.md"))) return; // case-sensitive filesystem: nothing to bypass
    const result = resolveTaskContext(input(fixture, { contextMode: "cost-optimized" }));
    expect(result.selected_context.some((entry) => entry.knowledge_id === "refunds")).toBe(false);
  });

  it("blocks unauthorized repositories, missing bindings, invalid bindings, and missing managed indexes", () => {
    const fixture = workspaceFixture();
    expect(resolveTaskContext(input(fixture, { repositories: { primary: "not-registered" } })).status).toBe("blocked");
    expect(resolveTaskContext(input(fixture, { local: { repo_connections: {} } })).status).toBe("blocked");
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-not-git-")); roots.push(plain);
    expect(resolveTaskContext(input(fixture, { local: { repo_connections: { "managed-service": { path: plain } } }, repositories: { primary: "managed-service" } })).status).toBe("blocked");
    fs.rmSync(path.join(fixture.managed, "knowledge", "index.md"));
    expect(resolveTaskContext(input(fixture, { repositories: { primary: "managed-service" } })).status).toBe("blocked");
  });

  it("replays unchanged revisions and invalidates changed selected documents", () => {
    const fixture = workspaceFixture();
    const first = resolveTaskContext(input(fixture));
    const replay = resolveTaskContext(input(fixture, { priorSelection: first.selected_context }));
    expect(replay.telemetry.selection_replay_hits).toBe(first.selected_context.length);
    const selected = path.join(fixture.managed, "knowledge", "business", "refunds.md");
    fs.appendFileSync(selected, "changed\n");
    const changed = resolveTaskContext(input(fixture, { priorSelection: first.selected_context }));
    expect(changed.telemetry.invalidated_selections).toBe(1);
  });

  it("keeps telemetry private and benchmark output repeatable with measured bytes and estimated tokens", () => {
    const fixture = workspaceFixture();
    const result = resolveTaskContext(input(fixture));
    const telemetry = serializeContextTelemetry(result.telemetry);
    expect(telemetry).not.toContain(fixture.control);
    expect(telemetry).not.toContain(fixture.managed);
    expect(telemetry).not.toContain("# refunds");
    const one = runContextBenchmark("managed-plus-reference-trigger-mix", input(fixture));
    const two = runContextBenchmark("managed-plus-reference-trigger-mix", input(fixture));
    expect({ ...one }).toEqual({ ...two });
    expect(one.measurement).toBe("bytes-measured-tokens-estimated");
    expect(one.eager_bytes).toBeGreaterThan(one.selected_bytes);
    expect(one.reduction_percentage).toBeGreaterThan(0);
  });

  it("rejects traversal and symlinks that escape the registered knowledge root", () => {
    const fixture = workspaceFixture();
    expect(() => resolveRepositoryFile(fixture.managed, "../outside.md")).toThrow(/traversal/i);
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-outside-")); roots.push(outside);
    fs.writeFileSync(path.join(outside, "secret.md"), "not knowledge");
    const link = path.join(fixture.managed, "knowledge", "outside-link");
    fs.symlinkSync(outside, link, "junction");
    expect(() => resolveRepositoryFile(path.join(fixture.managed, "knowledge"), "outside-link/secret.md")).toThrow(/symlink escapes/i);
  });
});

describe("structured persistence and bounded worker generation", () => {
  it("migrates legacy loaded_documents without discarding the original list", () => {
    const migrated = normalizeTaskManifestContext({ repos: { primary: "managed-service" }, lifecycle: { current_phase: "analysis" }, context: { strategy: "fresh-session", loaded_documents: [".atlas-project/knowledge/business/refunds.md"] } }, "2026-08-04T12:00:00.000Z");
    expect(migrated.migrated).toBe(true);
    expect(migrated.manifest.context.loaded_documents).toBeUndefined();
    expect(migrated.manifest.context.legacy_loaded_documents).toEqual([".atlas-project/knowledge/business/refunds.md"]);
    expect(migrated.manifest.context.selected_context[0]).toMatchObject({ repo_id: "managed-service", content_revision: "unknown", selection_reasons: ["legacy:loaded-document"] });
  });

  it("records schema-valid selections and generates a schema-valid worker envelope", () => {
    const fixture = workspaceFixture();
    const result = resolveTaskContext(input(fixture));
    const template = parseYaml(fs.readFileSync(path.join(process.cwd(), "framework/templates/task-manifest.yaml"), "utf8")) as any;
    template.task = { id: "TASK-42", title: "Context fixture" };
    template.repos.primary = "managed-service";
    template.repos.supporting = ["reference-docs"];
    template.lifecycle.current_phase = "analysis";
    const manifest = recordContextSelection(template, result);
    const ctx = loadFramework();
    expect(() => new SchemaValidator(ctx).assertValid("task-manifest.schema.json", manifest, "fixture manifest")).not.toThrow();
    const envelope = generateWorkerEnvelope(ctx, {
      worker: "context-validator", taskId: "TASK-42", phase: "analysis", objective: "Validate selected refund context",
      approvedRepositoryIds: ["managed-service", "reference-docs"], selectedContext: result.selected_context,
      allowedReadPaths: ["src/payments/**"], allowedWritePaths: ["artifacts/context.md"], requiredOutputArtifact: "artifacts/context.md",
      contextMode: "knowledge-aware", generatedAt: "2026-08-04T12:00:00.000Z", sequence: 1,
    });
    expect(envelope.selected_knowledge).toEqual(result.selected_context);
    expect(envelope.allowed_scope.paths).not.toContain("**/*");
    expect(() => new SchemaValidator(ctx).assertValid("context-envelope.schema.json", envelope, "fixture envelope")).not.toThrow();
    expect(() => generateWorkerEnvelope(ctx, {
      worker: "integration-agent", taskId: "TASK-42", phase: "analysis", objective: "Read one external item",
      approvedRepositoryIds: ["managed-service"], selectedContext: [], allowedReadPaths: [], allowedWritePaths: ["artifacts/external.md"],
      requiredOutputArtifact: "artifacts/external.md", integrationPermissions: { "issue-tracker": { "read-work-item": "allowed" } },
      contextMode: "knowledge-aware", generatedAt: "2026-08-04T12:00:00.000Z", sequence: 2,
    })).toThrow(/parent integration access is not inherited/i);
  });

  it("runs an end-to-end control/managed/reference workspace preflight and replays it in a fresh invocation", () => {
    const fixture = workspaceFixture();
    const ns = { runtimeDir: ".atlas", projectDir: ".atlas-project", localDir: ".atlas-local", tasksDir: ".atlas-local/tasks" };
    fs.mkdirSync(path.join(fixture.control, ns.runtimeDir), { recursive: true });
    fs.mkdirSync(path.join(fixture.control, ns.projectDir), { recursive: true });
    fs.mkdirSync(path.join(fixture.control, ns.localDir), { recursive: true });
    fs.writeFileSync(path.join(fixture.control, ns.runtimeDir, "manifest.yaml"), `schema_version: 1\nengine: { id: poimen, cli_package: poimen-cli-local, cli_version: 0.1.0, framework_version: 0.1.0 }\nnamespace: { id: atlas, display_name: Atlas, locked: true }\npaths: { runtime: .atlas, project: .atlas-project, local: .atlas-local, tasks: .atlas-local/tasks }\ncommands: { skill_prefix: atlas }\nidentity: { mode: workspace, repo: { id: control-hub }, workspace: { id: workspace-hub, role: root } }\n`);
    fs.writeFileSync(path.join(fixture.control, ns.projectDir, "project.yaml"), `schema_version: 1\nrepo: { id: control-hub }\ncontext: { mode: knowledge-aware }\nworkspace:\n  id: workspace-hub\n  role: root\n  repos:\n    - id: managed-service\n      enabled: true\n      knowledge: { initialization_status: initialized, placement_policy: target-repo }\n    - id: reference-docs\n      enabled: true\n      knowledge: { initialization_status: registered, placement_policy: reference-only }\n`);
    fs.writeFileSync(path.join(fixture.control, ns.localDir, "config.yaml"), `schema_version: 1\nnamespace_id: atlas\nrepo_connections:\n  managed-service: { path: ${JSON.stringify(fixture.managed)} }\n  reference-docs: { path: ${JSON.stringify(fixture.reference)} }\n`);
    const task = parseYaml(fs.readFileSync(path.join(process.cwd(), "framework/templates/task-manifest.yaml"), "utf8")) as any;
    task.task = { id: "TASK-42", title: "Workspace preflight" };
    task.repos.primary = "managed-service"; task.repos.supporting = ["reference-docs"];
    task.lifecycle.current_phase = "analysis";
    const taskDir = path.join(fixture.control, ns.tasksDir, "TASK-42"); fs.mkdirSync(taskDir, { recursive: true });
    fs.writeFileSync(path.join(taskDir, "manifest.yaml"), stringifyYaml(task));
    const skillDir = path.join(fixture.control, ns.projectDir, "skills", "refund-skill");
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, "skill.yaml"), "id: refund-skill\nname: Refund Skill\ndescription: Refund guidance\nscope: project\nstatus: active\ninvocation: { explicit_only: false }\n");
    fs.writeFileSync(path.join(skillDir, "instructions.md"), "Review refund behavior.\n");
    fs.writeFileSync(path.join(fixture.control, ns.projectDir, "skill-mappings.yaml"), "version: 1\nmappings:\n  - skill_id: refund-skill\n    scope: project\n    policy: suggest\n    phases: [analysis]\n    path_prefixes: [src/payments]\n    topics: []\n");
    const output: string[] = [];
    const deps = { out: (line: string) => output.push(line), now: () => "2026-08-04T12:00:00.000Z" };
    const options = { task: "TASK-42", phase: "analysis", topic: ["refunds"], changedPath: ["src/payments/RefundService.ts"], worker: "context-validator", objective: "Validate refund context", artifact: "artifacts/context.md", read: ["src/payments/**"], write: ["artifacts/context.md"], json: true };
    expect(runContextResolveCommand(fixture.control, options, deps)).toBe(0);
    expect(JSON.parse(output[0]!).skill_suggestions).toMatchObject([{ skill_id: "refund-skill", status: "suggested; invocation unverified" }] as any);
    const routing = JSON.parse(fs.readFileSync(path.join(fixture.control, ns.localDir, "tasks", "TASK-42", "skill-routing.jsonl"), "utf8").trim());
    expect(routing).toMatchObject({ phase: "analysis", selection: "suggested", invocation: "unverified", outcome: "candidate" });
    const persisted = parseYaml(fs.readFileSync(path.join(taskDir, "manifest.yaml"), "utf8")) as any;
    expect(persisted.context.selected_context).toHaveLength(2);
    expect(fs.readdirSync(path.join(fixture.control, ns.localDir, "tasks", "TASK-42", "envelopes"))).toHaveLength(1);
    expect(runContextResolveCommand(fixture.control, { ...options, worker: undefined, objective: undefined, artifact: undefined }, deps)).toBe(0);
    const telemetry = fs.readFileSync(path.join(fixture.control, ns.localDir, "tasks", "TASK-42", "context-telemetry.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(telemetry).toHaveLength(2);
    // No topic or changed path: the selection is kept, but the call's own records are not dropped.
    output.length = 0;
    runContextResolveCommand(fixture.control, { ...options, topic: [], changedPath: [], worker: undefined, objective: undefined, artifact: undefined, agentContext: ["managed-service:docs/notes.md:read for the check"] }, deps);
    const kept = parseYaml(fs.readFileSync(path.join(taskDir, "manifest.yaml"), "utf8")) as any;
    expect(kept.context.selected_context).toHaveLength(2);
    expect(kept.context.agent_reported_context).toEqual([{ repo_id: "managed-service", relative_path: "docs/notes.md", reason: "read for the check" }]);
    expect(JSON.parse(output[0]!).prior_selection_kept).toBe(true);
    expect(telemetry[1].selection_replay_hits).toBe(2);

    persisted.lifecycle.current_phase = "implementation";
    fs.writeFileSync(path.join(taskDir, "manifest.yaml"), stringifyYaml(persisted));
    output.length = 0;
    expect(runContextResolveCommand(fixture.control, { ...options, phase: "implementation" }, deps)).toBe(1);
    const blocked = JSON.parse(output.join("\n"));
    expect(blocked.status).toBe("blocked");
    expect(blocked.context_strategy).toBe("knowledge-aware");
    expect(blocked.knowledge_reconciliation_check).toMatchObject({ status: "invalid", stage: "plan" });
    expect(blocked.knowledge_reconciliation_check.findings.join(" ")).toMatch(/reason/i);
    expect(fs.readdirSync(path.join(fixture.control, ns.localDir, "tasks", "TASK-42", "envelopes"))).toHaveLength(1);
  });

  it("persists blocked diagnostics without generating a worker envelope", () => {
    const fixture = workspaceFixture();
    const ns = { runtimeDir: ".atlas", projectDir: ".atlas-project", localDir: ".atlas-local", tasksDir: ".atlas-local/tasks" };
    fs.mkdirSync(path.join(fixture.control, ns.runtimeDir), { recursive: true });
    fs.mkdirSync(path.join(fixture.control, ns.projectDir), { recursive: true });
    fs.mkdirSync(path.join(fixture.control, ns.localDir), { recursive: true });
    fs.writeFileSync(path.join(fixture.control, ns.runtimeDir, "manifest.yaml"), `schema_version: 1\nengine: { id: poimen, cli_package: poimen-cli-local, cli_version: 0.1.0, framework_version: 0.1.0 }\nnamespace: { id: atlas, display_name: Atlas, locked: true }\npaths: { runtime: .atlas, project: .atlas-project, local: .atlas-local, tasks: .atlas-local/tasks }\ncommands: { skill_prefix: atlas }\nidentity: { mode: workspace, repo: { id: control-hub }, workspace: { id: workspace-hub, role: root } }\n`);
    fs.writeFileSync(path.join(fixture.control, ns.projectDir, "project.yaml"), `schema_version: 1\nrepo: { id: control-hub }\ncontext: { mode: knowledge-aware }\nworkspace: { id: workspace-hub, role: root, repos: [{ id: managed-service, enabled: true, knowledge: { initialization_status: initialized, placement_policy: target-repo } }] }\n`);
    fs.writeFileSync(path.join(fixture.control, ns.localDir, "config.yaml"), "schema_version: 1\nnamespace_id: atlas\nrepo_connections: {}\n");
    const task = parseYaml(fs.readFileSync(path.join(process.cwd(), "framework/templates/task-manifest.yaml"), "utf8")) as any;
    task.task = { id: "TASK-BLOCKED", title: "Blocked context" };
    task.repos.primary = "managed-service";
    task.lifecycle.current_phase = "analysis";
    const taskDir = path.join(fixture.control, ns.tasksDir, "TASK-BLOCKED");
    fs.mkdirSync(taskDir, { recursive: true });
    fs.writeFileSync(path.join(taskDir, "manifest.yaml"), stringifyYaml(task));

    const exit = runContextResolveCommand(fixture.control, {
      task: "TASK-BLOCKED", phase: "analysis", topic: ["refunds"], changedPath: [], worker: "context-validator",
      objective: "Validate context", artifact: "artifacts/context.md", read: [], write: [], json: true,
    }, { out: () => undefined, now: () => "2026-08-04T12:00:00.000Z" });
    expect(exit).toBe(1);
    expect(fs.existsSync(path.join(taskDir, "envelopes"))).toBe(false);
    const persisted = parseYaml(fs.readFileSync(path.join(taskDir, "manifest.yaml"), "utf8")) as any;
    expect(persisted.context.resolver_status).toBe("blocked");
  });
});

describe("knowledge approval record location contract", () => {
  it("both approval workflows name the record locations context resolution reads (F04)", () => {
    const root = path.resolve(import.meta.dirname, "..", "..");
    for (const workflow of ["knowledge-approve.md", "workspace-knowledge.md"]) {
      const text = fs.readFileSync(path.join(root, "framework", "workflows", workflow), "utf8");
      expect(text).toContain("onboarding.knowledge_approval");
      expect(text).toContain("workspace.repos[<repo-id>].knowledge.approval");
    }
  });
});
