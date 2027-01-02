import { validateKnowledgeRoot } from "../../src/knowledge/validator.js";
import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { spawnSync } from "node:child_process";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand, runFocusedModelManagement } from "../../src/commands/config-command.js";
import { runStatusCommand } from "../../src/commands/status-command.js";
import { resolvePoimenReadiness } from "../../src/readiness/resolver.js";
import { serializeProjectConfig } from "../../src/config/project-config.js";
import { serializeLocalConfig } from "../../src/config/local-config.js";
import type { ModelMappingPrompts } from "../../src/ui/model-prompts.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

function availableDeps() {
  return makeDeps({ probeVersion: (command) => ({ ok: true, output: `${command} 1.2.3` }) });
}

async function configured(mode: "standalone" | "workspace" = "standalone", agents = ["claude-code"]): Promise<string> {
  const root = makeRepo(); dirs.push(root);
  const { deps } = availableDeps();
  expect(await runConfigCommand(root, {
    agent: agents, mode, ...(mode === "workspace" ? { workspaceRole: "root" as const, repoId: "control-repo", workspaceId: "sample-workspace" } : {}),
    dryRun: false, yes: true,
  }, deps)).toBe(0);
  return root;
}

function output(root: string): string {
  const t = makeDeps();
  runStatusCommand(root, t.deps);
  return t.output.join("\n");
}

function addWorkspaceRepo(root: string, id: string, binding?: string): void {
  const projectFile = path.join(root, ".poimen-project", "project.yaml");
  const localFile = path.join(root, ".poimen-local", "config.yaml");
  const project: any = parseYaml(fs.readFileSync(projectFile, "utf8"));
  const local: any = parseYaml(fs.readFileSync(localFile, "utf8"));
  project.workspace.repos.push({ id, display_name: id, enabled: true, base_branch: "main", classification: { repo_type: "backend-service", source: "human", status: "confirmed" }, knowledge: { initialization_status: "registered", placement_policy: "target-repo" } });
  if (binding) local.repo_connections[id] = { path: binding };
  fs.writeFileSync(projectFile, serializeProjectConfig(project));
  fs.writeFileSync(localFile, serializeLocalConfig(local));
}

function recordApproval(control: string, base: string, repoId: string): void {
  const file = path.join(control, ".poimen-project", "project.yaml");
  const project = parseYaml(fs.readFileSync(file, "utf8"));
  const { content_revision, artifact_hashes, coverage } = validateKnowledgeRoot(base, repoId, true);
  const approval = { repo_id: repoId, approved_at: "2026-11-29T00:00:00Z", actor_type: "human", content_revision, artifact_hashes, approved_coverage: coverage };
  if (project.repo.id === repoId) project.onboarding.knowledge_approval = approval;
  else project.workspace.repos.find((repo: any) => repo.id === repoId).knowledge.approval = approval;
  fs.writeFileSync(file, serializeProjectConfig(project));
}

function writeKnowledge(root: string, repoId: string, status: "draft" | "approved", coverage = "business-only", fullScan = coverage === "complete"): void {
  const base = path.join(root, ".poimen-project", "knowledge");
  writeKnowledgeAt(base, repoId, status, coverage, fullScan);
  if (status === "approved") recordApproval(root, base, repoId);
}

function writeKnowledgeAt(base: string, repoId: string, status: "draft" | "approved", coverage = "business-only", fullScan = coverage === "complete"): void {
  const categories = fullScan ? ["architecture", "business", "contracts", "data", "testing", "operations"] : ["business"];
  const categoryCoverage = fullScan ? `\ncategory_coverage:\n${categories.map((category) => `  - category: ${category}\n    status: covered`).join("\n")}` : "";
  const links = categories.map((category) => `- [${category}](${category}/feature.md)`).join("\n");
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, "index.md"), `---\nlayout: repo-feature-oriented\nrepo_id: ${repoId}\nscan_mode: ${fullScan ? "full" : "business"}\ncoverage: ${JSON.stringify(coverage)}\nstatus: ${status}\ntrust: ${status}${categoryCoverage}\n---\n# Knowledge\n${links}\n`);
  for (const category of categories) {
    fs.mkdirSync(path.join(base, category), { recursive: true });
    fs.writeFileSync(path.join(base, category, "feature.md"), `---\nfeature: feature\ncategory: ${category}\nstatus: ${status}\ntrust: ${status}\nowner: test\ntopic_triggers: [feature]\npath_triggers: [src/**]\nlast_validated: null\nevidence: [README.md]\n---\n# Feature\nEvidence-backed content.\n`);
  }
}

function writeTaskManifest(root: string, directory: string, values: { id: string; phase: string; mode: "manual" | "auto"; paused?: boolean }): void {
  const manifest: any = parseYaml(fs.readFileSync(path.join(process.cwd(), "framework", "templates", "task-manifest.yaml"), "utf8"));
  manifest.task = { id: values.id, title: values.id };
  manifest.lifecycle.current_phase = values.phase;
  manifest.lifecycle.execution_mode = values.mode;
  delete manifest.lifecycle.workflow_selection; // Fixture represents a pre-selection task.
  manifest.lifecycle.auto_run = values.mode === "manual" ? {
    status: "not-requested", authorized_by: null, authorized_at: null, source_reference: null,
    paused_at_phase: null, pause_reason: null, resumed_by: null, resumed_at: null,
  } : {
    status: values.paused ? "paused" : "running", authorized_by: "Test Human", authorized_at: "2026-08-27T00:00:00Z", source_reference: "test",
    paused_at_phase: values.paused ? values.phase : null, pause_reason: values.paused ? "Blocking clarification" : null, resumed_by: null, resumed_at: null,
  };
  const dir = path.join(root, ".poimen-local", "tasks", directory);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.yaml"), stringifyYaml(manifest));
}

describe("poimen status readiness", () => {
  it("is read-only and orients an unconfigured repository", () => {
    const root = makeRepo(); dirs.push(root); const before = snapshot(root);
    const text = output(root);
    expect(text).toContain("poimen setup");
    expect(text).toContain("Read-only");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("shows fresh standalone setup with optional models/integrations and one-of-many Workspace Knowledge choices", async () => {
    const root = await configured("standalone", ["claude-code", "codex"]); const before = snapshot(root); const text = output(root);
    expect(text).toContain("Optional — not configured. Coding agents may use native model selection.");
    expect(text).toContain("Optional — none selected");
    expect(text).toContain("/poimen-knowledge --here");
    expect(text).toContain("$poimen-knowledge --here");
    expect(text).toContain("Run one Workspace Knowledge command, not all of them.");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("handles workspace registration and binding precedence with actual repo IDs", async () => {
    const root = await configured("workspace");
    expect(output(root)).toContain("poimen repo add");
    addWorkspaceRepo(root, "api-service");
    let text = output(root);
    expect(text).toContain("poimen repo update api-service --path <path>");
    expect(text).not.toContain("repo --id <repo-id>");
    const source = makeRepo(); dirs.push(source); spawnSync("git", ["init", "-q", source], { shell: false }); addWorkspaceRepo(root, "web-app", source);
    text = output(root);
    expect(text).toContain("api-service");
    expect(text).toContain("web-app");
    expect(text).toContain("repo --id web-app");
    expect(text).not.toContain("repo --id <repo-id>");
  });

  it("uses the authoritative member route and recognizes initialized target-repo knowledge", async () => {
    const root = await configured("workspace");
    const source = makeRepo(); dirs.push(source); spawnSync("git", ["init", "-q", source], { shell: false });
    addWorkspaceRepo(root, "api-service", source);
    writeKnowledgeAt(path.join(source, "knowledge"), "api-service", "approved", "complete");
    expect(resolvePoimenReadiness(root).repositories[0]!.knowledge).toBe("draft");
    recordApproval(root, path.join(source, "knowledge"), "api-service");
    const report = resolvePoimenReadiness(root);
    expect(report.repositories[0]!.knowledge).toBe("approved");
    expect(report.next.kind).toBe("requirements");
  });

  it("recommends the executable knowledge-placement option for a reference-only member", async () => {
    const root = await configured("workspace");
    const source = makeRepo(); dirs.push(source); spawnSync("git", ["init", "-q", source], { shell: false });
    addWorkspaceRepo(root, "api-service", source);
    const projectFile = path.join(root, ".poimen-project", "project.yaml");
    const project: any = parseYaml(fs.readFileSync(projectFile, "utf8"));
    project.workspace.repos[0].knowledge.placement_policy = "reference-only";
    fs.writeFileSync(projectFile, serializeProjectConfig(project));
    const report = resolvePoimenReadiness(root);
    expect(report.next.commands[0]!.command).toBe("poimen repo update api-service --knowledge-placement target-repo");
    const parsed = spawnSync(process.execPath, [path.join(process.cwd(), "dist", "cli.js"), "repo", "update", "api-service", "--knowledge-placement", "target-repo", "--dry-run", "--yes"], { cwd: root, encoding: "utf8", shell: false });
    expect(parsed.status).toBe(0);
    expect(parsed.stderr).toBe("");
  });

  it("derives partial draft and approved next actions without blocking Requirements", async () => {
    const root = await configured();
    const project: any = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8"));
    const repoId = project.repo.id;
    writeKnowledge(root, repoId, "draft", "business-only");
    let report = resolvePoimenReadiness(root);
    expect(report.repositories[0]!.knowledge).toBe("partial");
    expect(report.repositories[0]!.coverage).toBe("business-only");
    expect(report.next.kind).toBe("review-knowledge");
    expect(report.next.commands.some((item) => item.command.includes("requirements"))).toBe(true);
    writeKnowledge(root, repoId, "approved", "complete");
    report = resolvePoimenReadiness(root);
    expect(report.repositories[0]!.knowledge).toBe("approved");
    expect(report.next.kind).toBe("requirements");
  });

  it("downgrades edited approved knowledge and warns before requirements", async () => {
    const root = await configured();
    const project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
    writeKnowledge(root, project.repo.id, "approved", "complete");
    fs.appendFileSync(path.join(root, ".poimen-project/knowledge/data/feature.md"), "Changed fact");
    const report = resolvePoimenReadiness(root);
    expect(report.repositories[0]!.knowledge).toBe("draft");
    expect(report.repositories[0]!.detail).toContain("changed-since-approval");
    expect(report.next.kind).toBe("review-knowledge");
  });

  it("treats agent-written full coverage with precise detail as complete, and bounded text as partial", async () => {
    const root = await configured();
    const project: any = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8"));
    const repoId = project.repo.id;
    // Exact text a real Claude Code Workspace Knowledge run recorded for a complete scan.
    writeKnowledge(root, repoId, "approved", "Full — all 5 tracked files inspected (src/cart.js, README.md)", true);
    let report = resolvePoimenReadiness(root);
    expect(report.repositories[0]!.knowledge).toBe("approved");
    expect(report.next.kind).toBe("requirements");
    for (const bounded of ["fullstack services only", "business scan: src/billing only", "partial — full later"]) {
      writeKnowledge(root, repoId, "approved", bounded, true);
      report = resolvePoimenReadiness(root);
      expect(report.repositories[0]!.knowledge).toBe("partial");
    }
  });

  it("shows active manual and paused Auto tasks from persisted manifests", async () => {
    const root = await configured();
    writeTaskManifest(root, "TASK-1", { id: "TASK-1", phase: "analysis", mode: "manual" });
    let text = output(root);
    expect(text).toContain("TASK-1"); expect(text).toContain("Phase: Analysis"); expect(text).toContain("poimen-analysis");
    writeTaskManifest(root, "TASK-1", { id: "TASK-1", phase: "clarification", mode: "auto", paused: true });
    text = output(root);
    expect(text).toContain("Blocking clarification"); expect(text).toContain("poimen-clarify --resume");
  });

  it("blocks ambiguous and malformed active task state instead of selecting or ignoring it", async () => {
    const root = await configured();
    writeTaskManifest(root, "TASK-1", { id: "TASK-1", phase: "analysis", mode: "manual" });
    writeTaskManifest(root, "TASK-2", { id: "TASK-2", phase: "plan", mode: "manual" });
    let report = resolvePoimenReadiness(root);
    expect(report.blockers.some((item) => item.includes("Multiple non-terminal tasks"))).toBe(true);
    expect(report.next.title).toBe("Repair active task state");
    fs.writeFileSync(path.join(root, ".poimen-local", "tasks", "TASK-2", "manifest.yaml"), "task: [malformed");
    report = resolvePoimenReadiness(root);
    expect(report.blockers.some((item) => item.includes("malformed or invalid"))).toBe(true);
    expect(report.next.kind).not.toBe("requirements");
  });

  it("returns exit 0 for rendered unconfigured, blocker, and ready status results", async () => {
    const unconfigured = makeRepo(); dirs.push(unconfigured);
    expect(runStatusCommand(unconfigured, makeDeps().deps)).toBe(0);
    const blocker = await configured("workspace"); addWorkspaceRepo(blocker, "api-service");
    expect(runStatusCommand(blocker, makeDeps().deps)).toBe(0);
    const ready = await configured();
    const project: any = parseYaml(fs.readFileSync(path.join(ready, ".poimen-project", "project.yaml"), "utf8"));
    writeKnowledge(ready, project.repo.id, "approved", "complete");
    expect(runStatusCommand(ready, makeDeps().deps)).toBe(0);
  });

  it("focused interactive model set records only explicit attestation as verified", async () => {
    const root = await configured();
    const prompts = (verified: boolean): ModelMappingPrompts => ({
      agent: async () => "claude-code", capability: async () => "deep-reasoning", model: async () => verified ? "model-attested" : "model-pending", verified: async () => verified, addAnother: async () => false,
    });
    expect(await runFocusedModelManagement(root, { dryRun: false, yes: true }, availableDeps().deps, undefined, prompts(true))).toBe(0);
    let local: any = parseYaml(fs.readFileSync(path.join(root, ".poimen-local", "config.yaml"), "utf8"));
    expect(local.agents["claude-code"].model_mapping_verification["deep-reasoning"].status).toBe("pending");
    expect(await runFocusedModelManagement(root, { dryRun: false, yes: true }, availableDeps().deps, undefined, { ...prompts(true), existing: async () => "verify" })).toBe(0);
    local = parseYaml(fs.readFileSync(path.join(root, ".poimen-local", "config.yaml"), "utf8"));
    expect(local.agents["claude-code"].model_mapping_verification["deep-reasoning"].status).toBe("passed");
    expect(await runFocusedModelManagement(root, { dryRun: false, yes: true }, availableDeps().deps, undefined, prompts(false))).toBe(0);
    local = parseYaml(fs.readFileSync(path.join(root, ".poimen-local", "config.yaml"), "utf8"));
    expect(local.agents["claude-code"].model_mapping_verification["deep-reasoning"].status).toBe("pending");
  });
});
