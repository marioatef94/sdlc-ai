import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml, stringify as yaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { addWorkspaceRepository, bindWorkspaceRepository, configureWorkspaceRepository, connectRepository, initWorkspaceRepository, inspectRepository, listWorkspaceRepositories, removeWorkspaceRepository, showWorkspaceRepository, validateWorkspace } from "../../src/commands/workspace-command.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });
const repo = () => { const value = makeRepo(); dirs.push(value); return value; };
function gitRepo(name = "source repo"): string { const root = path.join(repo(), name); fs.mkdirSync(root); expect(spawnSync("git", ["init", "--quiet", root]).status).toBe(0); fs.writeFileSync(path.join(root, "README.md"), `# ${name}\n`); fs.mkdirSync(path.join(root, "src")); fs.writeFileSync(path.join(root, "src", "index.ts"), "export {};\n"); return root; }
async function control(agent = "claude-code"): Promise<string> { const root = repo(); expect(await runConfigCommand(root, { agent, namespace: "konovo", mode: "workspace", workspaceRole: "root", repositoryId: "control-repo", workspaceId: "konovo", dryRun: false, yes: true }, makeDeps().deps)).toBe(0); return root; }

describe("workspace control repository", () => {
  it("add without path creates only portable registration metadata", async () => {
    const root = await control(); expect(await addWorkspaceRepository(root, "service-a", { displayName: "Service A", classification: "api" }, false, true, makeDeps().deps)).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".konovo-project/project.yaml"), "utf8")); const local = parseYaml(fs.readFileSync(path.join(root, ".konovo-local/config.yaml"), "utf8"));
    expect(project.workspace.repositories).toContainEqual({ id: "service-a", display_name: "Service A", classification: "api", enabled: true }); expect(local.repository_connections).toEqual({}); expect(JSON.stringify(project)).not.toMatch(/[A-Z]:\\|\/tmp\//);
  });

  it("add with path atomically previews shared and local changes and writes nothing on dry-run", async () => {
    const root = await control(); const source = gitRepo("Service With Spaces"); const beforeRoot = snapshot(root); const beforeSource = snapshot(source); const t = makeDeps();
    expect(await addWorkspaceRepository(root, "service-a", { displayName: "Service A", path: source }, true, false, t.deps)).toBe(0);
    expect(t.output.join("\n")).toContain(".konovo-project/project.yaml"); expect(t.output.join("\n")).toContain(".konovo-local/config.yaml"); expect(t.output.join("\n")).toContain("Dry run: no files were changed."); expect(snapshotsEqual(beforeRoot, snapshot(root))).toBe(true); expect(snapshotsEqual(beforeSource, snapshot(source))).toBe(true);
  });

  it("add with path applies one shared/local plan and never writes to the source", async () => {
    const root = await control(); const source = gitRepo(); const beforeSource = snapshot(source); expect(await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps)).toBe(0);
    const local = parseYaml(fs.readFileSync(path.join(root, ".konovo-local/config.yaml"), "utf8")); expect(local.repository_connections["service-a"].path).toBe(fs.realpathSync.native(source)); expect(snapshotsEqual(beforeSource, snapshot(source))).toBe(true);
  });

  it("bind and its connect-repository alias update only an existing local binding", async () => {
    const root = await control(); const first = gitRepo("first"); const second = gitRepo("second"); await addWorkspaceRepository(root, "service-a", {}, false, true, makeDeps().deps);
    expect(await bindWorkspaceRepository(root, "service-a", first, false, true, makeDeps().deps)).toBe(0); expect(await connectRepository(root, "service-a", second, false, true, makeDeps().deps)).toBe(0);
    const local = parseYaml(fs.readFileSync(path.join(root, ".konovo-local/config.yaml"), "utf8")); expect(local.repository_connections["service-a"].path).toBe(fs.realpathSync.native(second));
  });

  it("rejects missing, non-directory, non-Git, duplicate canonical, self, and duplicate IDs", async () => {
    const root = await control(); const source = gitRepo(); const plain = repo(); const file = path.join(repo(), "file.txt"); fs.writeFileSync(file, "x");
    await expect(addWorkspaceRepository(root, "missing", { path: path.join(root, "missing") }, false, true, makeDeps().deps)).rejects.toThrow("missing");
    await expect(addWorkspaceRepository(root, "file", { path: file }, false, true, makeDeps().deps)).rejects.toThrow("not a directory");
    await expect(addWorkspaceRepository(root, "plain", { path: plain }, false, true, makeDeps().deps)).rejects.toThrow("not-git");
    await expect(addWorkspaceRepository(root, "self", { path: root }, false, true, makeDeps().deps)).rejects.toThrow("control repository");
    await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps);
    await expect(addWorkspaceRepository(root, "service-b", { path: source }, false, true, makeDeps().deps)).rejects.toThrow("canonical Git repository");
    await expect(addWorkspaceRepository(root, "service-a", {}, false, true, makeDeps().deps)).rejects.toThrow("already registered");
  });

  it("lists and shows unbound, available, and missing states without blocking other entries", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); await addWorkspaceRepository(root, "service-b", {}, false, true, makeDeps().deps);
    const list = makeDeps(); expect(listWorkspaceRepositories(root, list.deps)).toBe(0); expect(list.output.join("\n")).toContain("service-a\tservice-a\tavailable"); expect(list.output.join("\n")).toContain("service-b\tservice-b\tunbound");
    fs.renameSync(source, `${source}-moved`); const show = makeDeps(); expect(showWorkspaceRepository(root, "service-a", show.deps)).toBe(1); expect(show.output.join("\n")).toContain("Local state: missing"); const other = makeDeps(); expect(showWorkspaceRepository(root, "service-b", other.deps)).toBe(0); expect(other.output.join("\n")).toContain("Local state: unbound");
  });

  it("inspection uses root inventory and Git status and remains read-only", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); const before = snapshot(source); const t = makeDeps(); expect(inspectRepository(root, "service-a", t.deps)).toBe(0);
    expect(t.output.join("\n")).toContain("Git branch:"); expect(t.output.join("\n")).toContain("Git status entries:"); expect(t.output.join("\n")).toContain("Root inventory entries:"); expect(t.output.join("\n")).toContain("read-only discovery"); expect(snapshotsEqual(before, snapshot(source))).toBe(true);
  });

  it("repository init writes knowledge only under the control repository and is idempotent", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); const sourceBefore = snapshot(source); const dry = makeDeps(); expect(await initWorkspaceRepository(root, "service-a", true, false, dry.deps)).toBe(0); expect(fs.existsSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/overview.md"))).toBe(false);
    expect(await initWorkspaceRepository(root, "service-a", false, true, makeDeps().deps)).toBe(0); const after = snapshot(root); const again = makeDeps(); expect(await initWorkspaceRepository(root, "service-a", false, true, again.deps)).toBe(0); expect(again.output.join("\n")).toContain("No changes are required."); expect(snapshotsEqual(after, snapshot(root))).toBe(true); expect(snapshotsEqual(sourceBefore, snapshot(source))).toBe(true);
  });

  it("configures human classification and repository agent policy without local paths", async () => {
    const root = await control(); await addWorkspaceRepository(root, "service-a", { classification: "legacy-api" }, false, true, makeDeps().deps);
    await expect(configureWorkspaceRepository(root, "service-a", { allowedAgents: ["codex"] }, false, true, makeDeps().deps)).rejects.toThrow("not enabled");
    expect(await configureWorkspaceRepository(root, "service-a", { repositoryType: "application", architectureType: "monolith", businessRole: "backend", allowedAgents: ["claude-code"], preferredAgent: "claude-code" }, false, true, makeDeps().deps)).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".konovo-project/project.yaml"), "utf8")); const configured = project.workspace.repositories[0];
    expect(configured.classification).toMatchObject({ repository_type: "application", architecture_type: "monolith", business_role: "backend", source: "human", status: "confirmed" }); expect(configured.agents).toEqual({ allowed: ["claude-code"], preferred: "claude-code" }); expect(JSON.stringify(configured)).not.toContain(root);
  });

  it("prepares resumable evidence with explicit scope/depth and reports status", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); const before = snapshot(source); const t = makeDeps();
    expect(await initWorkspaceRepository(root, "service-a", false, true, t.deps, { scan: "technical", depth: "inventory" })).toBe(0); expect(t.output.join("\n")).toContain("Initialization stage: evidence-prepared");
    const sessions = fs.readdirSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions")); expect(sessions).toHaveLength(1); const session = parseYaml(fs.readFileSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions", sessions[0]), "utf8")); expect(session.scan).toMatchObject({ scope: "technical", depth: "inventory" }); expect(session.stage).toBe("evidence-prepared");
    const status = makeDeps(); expect(await initWorkspaceRepository(root, "service-a", false, false, status.deps, { status: true })).toBe(0); expect(status.output.join("\n")).toContain("Initialization stage: evidence-prepared"); expect(snapshotsEqual(before, snapshot(source))).toBe(true);
  });

  it("enforces feature/target selectors and keeps broad/deep controls independent", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps);
    await expect(initWorkspaceRepository(root, "service-a", true, false, makeDeps().deps, { scan: "feature", depth: "deep" })).rejects.toThrow("--feature");
    await expect(initWorkspaceRepository(root, "service-a", true, false, makeDeps().deps, { scan: "targeted", depth: "standard" })).rejects.toThrow("--target");
    const preview = makeDeps(); expect(await initWorkspaceRepository(root, "service-a", true, false, preview.deps, { scan: "feature", depth: "deep", feature: "src" })).toBe(0); expect(preview.output.join("\n")).toContain("Scan: feature/deep"); expect(preview.output.join("\n")).toContain("Dry run: no files were changed.");
  });

  it("preserves a semantic feature with spaces without resolving it as a path", async () => {
    const root = await control(); const source = gitRepo(); const feature = "Identity and Professional Validation"; await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); const sourceBefore = snapshot(source); const t = makeDeps();
    expect(fs.existsSync(path.join(source, feature))).toBe(false); expect(await initWorkspaceRepository(root, "service-a", false, true, t.deps, { scan: "feature", depth: "standard", feature })).toBe(0);
    const sessionName = fs.readdirSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions"))[0]; const session = parseYaml(fs.readFileSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions", sessionName), "utf8")); const evidence = parseYaml(fs.readFileSync(path.join(root, session.evidence_manifest), "utf8")); const handoff = fs.readFileSync(path.join(root, `.konovo-project/knowledge/repositories/service-a/handoffs/${session.id}.md`), "utf8");
    expect(session.scan.feature_description).toBe(feature); expect(session.scan.targets).toEqual([]); expect(evidence.scan.feature_description).toBe(feature); expect(evidence.entries.length).toBeGreaterThan(0); expect(evidence.entries.some((item: any) => item.relative_path === "src/index.ts")).toBe(true); expect(handoff).toContain("repository-analyst role"); expect(handoff).toContain("The semantic feature is not a filesystem path"); expect(handoff).toContain("taxonomy-proposed"); expect(session.stage).toBe("evidence-prepared"); expect(snapshotsEqual(sourceBefore, snapshot(source))).toBe(true);
  });

  it("keeps explicit Windows-style targets separate from semantic features", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); expect(await initWorkspaceRepository(root, "service-a", false, true, makeDeps().deps, { scan: "targeted", depth: "standard", targets: ["src\\index.ts"] })).toBe(0);
    const sessionName = fs.readdirSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions"))[0]; const session = parseYaml(fs.readFileSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions", sessionName), "utf8")); const evidence = parseYaml(fs.readFileSync(path.join(root, session.evidence_manifest), "utf8")); expect(session.scan.feature_description).toBeUndefined(); expect(evidence.scan.targets).toEqual(["src/index.ts"]); expect(evidence.entries.map((item: any) => item.relative_path)).toEqual(["src", "src/index.ts"]);
  });

  it.each([["claude-code", "/konovo-init"], ["codex", "$konovo-init"], ["gemini-cli", "/konovo-init"], ["antigravity-cli", "Use the /konovo-init skill with"], ["github-copilot", "/konovo-init"]])("renders declared native invocation for %s", async (agent, expected) => {
    const root = await control(agent); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); const t = makeDeps(); expect(await initWorkspaceRepository(root, "service-a", false, true, t.deps, { agent, scan: "feature", feature: "User balance forfeiture" })).toBe(0); expect(t.output.join("\n")).toContain(`Agent continuation: ${expected} repository=service-a`); expect(t.output.join("\n")).not.toContain("session=service-a-");
  });

  it("records available relationship hints without scanning or widening to that repository", async () => {
    const root = await control(); const first = gitRepo("first"); const second = gitRepo("second"); fs.writeFileSync(path.join(second, "ONLY-SECOND.txt"), "not in first evidence\n"); await addWorkspaceRepository(root, "service-a", { path: first }, false, true, makeDeps().deps); await addWorkspaceRepository(root, "service-b", { path: second }, false, true, makeDeps().deps); await configureWorkspaceRepository(root, "service-a", { relationship: ["service-b"] }, false, true, makeDeps().deps); const secondBefore = snapshot(second);
    await initWorkspaceRepository(root, "service-a", false, true, makeDeps().deps, { scan: "feature", feature: "Third-party vendor password setup" }); const sessionName = fs.readdirSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions"))[0]; const session = parseYaml(fs.readFileSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions", sessionName), "utf8")); const evidence = parseYaml(fs.readFileSync(path.join(root, session.evidence_manifest), "utf8")); expect(session.related_repository_hints).toEqual([{ repository_id: "service-b", reason: "registered relationship hint", authorization: "required-before-inspection" }]); expect(JSON.stringify(evidence)).not.toContain("ONLY-SECOND.txt"); expect(snapshotsEqual(secondBefore, snapshot(second))).toBe(true);
  });

  it("resolves exactly one active session without exposing its ID and preserves explicit selection", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); await initWorkspaceRepository(root, "service-a", false, true, makeDeps().deps, { scan: "feature", feature: "Identity and Professional Validation" }); const sessionId = fs.readdirSync(path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions"))[0].replace(/\.yaml$/, "");
    const automatic = makeDeps(); expect(await initWorkspaceRepository(root, "service-a", false, false, automatic.deps, { resume: true })).toBe(0); expect(automatic.output.join("\n")).toContain("Agent continuation: /konovo-init repository=service-a"); expect(automatic.output.join("\n")).not.toContain(`session=${sessionId}`);
    const explicit = makeDeps(); expect(await initWorkspaceRepository(root, "service-a", false, false, explicit.deps, { resume: true, session: sessionId })).toBe(0); expect(explicit.output.join("\n")).toContain(`session=${sessionId}`);
  });

  it("reports preparation guidance when no compatible active session exists", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); const t = makeDeps(); expect(await initWorkspaceRepository(root, "service-a", false, false, t.deps, { resume: true })).toBe(1); expect(t.errors.join("\n")).toContain("No compatible prepared session"); expect(t.errors.join("\n")).toContain("poimen workspace repository init --id service-a");
  });

  it("never silently selects among multiple compatible sessions", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); await initWorkspaceRepository(root, "service-a", false, true, makeDeps().deps, { scan: "feature", feature: "Feature One" }); await initWorkspaceRepository(root, "service-a", false, true, makeDeps().deps, { scan: "feature", feature: "Feature Two" }); const t = makeDeps(); expect(await initWorkspaceRepository(root, "service-a", false, false, t.deps, { resume: true })).toBe(1); const report = t.errors.join("\n"); expect(report).toContain("Multiple compatible prepared sessions"); expect(report).toContain("Feature One"); expect(report).toContain("Feature Two"); expect(report).toContain("session=<session-id>");
  });

  it("rejects explicit session identity, agent, evidence, stage, and stale-source failures", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); await initWorkspaceRepository(root, "service-a", false, true, makeDeps().deps, { scan: "feature", feature: "Identity" }); const sessionDir = path.join(root, ".konovo-project/knowledge/repositories/service-a/sessions"); const name = fs.readdirSync(sessionDir)[0]; const sessionPath = path.join(sessionDir, name); const id = name.replace(/\.yaml$/, ""); const original = fs.readFileSync(sessionPath, "utf8");
    const mismatch = parseYaml(original); mismatch.repository_id = "service-b"; fs.writeFileSync(sessionPath, yaml(mismatch)); await expect(initWorkspaceRepository(root, "service-a", false, false, makeDeps().deps, { resume: true, session: id })).rejects.toThrow("does not belong"); fs.writeFileSync(sessionPath, original);
    const workspaceMismatch = parseYaml(original); workspaceMismatch.workspace_id = "other-workspace"; fs.writeFileSync(sessionPath, yaml(workspaceMismatch)); await expect(initWorkspaceRepository(root, "service-a", false, false, makeDeps().deps, { resume: true, session: id })).rejects.toThrow("does not belong"); fs.writeFileSync(sessionPath, original);
    const agentMismatch = parseYaml(original); agentMismatch.selected_agent = "codex"; fs.writeFileSync(sessionPath, yaml(agentMismatch)); await expect(initWorkspaceRepository(root, "service-a", false, false, makeDeps().deps, { resume: true, session: id })).rejects.toThrow("selected agent"); fs.writeFileSync(sessionPath, original);
    const wrongStage = parseYaml(original); wrongStage.stage = "conflicted"; fs.writeFileSync(sessionPath, yaml(wrongStage)); await expect(initWorkspaceRepository(root, "service-a", false, false, makeDeps().deps, { resume: true, session: id })).rejects.toThrow("only evidence-prepared"); fs.writeFileSync(sessionPath, original);
    const session = parseYaml(original); const evidencePath = path.join(root, session.evidence_manifest); const evidence = fs.readFileSync(evidencePath, "utf8"); fs.rmSync(evidencePath); await expect(initWorkspaceRepository(root, "service-a", false, false, makeDeps().deps, { resume: true, session: id })).rejects.toThrow("missing evidence"); fs.writeFileSync(evidencePath, evidence);
    fs.writeFileSync(path.join(source, "changed.txt"), "changed\n"); await expect(initWorkspaceRepository(root, "service-a", false, false, makeDeps().deps, { resume: true, session: id })).rejects.toThrow("is stale");
  });

  it("remove deletes only Poimen-owned registration and binding metadata", async () => {
    const root = await control(); const source = gitRepo(); await addWorkspaceRepository(root, "service-a", { path: source }, false, true, makeDeps().deps); const sourceBefore = snapshot(source); expect(await removeWorkspaceRepository(root, "service-a", false, true, makeDeps().deps)).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".konovo-project/project.yaml"), "utf8")); const local = parseYaml(fs.readFileSync(path.join(root, ".konovo-local/config.yaml"), "utf8")); expect(project.workspace.repositories).toEqual([]); expect(local.repository_connections?.["service-a"]).toBeUndefined(); expect(snapshotsEqual(sourceBefore, snapshot(source))).toBe(true);
  });

  it("workspace validation stays non-recursive and existing member configuration is not migrated", async () => {
    const root = await control(); const t = makeDeps(); expect(validateWorkspace(root, t.deps)).toBe(0); expect(t.output).toContain("Registered repositories were not inspected.");
    const member = repo(); expect(await runConfigCommand(member, { agent: "claude-code", mode: "workspace", workspaceRole: "member", repositoryId: "legacy-member", workspaceId: "konovo", dryRun: false, yes: true }, makeDeps().deps)).toBe(0); const before = snapshot(member); await expect(addWorkspaceRepository(member, "service-a", {}, false, true, makeDeps().deps)).rejects.toThrow("control repository"); expect(snapshotsEqual(before, snapshot(member))).toBe(true);
  });
});
