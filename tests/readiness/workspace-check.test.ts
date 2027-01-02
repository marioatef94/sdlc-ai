import { validateKnowledgeRoot } from "../../src/knowledge/validator.js";
import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { checkWorkspace } from "../../src/readiness/workspace-check.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });
function git(root: string, ...args: string[]): void {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", shell: false });
  if (result.status !== 0) throw new Error(result.stderr);
}
async function configured(mode: "standalone" | "workspace" = "standalone") {
  const root = makeRepo(); dirs.push(root); git(root, "init", "-q");
  const { deps } = makeDeps({ probeVersion: (command) => ({ ok: true, output: `${command} 1.2.3` }) });
  expect(await runConfigCommand(root, { agent: ["claude-code"], mode, ...(mode === "workspace" ? { workspaceRole: "root" as const, repoId: "control", workspaceId: "demo" } : {}), dryRun: false, yes: true }, deps)).toBe(0);
  return root;
}
function task(root: string, id = "TASK-1", mode: "manual" | "auto" = "manual") {
  const manifest: any = parseYaml(fs.readFileSync(path.join(process.cwd(), "framework", "templates", "task-manifest.yaml"), "utf8"));
  manifest.task = { id, title: id }; manifest.lifecycle.current_phase = "analysis"; manifest.lifecycle.execution_mode = mode;
  delete manifest.lifecycle.workflow_selection; // Exercise legacy full-workflow compatibility.
  if (mode === "auto") manifest.lifecycle.auto_run = { status: "paused", authorized_by: "Human", authorized_at: "2026-09-20T00:00:00Z", source_reference: "request", paused_at_phase: "analysis", pause_reason: "required input", resumed_by: null, resumed_at: null };
  const dir = path.join(root, ".poimen-local", "tasks", id); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.yaml"), stringifyYaml(manifest));
  return { manifest, file: path.join(dir, "manifest.yaml") };
}
function approvedKnowledge(root: string, project: any): void {
  const repoId = project.repo.id;
  const base = path.join(root, ".poimen-project", "knowledge"); const categories = ["architecture", "business", "contracts", "data", "testing", "operations"];
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, "index.md"), `---\nlayout: repo-feature-oriented\nrepo_id: ${repoId}\nscan_mode: full\ncoverage: complete\nstatus: approved\ntrust: approved\ncategory_coverage:\n${categories.map((category) => `  - category: ${category}\n    status: covered`).join("\n")}\n---\n# Knowledge\n${categories.map((category) => `- [${category}](${category}/feature.md)`).join("\n")}\n`);
  for (const category of categories) { fs.mkdirSync(path.join(base, category), { recursive: true }); fs.writeFileSync(path.join(base, category, "feature.md"), `---\nfeature: feature\ncategory: ${category}\nstatus: approved\ntrust: approved\nowner: test\ntopic_triggers: [feature]\npath_triggers: [src/**]\nlast_validated: null\nevidence: [README.md]\n---\n# Feature\nEvidence-backed content.\n`); }
  const { content_revision, artifact_hashes } = validateKnowledgeRoot(base, project.repo.id, true);
  project.onboarding.knowledge_approval = { repo_id: project.repo.id, approved_at: "2026-11-29T00:00:00Z", actor_type: "human", content_revision, artifact_hashes, approved_coverage: "complete" };
  fs.writeFileSync(path.join(root, ".poimen-project/project.yaml"), stringifyYaml(project));
}

describe("workspace operational readiness", () => {
  it("reports a clean single repository as ready", async () => {
    const root = await configured();
    const project: any = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8"));
    approvedKnowledge(root, project);
    git(root, "config", "user.email", "test@example.invalid"); git(root, "config", "user.name", "Test");
    git(root, "add", "."); git(root, "commit", "-qm", "configured");
    const result = checkWorkspace(root);
    expect(result.repositories[0]?.dirty).toBe(false);
    expect(result.overall).toBe("READY");
  });
  it("checks a configured single repository without mutating it", async () => {
    const root = await configured(); const before = snapshot(root);
    const result = checkWorkspace(root);
    expect(result.repositories.length).toBe(1);
    expect(result.repositories[0]?.state).toBe("available");
    expect(result.repositories[0]?.dirty).toBe(true); // generated Poimen files are uncommitted
    expect(result.warnings.some((warning) => warning.includes("dirty"))).toBe(true);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
  it("treats edits on the task branch during delivery as expected work", async () => {
    const root = await configured();
    git(root, "config", "user.email", "test@example.invalid"); git(root, "config", "user.name", "Test");
    git(root, "commit", "-qm", "base", "--allow-empty"); git(root, "checkout", "-qb", "poimen-task");
    const { manifest, file } = task(root);
    const project: any = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8"));
    manifest.repos = { ...manifest.repos, primary: project.repo.id, supporting: [], affected: [] };
    manifest.source_control = { branch: "poimen-task", repositories: [{ repo_id: project.repo.id, branch: "poimen-task", base_branch: "main", base_revision: "0".repeat(40), outcome: "created" }] };
    manifest.lifecycle.current_phase = "implementation";
    fs.writeFileSync(file, stringifyYaml(manifest));
    const during = checkWorkspace(root, "TASK-1").warnings.join("\n");
    expect(during).toContain("expected during delivery");
    manifest.lifecycle.current_phase = "analysis";
    fs.writeFileSync(file, stringifyYaml(manifest));
    expect(checkWorkspace(root, "TASK-1").warnings.join("\n")).toContain("a human resolution is required");
  });
  it("recognizes the control repository through an alias path", async () => {
    const root = await configured();
    const parent = makeRepo(); dirs.push(parent);
    const alias = path.join(parent, "alias");
    fs.symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir");
    const result = checkWorkspace(alias);
    expect(result.repositories[0]?.state).toBe("available");
  });
  it("reports stale knowledge as a warning without approving or refreshing it", async () => {
    const root = await configured();
    const project: any = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8"));
    approvedKnowledge(root, project);
    const index = path.join(root, ".poimen-project", "knowledge", "index.md");
    fs.writeFileSync(index, fs.readFileSync(index, "utf8").replace("status: approved", "status: stale").replace("trust: approved", "trust: stale"));
    for (const category of ["architecture", "business", "contracts", "data", "testing", "operations"]) {
      const file = path.join(root, ".poimen-project", "knowledge", category, "feature.md");
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("status: approved", "status: stale").replace("trust: approved", "trust: stale"));
    }
    const before = snapshot(root); const result = checkWorkspace(root);
    expect(result.repositories[0]?.knowledge).toBe("stale");
    expect(result.warnings.some((warning) => warning.includes("stale"))).toBe(true);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
  it("reports missing registered repositories and does not require unrelated integrations", async () => {
    const root = await configured("workspace");
    const file = path.join(root, ".poimen-project", "project.yaml"); const project: any = parseYaml(fs.readFileSync(file, "utf8"));
    project.workspace.repos.push({ id: "api", display_name: "API", enabled: true, base_branch: "main", classification: { repo_type: "backend-service", source: "human", status: "confirmed" }, knowledge: { initialization_status: "registered", placement_policy: "target-repo" } });
    fs.writeFileSync(file, stringifyYaml(project));
    const result = checkWorkspace(root);
    expect(result.overall).toBe("BLOCKED");
    expect(result.repositories[0]?.id).toBe("api");
    expect(result.integrations[0]?.state).toBe("not-required");
  });
  it("inspects an available bound source repository alongside the control repo", async () => {
    const root = await configured("workspace"); const source = makeRepo(); dirs.push(source); git(source, "init", "-q");
    const file = path.join(root, ".poimen-project", "project.yaml"); const project: any = parseYaml(fs.readFileSync(file, "utf8"));
    project.workspace.repos.push({ id: "api", display_name: "API", enabled: true, base_branch: "main", classification: { repo_type: "backend-service", source: "human", status: "confirmed" }, knowledge: { initialization_status: "registered", placement_policy: "target-repo" } });
    fs.writeFileSync(file, stringifyYaml(project));
    const localFile = path.join(root, ".poimen-local", "config.yaml"); const local: any = parseYaml(fs.readFileSync(localFile, "utf8"));
    local.repo_connections.api = { path: source }; fs.writeFileSync(localFile, stringifyYaml(local));
    const result = checkWorkspace(root);
    expect(result.repositories.map((repo) => repo.id)).toEqual(["api", "control"]);
    expect(result.repositories.every((repo) => repo.state === "available")).toBe(true);
  });
  it("shows paused auto state, isolated worktree, and required integration failure", async () => {
    const root = await configured(); const { manifest, file } = task(root, "TASK-2", "auto");
    const repoId = String(parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8"))?.repo?.id);
    manifest.repos.primary = repoId;
    manifest.capability_context = { phase: "analysis", agent: "claude-code", frozen_at: "2026-09-20T00:00:00Z", requests: [{ capability: "browser-testing", operations: ["run-test"], reason: "UI task" }], resolution: {}, usage: [] };
    fs.writeFileSync(file, stringifyYaml(manifest));
    const runtimeFile = path.join(root, ".poimen-local", "tasks", "TASK-2", "runtime.yaml");
    fs.writeFileSync(runtimeFile, stringifyYaml({ schema_version: 1, task_id: "TASK-2", worktrees: [{ repo_id: repoId, branch: "main", path: "." }], phase_executions: [], phase_change_reviews: [] }));
    const result = checkWorkspace(root, "TASK-2");
    expect(result.task_state.auto_status).toBe("paused");
    expect(result.repositories[0]?.isolated_worktree).toBe(true);
    expect(result.integrations[0]?.state).toBe("unavailable");
    expect(result.overall).toBe("BLOCKED");
  });
  it("reports an approval-required operation as permission insufficient", async () => {
    const root = await configured(); const { manifest, file } = task(root, "TASK-3");
    const projectFile = path.join(root, ".poimen-project", "project.yaml"); const project: any = parseYaml(fs.readFileSync(projectFile, "utf8"));
    manifest.repos.primary = project.repo.id;
    manifest.capability_context = { phase: "analysis", agent: "claude-code", frozen_at: "2026-09-20T00:00:00Z",
      requests: [{ capability: "browser-testing", operations: ["run-test"], reason: "UI task" }],
      resolution: { "browser-testing": { connection: "browser", provider: "playwright", agent: "claude-code" } }, usage: [] };
    fs.writeFileSync(file, stringifyYaml(manifest));
    project.integrations.connections.browser = { provider: "playwright", display_name: "Browser", enabled: true, activation: "on-demand",
      capabilities: ["browser-testing"], allowed_agents: ["claude-code"], classification_source: "manual", permissions: { "run-test": "approval-required" } };
    fs.writeFileSync(projectFile, stringifyYaml(project));
    const localFile = path.join(root, ".poimen-local", "config.yaml"); const local: any = parseYaml(fs.readFileSync(localFile, "utf8"));
    local.integration_readiness.browser = { agents: { "claude-code": { status: "verified" } } }; fs.writeFileSync(localFile, stringifyYaml(local));
    const result = checkWorkspace(root, "TASK-3");
    expect(result.integrations[0]?.state).toBe("permission-insufficient");
    expect(result.overall).toBe("BLOCKED");
  });
  it("detects conflicting active task state", async () => {
    const root = await configured(); task(root, "TASK-A"); task(root, "TASK-B");
    const result = checkWorkspace(root);
    expect(result.overall).toBe("BLOCKED");
    expect(result.task_state.active.length).toBe(2);
  });
});
