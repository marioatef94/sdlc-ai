import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { runKnowledgeValidateCommand } from "../../src/commands/knowledge-command.js";
import { resolveKnowledgeValidationTarget } from "../../src/knowledge/target-resolver.js";

const roots: string[] = [];
const categories = ["architecture", "business", "contracts", "data", "testing", "operations"];

afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function write(root: string, relative: string, content: string): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function gitInit(root: string): void {
  fs.mkdirSync(root, { recursive: true });
  const result = spawnSync("git", ["init", "--quiet"], { cwd: root, encoding: "utf8", shell: false });
  if (result.status !== 0) throw new Error(result.stderr);
}

function metadata(extra = ""): string {
  return `---\n${extra}status: draft\ntrust: draft\nowner: team\ntopic_triggers: []\npath_triggers: []\nlast_validated: 2026-08-06\nevidence: [source]\n---\n`;
}

function installKnowledge(root: string, relativeRoot: string, repoId: string): string {
  const knowledgeRoot = path.join(root, relativeRoot);
  const coverage = categories.map((category) => `  - category: ${category}\n    status: covered`).join("\n");
  const links = categories.map((category) => `- [${category}](${category}/main.md)`).join("\n");
  write(knowledgeRoot, "index.md", metadata(
    `layout: repo-feature-oriented\nrepo_id: ${repoId}\nscan_mode: full\ncoverage: complete\ncategory_coverage:\n${coverage}\n`,
  ) + `# Knowledge\n${links}\n`);
  write(knowledgeRoot, "system/overview.md", metadata() + "# Overview\n");
  write(knowledgeRoot, "system/architecture.md", metadata() + "# Architecture\n");
  for (const category of categories) {
    write(knowledgeRoot, `${category}/main.md`, metadata(`feature: main-${category}\ncategory: ${category}\n`) + `# ${category}\n`);
  }
  return knowledgeRoot;
}

function manifest(repoId: string, mode: "standalone" | "workspace", workspaceId = "iris", role = "root"): string {
  const workspace = mode === "workspace" ? `\n  workspace: { id: ${workspaceId}, role: ${role} }` : "";
  const tasks = mode === "workspace" && role === "root" ? ".konovo-local/tasks" : ".konovo-project/tasks";
  return `schema_version: 1
engine: { id: poimen, cli_package: poimen-cli-local, cli_version: 0.1.0, framework_version: 0.1.0 }
namespace: { id: konovo, display_name: Konovo, locked: true }
paths: { runtime: .konovo, project: .konovo-project, local: .konovo-local, tasks: ${tasks} }
commands: { skill_prefix: konovo }
identity:
  mode: ${mode}
  repo: { id: ${repoId} }${workspace}
`;
}

function workspaceFixture(options: { binding?: string | null; memberKnowledge?: boolean; spaces?: boolean } = {}) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), options.spaces ? "poimen workspace with spaces " : "poimen-workspace-"));
  roots.push(parent);
  const control = path.join(parent, "Konovo-SDLC");
  const member = path.join(parent, options.spaces ? "survey satisfaction cdk" : "survey-satisfaction-cdk");
  gitInit(control);
  gitInit(member);
  write(control, ".konovo/manifest.yaml", manifest("konovo-sdlc", "workspace"));
  write(control, ".konovo-project/project.yaml", `mode: workspace
repo: { id: konovo-sdlc }
workspace:
  id: iris
  role: root
  repos:
    - id: survey-satisfaction-cdk
      enabled: true
      knowledge: { initialization_status: knowledge-drafted, placement_policy: target-repo }
`);
  const binding = options.binding === undefined ? member : options.binding;
  write(control, ".konovo-local/config.yaml", `repo_connections:${binding === null ? " {}" : `\n  survey-satisfaction-cdk: { path: ${JSON.stringify(binding)} }`}\n`);
  const controlKnowledge = installKnowledge(control, ".konovo-project/knowledge", "konovo-sdlc");
  const memberKnowledge = options.memberKnowledge === false ? path.join(member, "knowledge") : installKnowledge(member, "knowledge", "survey-satisfaction-cdk");
  return { parent, control, member, controlKnowledge, memberKnowledge };
}

function standaloneFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-standalone-"));
  roots.push(root);
  gitInit(root);
  write(root, ".konovo/manifest.yaml", manifest("standalone-api", "standalone"));
  fs.mkdirSync(path.join(root, ".konovo-project"), { recursive: true });
  installKnowledge(root, ".konovo-project/knowledge", "standalone-api");
  return root;
}

function execute(root: string, repositoryId?: string, approvalReady = false) {
  const output: string[] = [];
  const exitCode = runKnowledgeValidateCommand(root, { repositoryId, approvalReady, json: true }, { out: (line) => output.push(line) });
  return { exitCode, result: JSON.parse(output.join("\n")) };
}

describe("knowledge validation target resolution", () => {
  it("preserves standalone and control current-repository behavior without a selector", () => {
    const standalone = standaloneFixture();
    expect(resolveKnowledgeValidationTarget(standalone)).toMatchObject({
      targetRepositoryId: "standalone-api",
      selectedByRepositoryId: false,
    });
    expect(execute(standalone).result).toMatchObject({ status: "valid", target_repository_id: "standalone-api", validation_ran: true });

    const fixture = workspaceFixture();
    const current = execute(fixture.control);
    expect(current.exitCode).toBe(0);
    expect(current.result).toMatchObject({ status: "valid", target_repository_id: "konovo-sdlc" });
    expect(current.result.target_knowledge_root).toContain("Konovo-SDLC/.konovo-project/knowledge");
  });

  it("resolves a member and the control repository by stable registered ID", () => {
    const fixture = workspaceFixture();
    const member = resolveKnowledgeValidationTarget(fixture.control, "survey-satisfaction-cdk");
    expect(member.targetRepositoryPath).toBe(fs.realpathSync.native(fixture.member));
    expect(member.targetKnowledgeRoot).toBe(path.join(fs.realpathSync.native(fixture.member), "knowledge"));
    expect(fs.existsSync(path.join(fixture.member, ".konovo-project"))).toBe(false);

    const control = resolveKnowledgeValidationTarget(fixture.control, "konovo-sdlc");
    expect(control.targetRepositoryPath).toBe(fs.realpathSync.native(fixture.control));
    expect(control.targetKnowledgeRoot).toBe(path.join(fs.realpathSync.native(fixture.control), ".konovo-project", "knowledge"));
  });

  it("supports normalized bindings and repository paths containing spaces", () => {
    const fixture = workspaceFixture({ spaces: true });
    const relative = path.relative(fixture.control, fixture.member).replaceAll("\\", "/");
    write(fixture.control, ".konovo-local/config.yaml", `repo_connections:\n  survey-satisfaction-cdk: { path: ${JSON.stringify(relative)} }\n`);
    const resolved = resolveKnowledgeValidationTarget(fixture.control, "survey-satisfaction-cdk");
    expect(resolved.targetRepositoryPath).toBe(fs.realpathSync.native(fixture.member));
    expect(execute(fixture.control, "survey-satisfaction-cdk").result.target_repository_path).not.toContain("\\");
  });

  it("returns structured failures and never substitutes the control repository", () => {
    const unknown = workspaceFixture();
    const unknownResult = execute(unknown.control, "unknown-repo");
    expect(unknownResult).toMatchObject({
      exitCode: 1,
      result: { status: "invalid", target_repository_id: "unknown-repo", validation_ran: false },
    });

    const unbound = workspaceFixture({ binding: null });
    const unboundResult = execute(unbound.control, "survey-satisfaction-cdk").result;
    expect(unboundResult.errors.join(" ")).toMatch(/no machine-local repository binding/i);

    const missingPath = workspaceFixture({ binding: path.join(os.tmpdir(), "poimen-missing-binding") });
    const missingPathResult = execute(missingPath.control, "survey-satisfaction-cdk").result;
    expect(missingPathResult.errors.join(" ")).toMatch(/binding does not exist/i);

    const missingKnowledge = workspaceFixture({ memberKnowledge: false });
    const missingKnowledgeResult = execute(missingKnowledge.control, "survey-satisfaction-cdk").result;
    expect(missingKnowledgeResult.errors.join(" ")).toMatch(/knowledge root does not exist/i);

    for (const result of [unknownResult.result, unboundResult, missingPathResult, missingKnowledgeResult]) {
      expect(result.status).toBe("invalid");
      expect(result.validation_ran).toBe(false);
      expect(result.target_repository_path).toBeNull();
    }
  });

  it("fails workspace identity conflicts before target validation", () => {
    const fixture = workspaceFixture();
    const project = path.join(fixture.control, ".konovo-project", "project.yaml");
    fs.writeFileSync(project, fs.readFileSync(project, "utf8").replace("id: iris", "id: another-workspace"));
    const result = execute(fixture.control, "survey-satisfaction-cdk");
    expect(result.exitCode).toBe(1);
    expect(result.result).toMatchObject({ status: "invalid", validation_ran: false });
    expect(result.result.errors.join(" ")).toMatch(/disagree|identity/i);
  });

  it("gives actionable guidance from an unconfigured member without duplicating project configuration", () => {
    const fixture = workspaceFixture();
    const current = execute(fixture.member);
    expect(current.exitCode).toBe(1);
    expect(current.result.validation_ran).toBe(false);
    expect(current.result.errors.join(" ")).toMatch(/run from the control repository.*--repository-id/i);
    expect(current.result.errors.join(" ")).toMatch(/do not create duplicate member configuration/i);
  });

  it("runs the real CLI against a sibling member and reports member validation failures", () => {
    const fixture = workspaceFixture();
    const cli = path.join(process.cwd(), "dist", "cli.js");
    const valid = spawnSync(process.execPath, [cli, "knowledge", "validate", "--repository-id", "survey-satisfaction-cdk", "--json"], {
      cwd: fixture.control, encoding: "utf8", shell: false,
    });
    expect(valid.status).toBe(0);
    expect(valid.stderr).toBe("");
    expect(JSON.parse(valid.stdout)).toMatchObject({
      workspace_id: "iris",
      control_repository_id: "konovo-sdlc",
      target_repository_id: "survey-satisfaction-cdk",
      status: "valid",
      validation_ran: true,
    });
    expect(JSON.parse(valid.stdout).target_knowledge_root).toContain("survey-satisfaction-cdk/knowledge");
    expect(JSON.parse(valid.stdout).target_knowledge_root).not.toContain("Konovo-SDLC/.konovo-project/knowledge");

    fs.rmSync(path.join(fixture.memberKnowledge, "contracts", "main.md"));
    const invalid = spawnSync(process.execPath, [cli, "knowledge", "validate", "--repository-id", "survey-satisfaction-cdk", "--json"], {
      cwd: fixture.control, encoding: "utf8", shell: false,
    });
    expect(invalid.status).toBe(1);
    const result = JSON.parse(invalid.stdout);
    expect(result).toMatchObject({ status: "invalid", target_repository_id: "survey-satisfaction-cdk", validation_ran: true });
    expect(result.errors.join(" ")).toMatch(/contracts\/main\.md/);
  });
});
