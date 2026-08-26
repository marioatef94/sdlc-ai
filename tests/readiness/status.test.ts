import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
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

function writeKnowledge(root: string, repoId: string, status: "draft" | "approved", coverage = "business-only"): void {
  const base = path.join(root, ".poimen-project", "knowledge");
  const categories = coverage === "complete" ? ["architecture", "business", "contracts", "data", "testing", "operations"] : ["business"];
  const categoryCoverage = coverage === "complete" ? `\ncategory_coverage:\n${categories.map((category) => `  - category: ${category}\n    status: covered`).join("\n")}` : "";
  const links = categories.map((category) => `- [${category}](${category}/feature.md)`).join("\n");
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, "index.md"), `---\nlayout: repo-feature-oriented\nrepo_id: ${repoId}\nscan_mode: ${coverage === "complete" ? "full" : "business"}\ncoverage: ${coverage}\nstatus: ${status}\ntrust: ${status}${categoryCoverage}\n---\n# Knowledge\n${links}\n`);
  for (const category of categories) {
    fs.mkdirSync(path.join(base, category), { recursive: true });
    fs.writeFileSync(path.join(base, category, "feature.md"), `---\nfeature: feature\ncategory: ${category}\nstatus: ${status}\ntrust: ${status}\nowner: test\ntopic_triggers: [feature]\npath_triggers: [src/**]\nlast_validated: null\nevidence: [README.md]\n---\n# Feature\nEvidence-backed content.\n`);
  }
}

describe("poimen status readiness", () => {
  it("is read-only and orients an unconfigured repository", () => {
    const root = makeRepo(); dirs.push(root); const before = snapshot(root);
    const text = output(root);
    expect(text).toContain("poimen setup");
    expect(text).toContain("Read-only");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("shows fresh standalone setup with optional models/integrations and one-of-many Init choices", async () => {
    const root = await configured("standalone", ["claude-code", "codex"]); const before = snapshot(root); const text = output(root);
    expect(text).toContain("Optional — not configured. Coding agents may use native model selection.");
    expect(text).toContain("Optional — none selected");
    expect(text).toContain("/poimen-init --here --scan full");
    expect(text).toContain("$poimen-init --here --scan full");
    expect(text).toContain("Run one Init command, not all of them.");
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
    expect(text).toContain("repo --id web-app --scan full");
    expect(text).not.toContain("repo --id <repo-id>");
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

  it("shows active manual and paused Auto tasks from persisted manifests", async () => {
    const root = await configured(); const taskRoot = path.join(root, ".poimen-local", "tasks"); fs.mkdirSync(path.join(taskRoot, "TASK-1"), { recursive: true });
    fs.writeFileSync(path.join(taskRoot, "TASK-1", "manifest.yaml"), `task:\n  id: TASK-1\nlifecycle:\n  current_phase: analysis\n  execution_mode: manual\n  auto_run:\n    status: not-requested\n`);
    let text = output(root);
    expect(text).toContain("TASK-1"); expect(text).toContain("Phase: Analysis"); expect(text).toContain("poimen-analysis");
    fs.writeFileSync(path.join(taskRoot, "TASK-1", "manifest.yaml"), `task:\n  id: TASK-1\nlifecycle:\n  current_phase: clarification\n  execution_mode: auto\n  auto_run:\n    status: paused\n    pause_reason: Blocking clarification\n`);
    text = output(root);
    expect(text).toContain("Blocking clarification"); expect(text).toContain("poimen-clarify --resume");
  });

  it("focused interactive model set records attested and pending evidence honestly", async () => {
    const root = await configured();
    const prompts = (verified: boolean): ModelMappingPrompts => ({
      agent: async () => "claude-code", capability: async () => "deep-reasoning", model: async () => verified ? "model-attested" : "model-pending", verified: async () => verified, addAnother: async () => false,
    });
    expect(await runFocusedModelManagement(root, { dryRun: false, yes: true }, availableDeps().deps, undefined, prompts(true))).toBe(0);
    let local: any = parseYaml(fs.readFileSync(path.join(root, ".poimen-local", "config.yaml"), "utf8"));
    expect(local.agents["claude-code"].model_mapping_verification["deep-reasoning"].status).toBe("passed");
    expect(await runFocusedModelManagement(root, { dryRun: false, yes: true }, availableDeps().deps, undefined, prompts(false))).toBe(0);
    local = parseYaml(fs.readFileSync(path.join(root, ".poimen-local", "config.yaml"), "utf8"));
    expect(local.agents["claude-code"].model_mapping_verification["deep-reasoning"].status).toBe("pending");
  });
});
