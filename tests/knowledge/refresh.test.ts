import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { runKnowledgeRefreshCommand } from "../../src/commands/knowledge-refresh-command.js";
import { runKnowledgeStatusCommand } from "../../src/commands/knowledge-status-command.js";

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

function metadata(status: "draft" | "approved", extra = ""): string {
  const trust = status === "approved" ? "approved" : "draft";
  return `---\n${extra}status: ${status}\ntrust: ${trust}\nowner: team\ntopic_triggers: []\npath_triggers: []\nlast_validated: 2026-08-06\nevidence: [source]\n---\n`;
}

function installKnowledge(root: string, relativeRoot: string, repoId: string, featureStatus: "draft" | "approved" = "draft"): void {
  const knowledgeRoot = path.join(root, relativeRoot);
  const coverage = categories.map((category) => `  - category: ${category}\n    status: covered`).join("\n");
  const links = categories.map((category) => `- [${category}](${category}/main.md)`).join("\n");
  write(knowledgeRoot, "index.md", metadata(featureStatus,
    `layout: repo-feature-oriented\nrepo_id: ${repoId}\nscan_mode: full\ncoverage: complete\ncategory_coverage:\n${coverage}\n`,
  ) + `# Knowledge\n${links}\n`);
  write(knowledgeRoot, "system/overview.md", metadata(featureStatus) + "# Overview\n");
  write(knowledgeRoot, "system/architecture.md", metadata(featureStatus) + "# Architecture\n");
  for (const category of categories) {
    write(knowledgeRoot, `${category}/main.md`, metadata(featureStatus, `feature: main-${category}\ncategory: ${category}\n`) + `# ${category}\n`);
  }
}

function manifest(repoId: string, mode: "standalone" | "workspace", workspaceId = "iris", role = "root"): string {
  const workspace = mode === "workspace" ? `\n  workspace: { id: ${workspaceId}, role: ${role} }` : "";
  const tasks = mode === "workspace" && role === "root" ? ".acme-local/tasks" : ".acme-project/tasks";
  return `schema_version: 1
engine: { id: poimen, cli_package: poimen-cli-local, cli_version: 0.1.0, framework_version: 0.1.0 }
namespace: { id: acme, display_name: Acme, locked: true }
paths: { runtime: .acme, project: .acme-project, local: .acme-local, tasks: ${tasks} }
commands: { skill_prefix: acme }
identity:
  mode: ${mode}
  repo: { id: ${repoId} }${workspace}
`;
}

function standaloneFixture(namespace: "acme" | "poimen" = "acme") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-refresh-standalone-"));
  roots.push(root);
  gitInit(root);
  write(root, `.${namespace}/manifest.yaml`, manifest("standalone-api", "standalone").replaceAll("acme", namespace));
  installKnowledge(root, `.${namespace}-project/knowledge`, "standalone-api");
  return root;
}

function workspaceFixture(options: { extraRepos?: Array<{ id: string; enabled: boolean; hasMember: boolean; binding?: string | null }> } = {}) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-refresh-workspace-"));
  roots.push(parent);
  const control = path.join(parent, "control");
  gitInit(control);
  write(control, ".acme/manifest.yaml", manifest("acme-sdlc", "workspace"));
  installKnowledge(control, ".acme-project/knowledge", "acme-sdlc");

  const repos = options.extraRepos ?? [{ id: "member-a", enabled: true, hasMember: true }];
  const repoYaml = repos.map((repo) =>
    `    - id: ${repo.id}\n      enabled: ${repo.enabled}\n      knowledge: { initialization_status: knowledge-drafted, placement_policy: target-repo }`,
  ).join("\n");
  write(control, ".acme-project/project.yaml", `mode: workspace
repo: { id: acme-sdlc }
workspace:
  id: iris
  role: root
  repos:
${repoYaml}
`);

  const bindings: string[] = [];
  for (const repo of repos) {
    if (!repo.hasMember) continue;
    const memberPath = path.join(parent, repo.id);
    gitInit(memberPath);
    installKnowledge(memberPath, "knowledge", repo.id);
    const binding = repo.binding === undefined ? memberPath : repo.binding;
    if (binding !== null) bindings.push(`  ${repo.id}: { path: ${JSON.stringify(binding)} }`);
  }
  write(control, ".acme-local/config.yaml", `repo_connections:\n${bindings.join("\n")}\n`);
  return { parent, control };
}

function run(root: string, opts: { repositoryId?: string; all?: boolean }) {
  const output: string[] = [];
  const exitCode = runKnowledgeRefreshCommand(root, { repositoryId: opts.repositoryId, all: !!opts.all, json: true }, { out: (line) => output.push(line) });
  return { exitCode, result: JSON.parse(output.join("\n")) };
}

function status(root: string, opts: { repositoryId?: string; all?: boolean }) {
  const output: string[] = [];
  const exitCode = runKnowledgeStatusCommand(root, { repositoryId: opts.repositoryId, all: !!opts.all, json: true }, { out: (line) => output.push(line) });
  return { exitCode, result: JSON.parse(output.join("\n")) };
}

describe("knowledge refresh — standalone", () => {
  it("refreshes the implicit current repository and captures a baseline on first run", () => {
    const root = standaloneFixture();
    const first = run(root, {});
    expect(first.exitCode).toBe(0);
    expect(first.result.overall_status).toBe("OK");
    expect(first.result.repositories[0]).toMatchObject({ repository_id: "standalone-api", status: "refreshed" });
  });

  it("--all in standalone mode refreshes the single configured repository", () => {
    const root = standaloneFixture();
    const result = run(root, { all: true }).result;
    expect(result.overall_status).toBe("OK");
    expect(result.repositories).toHaveLength(1);
    expect(result.repositories[0].repository_id).toBe("standalone-api");
  });

  it("is idempotent: unchanged knowledge causes zero writes on the second run", () => {
    const root = standaloneFixture();
    run(root, {});
    const baselineFile = path.join(root, ".acme-local", "knowledge-refresh", "standalone-api.json");
    const mtimeAfterFirst = fs.statSync(baselineFile).mtimeMs;
    const second = run(root, {}).result;
    expect(second.repositories[0].status).toBe("already-current");
    expect(second.repositories[0].wrote_files).toEqual([]);
    expect(fs.statSync(baselineFile).mtimeMs).toBe(mtimeAfterFirst);
  });

  it("demotes a changed approved item to draft, preserving unrelated files, and never re-approves", () => {
    const root = standaloneFixture();
    // First install approved content and capture a baseline.
    installKnowledge(root, ".acme-project/knowledge", "standalone-api", "approved");
    run(root, {});

    // Now change one approved feature document's substantive content.
    const changed = path.join(root, ".acme-project", "knowledge", "business", "main.md");
    const original = fs.readFileSync(changed, "utf8");
    fs.writeFileSync(changed, original.replace("# business", "# business (updated)"));

    const refreshed = run(root, {}).result;
    expect(refreshed.repositories[0].status).toBe("refreshed");
    const demotion = refreshed.repositories[0].demoted.find((d: any) => d.relative_path === "business/main.md");
    expect(demotion).toMatchObject({ from_status: "approved", to_status: "draft" });

    const updatedText = fs.readFileSync(changed, "utf8");
    expect(updatedText).toContain("status: draft");
    expect(updatedText).toContain("# business (updated)"); // content preserved, not overwritten

    // Unrelated approved files were not touched.
    const architectureText = fs.readFileSync(path.join(root, ".acme-project", "knowledge", "system", "architecture.md"), "utf8");
    expect(architectureText).toContain("status: approved");
  });

  it("--dry-run reports what would be demoted and writes nothing (F-16)", () => {
    const root = standaloneFixture();
    installKnowledge(root, ".acme-project/knowledge", "standalone-api", "approved");
    run(root, {});
    const changed = path.join(root, ".acme-project", "knowledge", "business", "main.md");
    fs.writeFileSync(changed, fs.readFileSync(changed, "utf8").replace("# business", "# business (updated)"));
    const baseline = path.join(root, ".acme-local", "knowledge-refresh", "standalone-api.json");
    const beforeBaseline = fs.readFileSync(baseline, "utf8"); const beforeDoc = fs.readFileSync(changed, "utf8");
    const output: string[] = [];
    const exitCode = runKnowledgeRefreshCommand(root, { all: false, json: true, dryRun: true }, { out: (line) => output.push(line) });
    const report = JSON.parse(output.join("\n")).repositories[0];
    expect(exitCode).toBe(0);
    expect(report.demoted.map((d: any) => d.relative_path)).toContain("business/main.md");
    expect(report.wrote_files).toEqual([]);
    expect(fs.readFileSync(changed, "utf8")).toBe(beforeDoc);
    expect(fs.readFileSync(baseline, "utf8")).toBe(beforeBaseline);
  });

  it("works under a non-'poimen' namespace ('acme')", () => {
    const root = standaloneFixture("acme");
    const result = run(root, {}).result;
    expect(result.overall_status).toBe("OK");
  });

  it("never creates a lifecycle task or touches task-manifest/runtime files", () => {
    const root = standaloneFixture();
    run(root, {});
    const localDir = path.join(root, ".acme-local");
    const before = fs.existsSync(localDir) ? walk(localDir) : [];
    run(root, {});
    const after = walk(localDir);
    const nonBaselineChanged = after.filter((f) => !f.includes("knowledge-refresh"));
    expect(nonBaselineChanged.filter((f) => !before.includes(f))).toEqual([]);
    expect(fs.existsSync(path.join(root, ".acme-project", "tasks"))).toBe(false);
  });
});

describe("knowledge refresh — workspace", () => {
  it("refreshes a single repo via --repo <id>", () => {
    const fixture = workspaceFixture();
    const result = run(fixture.control, { repositoryId: "member-a" }).result;
    expect(result.overall_status).toBe("OK");
    expect(result.repositories).toEqual([expect.objectContaining({ repository_id: "member-a", status: "refreshed" })]);
  });

  it("rejects --repo and --all together as a usage error", () => {
    const fixture = workspaceFixture();
    const result = run(fixture.control, { repositoryId: "member-a", all: true }).result;
    expect(result.overall_status).toBe("FAILED");
    expect(result.repositories[0].reason).toMatch(/either --repo|not both/i);
  });

  it("reports an unknown repo ID clearly, without crashing", () => {
    const fixture = workspaceFixture();
    const { exitCode, result } = run(fixture.control, { repositoryId: "does-not-exist" });
    expect(exitCode).toBe(1);
    expect(result.overall_status).toBe("FAILED");
    expect(result.repositories[0].status).toBe("unavailable");
  });

  it("--all refreshes every enabled registered repo (members only) and excludes a disabled repo entirely", () => {
    const fixture = workspaceFixture({
      extraRepos: [
        { id: "member-a", enabled: true, hasMember: true },
        { id: "member-b", enabled: true, hasMember: true },
        { id: "member-disabled", enabled: false, hasMember: true },
      ],
    });
    const result = run(fixture.control, { all: true }).result;
    expect(result.overall_status).toBe("OK");
    const ids = result.repositories.map((r: any) => r.repository_id).sort();
    expect(ids).toEqual(["member-a", "member-b"]);
    expect(ids).not.toContain("member-disabled");
  });

  it("reports a missing/unbound member binding as unavailable without dropping it, and does not mark the run fully refreshed", () => {
    const fixture = workspaceFixture({
      extraRepos: [
        { id: "member-a", enabled: true, hasMember: true },
        { id: "member-unbound", enabled: true, hasMember: true, binding: null },
      ],
    });
    const result = run(fixture.control, { all: true }).result;
    expect(result.overall_status).toBe("PARTIAL");
    const unbound = result.repositories.find((r: any) => r.repository_id === "member-unbound");
    expect(unbound.status).toBe("unavailable");
    expect(unbound.reason).toBeTruthy();
    const ok = result.repositories.find((r: any) => r.repository_id === "member-a");
    expect(ok.status).toBe("refreshed");
  });

  it("partial workspace refresh: 2 available + 1 unavailable -> PARTIAL, unavailable named with reason", () => {
    const fixture = workspaceFixture({
      extraRepos: [
        { id: "member-a", enabled: true, hasMember: true },
        { id: "member-b", enabled: true, hasMember: true },
        { id: "member-missing", enabled: true, hasMember: false },
      ],
    });
    const result = run(fixture.control, { all: true }).result;
    expect(result.overall_status).toBe("PARTIAL");
    const missing = result.repositories.find((r: any) => r.repository_id === "member-missing");
    expect(missing.status).toBe("unavailable");
    expect(missing.reason).toBeTruthy();
    expect(result.repositories.filter((r: any) => r.status === "refreshed" || r.status === "already-current")).toHaveLength(2);
  });

  it("produces JSON with no backslashes leaking from Windows-native paths", () => {
    const fixture = workspaceFixture();
    const result = run(fixture.control, { repositoryId: "member-a" }).result;
    expect(JSON.stringify(result)).not.toContain("\\\\");
  });
});

describe("knowledge status", () => {
  it("recommends a refresh before any baseline exists, then not-recommended once current", () => {
    const root = standaloneFixture();
    const before = status(root, {}).result.repositories[0];
    expect(before.recommendation).toBe("recommended");
    run(root, {});
    const after = status(root, {}).result.repositories[0];
    expect(after.recommendation).toBe("not-recommended");
  });

  it("never writes any files", () => {
    const root = standaloneFixture();
    const localDir = path.join(root, ".acme-local");
    status(root, {});
    expect(fs.existsSync(localDir)).toBe(false);
  });
});

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full.replaceAll("\\", "/"));
  }
  return out;
}

// Approved knowledge edited after approval (e.g. Implementation reconciliation) must be
// visible as needing re-review instead of silently still reading as approved.
describe("knowledge status — approval drift", () => {
  it("reports changed-since-approval only when content differs from the approved revision", () => {
    const root = standaloneFixture();
    const before = status(root, {}).result.repositories[0];
    expect(before.approval.state).toBe("not-approved");
    const revision = before.content_revision as string;
    write(root, ".acme-project/project.yaml", `mode: standalone\nrepo: { id: standalone-api }\nonboarding:\n  knowledge_approval:\n    repo_id: standalone-api\n    actor_type: human\n    content_revision: "${revision}"\n`);
    expect(status(root, {}).result.repositories[0].approval.state).toBe("matches-approved");
    fs.appendFileSync(path.join(root, ".acme-project/knowledge/data/main.md"), "\nA new stable fact.\n");
    expect(status(root, {}).result.repositories[0].approval.state).toBe("changed-since-approval");
  });
});

// R05 regression: refresh anchors the knowledge root and every file it rewrites to the
// owning repository; a redirected knowledge tree is refused and never demoted/rewritten.
describe("knowledge refresh containment (R05)", () => {
  function link(target: string, at: string): boolean {
    try {
      fs.symlinkSync(target, at, process.platform === "win32" ? "junction" : "dir");
      return true;
    } catch {
      return false;
    }
  }

  it("refuses a standalone knowledge root linked outside the repository", () => {
    if (process.platform === "win32") return;
    const root = standaloneFixture();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-refresh-outside-"));
    roots.push(outside);
    installKnowledge(outside, "knowledge", "standalone-api", "approved");
    fs.rmSync(path.join(root, ".acme-project", "knowledge"), { recursive: true });
    if (!link(path.join(outside, "knowledge"), path.join(root, ".acme-project", "knowledge"))) return;
    const first = run(root, {});
    const victim = path.join(outside, "knowledge", "business", "main.md");
    fs.writeFileSync(victim, fs.readFileSync(victim, "utf8").replace("# business", "# business (changed)"));
    const second = run(root, {});
    expect(first.result.overall_status).toBe("FAILED");
    expect(second.result.overall_status).toBe("FAILED");
    expect(second.result.repositories[0].reason).toMatch(/symlink outside the repo/);
    expect(fs.readFileSync(victim, "utf8")).toContain("status: approved");
    expect(fs.readFileSync(path.join(outside, "knowledge", "index.md"), "utf8")).toContain("status: approved");
  });

  it("refuses a workspace member knowledge root linked outside the member repository", () => {
    if (process.platform === "win32") return;
    const fixture = workspaceFixture();
    const member = path.join(fixture.parent, "member-a");
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-refresh-outside-"));
    roots.push(outside);
    installKnowledge(outside, "knowledge", "member-a", "approved");
    // Without an index file the resolver used to check only that the (linked) directory exists.
    fs.rmSync(path.join(outside, "knowledge", "index.md"));
    fs.rmSync(path.join(member, "knowledge"), { recursive: true });
    if (!link(path.join(outside, "knowledge"), path.join(member, "knowledge"))) return;
    const first = run(fixture.control, { repositoryId: "member-a" }).result;
    const victim = path.join(outside, "knowledge", "business", "main.md");
    fs.writeFileSync(victim, fs.readFileSync(victim, "utf8").replace("# business", "# business (changed)"));
    const second = run(fixture.control, { repositoryId: "member-a" }).result;
    expect(first.overall_status).toBe("FAILED");
    expect(second.overall_status).toBe("FAILED");
    expect(second.repositories[0].reason).toMatch(/symlink outside the repo/);
    expect(fs.readFileSync(victim, "utf8")).toContain("status: approved");
  });
});

// Final review M5: a workspace member's approval is recorded in the control repo registry.
describe("knowledge status — workspace member approval drift", () => {
  it("uses the control repo approval record and flags an edited member", () => {
    const { control, parent } = workspaceFixture();
    const before = status(control, { repositoryId: "member-a" }).result.repositories[0];
    expect(before.approval.state).toBe("not-approved");
    const projectFile = path.join(control, ".acme-project/project.yaml");
    const project = fs.readFileSync(projectFile, "utf8").replace(
      "knowledge: { initialization_status: knowledge-drafted, placement_policy: target-repo }",
      `knowledge: { initialization_status: initialized, placement_policy: target-repo, approval: { repo_id: member-a, approved_at: "2026-11-29T00:00:00Z", actor_type: human, content_revision: "${before.content_revision}", artifact_hashes: {}, approved_coverage: fixture } }`,
    );
    fs.writeFileSync(projectFile, project);
    expect(status(control, { repositoryId: "member-a" }).result.repositories[0].approval.state).toBe("matches-approved");
    fs.appendFileSync(path.join(parent, "member-a", "knowledge", "data", "main.md"), "\nEdited after approval.\n");
    expect(status(control, { repositoryId: "member-a" }).result.repositories[0].approval.state).toBe("changed-since-approval");
  });
});

describe("knowledge trust and freshness regressions", () => {
  it("keeps a changed index draft when all children remain approved and refuses invalid baselines", () => {
    const root = standaloneFixture();
    installKnowledge(root, ".acme-project/knowledge", "standalone-api", "approved");
    run(root, {});
    const index = path.join(root, ".acme-project/knowledge/index.md");
    fs.appendFileSync(index, "\nChanged index\n");
    expect(run(root, {}).exitCode).toBe(0);
    expect(fs.readFileSync(index, "utf8")).toContain("status: draft\ntrust: draft");
    const file = path.join(root, ".acme-local/knowledge-refresh/standalone-api.json");
    const baseline = fs.readFileSync(file, "utf8");
    fs.writeFileSync(index, fs.readFileSync(index, "utf8").replace("trust: draft", "trust: approved"));
    for (let i = 0; i < 2; i++) {
      expect(run(root, {}).result.overall_status).toBe("FAILED");
      expect(fs.readFileSync(file, "utf8")).toBe(baseline);
    }
  });

  it("ignores approval-only edits and demotes only the changed CRLF feature plus its ancestor", () => {
    const root = standaloneFixture();
    run(root, {});
    installKnowledge(root, ".acme-project/knowledge", "standalone-api", "approved");
    const file = path.join(root, ".acme-project/knowledge/business/main.md");
    fs.writeFileSync(file, (fs.readFileSync(file, "utf8").replaceAll(": approved", ': "approved" # comment') + "New fact\n").replaceAll("\n", "\r\n"));
    const result = run(root, {});
    expect(result.exitCode).toBe(0);
    expect(result.result.repositories[0].demoted.map((item: any) => item.relative_path)).toEqual(["business/main.md"]);
    expect(fs.readFileSync(file, "utf8")).toContain("status: draft # comment\r\ntrust: draft # comment\r\n");
  });

  it("counts untracked source, excludes custom namespace state and preserves source advice on refresh", () => {
    const root = standaloneFixture();
    const commit = spawnSync("git", ["-c", "user.name=Tester", "-c", "user.email=test@example.org", "commit", "--allow-empty", "-m", "baseline"], { cwd: root });
    expect(commit.status).toBe(0);
    run(root, {});
    write(root, ".acme-project/guardrails.md", "rules");
    expect(status(root, {}).result.repositories[0].recommendation).toBe("not-recommended");
    write(root, "src/payment.ts", "change");
    expect(status(root, {}).result.repositories[0].reason).toContain("src/payment.ts");
    expect(run(root, {}).result.repositories[0].reason).toContain("Reconcile");
  });
});
