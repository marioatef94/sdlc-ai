import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runKnowledgeAdoptCommand } from "../../src/commands/knowledge-adopt-command.js";
import { runKnowledgeValidateCommand } from "../../src/commands/knowledge-command.js";
import { runKnowledgeStatusCommand } from "../../src/commands/knowledge-status-command.js";
import { runStatusCommand } from "../../src/commands/status-command.js";
import { resolveTaskContext } from "../../src/context/resolver.js";
import { buildAdoptionEntries, adoptionIndexRelative, renderAdoptionIndex } from "../../src/knowledge/adoption.js";
import { serializeProjectConfig } from "../../src/config/project-config.js";
import { serializeLocalConfig } from "../../src/config/local-config.js";
import { parse as parseYaml } from "yaml";
import { makeDeps, makeRepo } from "../helpers.js";

const dirs: string[] = [];
const write = (root: string, rel: string, text: string) => { const file = path.join(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const files = (root: string, base: string) => (fs.existsSync(path.join(root, base)) ? fs.readdirSync(path.join(root, base), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(root, path.join(e.parentPath, e.name)).split(path.sep).join("/")).sort() : []);
const base = { dirs: [] as string[], dryRun: false, yes: true, json: true };

async function workspace() {
  const control = makeRepo(); dirs.push(control);
  const member = makeRepo(); dirs.push(member);
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: control });
  const t = makeDeps();
  assert.equal(await runConfigCommand(control, { agent: ["codex"], mode: "workspace", workspaceRole: "root", repoId: "control-repo", workspaceId: "ws", dryRun: false, yes: true } as never, t.deps), 0);
  const projectFile = path.join(control, ".poimen-project/project.yaml"); const localFile = path.join(control, ".poimen-local/config.yaml");
  const project = parseYaml(fs.readFileSync(projectFile, "utf8")); const local = parseYaml(fs.readFileSync(localFile, "utf8"));
  project.workspace.repos.push({ id: "svc-b", display_name: "B", enabled: true, base_branch: "main", classification: { repo_type: "backend-service", source: "human", status: "confirmed" }, knowledge: { initialization_status: "registered", placement_policy: "target-repo" } });
  local.repo_connections ??= {}; local.repo_connections["svc-b"] = { path: member };
  fs.writeFileSync(projectFile, serializeProjectConfig(project)); fs.writeFileSync(localFile, serializeLocalConfig(local));
  write(member, "docs/payments.md", "# Payments\nflows\n"); write(member, "knowledge/notes.md", "# Member K\nPoimen member knowledge\n");
  const out: string[] = []; const deps: any = { ...t.deps, out: (l: string) => out.push(l), isInteractive: () => false };
  return { control, member, deps, out };
}

test("adoption review fixes", async (t) => {
  t.after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

  await t.test("F-05: member migrate is idempotent and does not index the member's own Poimen knowledge", async () => {
    const { control, member, deps } = await workspace();
    assert.equal(await runKnowledgeAdoptCommand(control, { ...base, repositoryId: "svc-b", mode: "migrate" }, deps), 0);
    const first = files(member, "knowledge");
    assert.deepEqual(first, ["knowledge/adopted/docs/payments.md", "knowledge/notes.md"]);
    assert.equal(await runKnowledgeAdoptCommand(control, { ...base, repositoryId: "svc-b", mode: "migrate" }, deps), 0);
    assert.deepEqual(files(member, "knowledge"), first);
    const index = fs.readFileSync(path.join(control, adoptionIndexRelative(".poimen-project", "svc-b")), "utf8");
    assert.doesNotMatch(index, /knowledge\/notes\.md/);
  });

  await t.test("F-13: an invalid mode fails even when there is no documentation; enrich is refused as unimplemented", async () => {
    const { control, deps } = await workspace();
    const empty = makeRepo(); dirs.push(empty);
    await assert.rejects(runKnowledgeAdoptCommand(empty, { ...base, mode: "bogus", dryRun: true }, deps), /Invalid --mode/);
    await assert.rejects(runKnowledgeAdoptCommand(control, { ...base, mode: "bogus", dryRun: true }, deps), /Invalid --mode/);
    await assert.rejects(runKnowledgeAdoptCommand(control, { ...base, mode: "enrich" }, deps), /not implemented/);
  });

  await t.test("F-17: shared titles are warnings and short names such as API stay selectable", () => {
    const control = makeRepo(); dirs.push(control); spawnSync("git", ["init", "-q"], { cwd: control });
    write(control, "docs/a/overview.md", "# Overview\none\n"); write(control, "docs/b/overview.md", "# Overview\ntwo\n"); write(control, "docs/api.md", "# API\nendpoints\n");
    const { entries } = buildAdoptionEntries(control, ["docs"]);
    assert.ok(entries.every((entry) => !("conflicts_with" in entry)));
    assert.equal(entries.filter((entry) => entry.title_collision_with?.length).length, 2);
    assert.ok(entries.find((entry) => entry.path === "docs/api.md")!.topic_triggers.includes("api"));
    write(control, adoptionIndexRelative(".atlas-project", "svc"), renderAdoptionIndex({ schema_version: 1, repo_id: "svc", mode: "index", enrich_authorized: false, sources: ["docs"], generated_at: "2026-12-06T00:00:00Z", truncated: false, entries }));
    const input: any = { controlRoot: control, namespace: "atlas", project: { repo: { id: "svc" }, context: { mode: "knowledge-aware" } }, local: {}, taskId: "T-1", phase: "analysis", repositories: { primary: "svc", supporting: [] }, contextMode: "knowledge-aware", changedPaths: [], topics: ["API"], now: "2026-12-06T00:00:00Z" };
    assert.deepEqual(resolveTaskContext(input).selected_context.map((e) => e.relative_path), ["docs/api.md"]);
    input.topics = ["overview"];
    assert.deepEqual(resolveTaskContext(input).selected_context.map((e) => e.relative_path).sort(), ["docs/a/overview.md", "docs/b/overview.md"]);
  });

  await t.test("F-06: status, knowledge status and knowledge validate report adopted documents", async () => {
    const { control, deps, out } = await workspace();
    write(control, "docs/guide.md", "# Guide\nbody\n"); // the control repository documents itself
    assert.equal(await runKnowledgeAdoptCommand(control, { ...base, mode: "index" }, deps), 0);
    const lines: string[] = []; const sink = { out: (l: string) => lines.push(l) };
    runStatusCommand(control, sink);
    assert.match(lines.join("\n"), /ADOPTED DOCUMENTATION[\s\S]*1 adopted document\(s\) indexed as unverified drafts/);
    lines.length = 0; runKnowledgeStatusCommand(control, { all: false, json: false }, sink);
    assert.match(lines.join("\n"), /Adopted documentation: .*unverified drafts/);
    lines.length = 0; runKnowledgeValidateCommand(control, { approvalReady: false, json: true }, sink);
    assert.equal(JSON.parse(lines.join("\n")).adopted_documents.documents, 1);
    void out;
  });

  await t.test("F-16: knowledge status for an unknown repository exits non-zero like knowledge validate", async () => {
    const { control } = await workspace();
    const sink = { out: () => {} };
    assert.equal(runKnowledgeStatusCommand(control, { repositoryId: "nope", all: false, json: true }, sink), 1);
    assert.equal(runKnowledgeValidateCommand(control, { repositoryId: "nope", approvalReady: false, json: true }, sink), 1);
  });
});
void os;
