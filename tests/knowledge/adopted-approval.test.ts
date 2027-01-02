import { iterateContext } from "../../src/iterate/context.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { loadKnowledgeStore, resolveKnowledge, resolveKnowledgeSource, readKnowledge } from "../../src/knowledge/query.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runKnowledgeAdoptCommand } from "../../src/commands/knowledge-adopt-command.js";
import { runKnowledgeApproveAdoptedCommand, runKnowledgeRevokeAdoptedCommand, type ApproveAdoptedOptions } from "../../src/commands/knowledge-adopted-approval-command.js";
import { runKnowledgeValidateCommand } from "../../src/commands/knowledge-command.js";
import { runKnowledgeStatusCommand } from "../../src/commands/knowledge-status-command.js";
import { runStatusCommand } from "../../src/commands/status-command.js";
import { resolveTaskContext } from "../../src/context/resolver.js";
import type { ContextResolutionInput } from "../../src/context/types.js";
import { adoptionApprovalRelative } from "../../src/knowledge/adoption-approval.js";
import { serializeProjectConfig } from "../../src/config/project-config.js";
import { serializeLocalConfig } from "../../src/config/local-config.js";
import type { Deps } from "../../src/types/index.js";
import { makeDeps, makeRepo } from "../helpers.js";

const dirs: string[] = [];
const write = (root: string, rel: string, text: string) => { const file = path.join(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const adoptBase = { dirs: [] as string[], dryRun: false, yes: true, json: true, mode: "index" };
const NO_AGENT_ENV: NodeJS.ProcessEnv = {};

async function workspace() {
  const control = makeRepo(); dirs.push(control);
  const member = makeRepo(); dirs.push(member);
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: control });
  const setup = makeDeps();
  assert.equal(await runConfigCommand(control, { agent: ["codex"], mode: "workspace", workspaceRole: "root", repoId: "control-repo", workspaceId: "ws", dryRun: false, yes: true } as Parameters<typeof runConfigCommand>[1], setup.deps), 0);
  const projectFile = path.join(control, ".poimen-project/project.yaml"); const localFile = path.join(control, ".poimen-local/config.yaml");
  const project = parseYaml(fs.readFileSync(projectFile, "utf8")); const local = parseYaml(fs.readFileSync(localFile, "utf8"));
  project.workspace.repos.push({ id: "svc-b", display_name: "B", enabled: true, base_branch: "main", classification: { repo_type: "backend-service", source: "human", status: "confirmed" }, knowledge: { initialization_status: "registered", placement_policy: "target-repo" } });
  local.repo_connections ??= {}; local.repo_connections["svc-b"] = { path: member };
  fs.writeFileSync(projectFile, serializeProjectConfig(project)); fs.writeFileSync(localFile, serializeLocalConfig(local));
  write(control, "docs/guide.md", "# Guide\nhow the guide works\n");
  write(control, "docs/payments.md", "# Payments\nflows\n");
  write(member, "docs/billing.md", "# Billing\ninvoices\n");
  const out: string[] = []; const errors: string[] = [];
  let confirmations = 0; let answer = true; let interactive = false;
  const deps: Deps = { ...setup.deps, out: (line) => out.push(line), err: (line) => errors.push(line), isInteractive: () => interactive, confirm: async () => { confirmations += 1; return answer; } };
  assert.equal(await runKnowledgeAdoptCommand(control, adoptBase, deps), 0);
  assert.equal(await runKnowledgeAdoptCommand(control, { ...adoptBase, repositoryId: "svc-b" }, deps), 0);
  const ctl = {
    control, member, deps, out, errors, project,
    setInteractive: (value: boolean) => { interactive = value; },
    setAnswer: (value: boolean) => { answer = value; },
    confirmations: () => confirmations,
    last: () => JSON.parse(out[out.length - 1]!),
  };
  return ctl;
}

const approve = (overrides: Partial<ApproveAdoptedOptions> = {}): ApproveAdoptedOptions => ({ paths: ["docs/guide.md"], all: false, dryRun: false, json: true, decidedBy: "Maria Human", sourceReference: "review call", agentSession: false, ...overrides });
const recordFile = (control: string, repo = "control-repo") => path.join(control, adoptionApprovalRelative(".poimen-project", repo));

function context(ws: Awaited<ReturnType<typeof workspace>>, topics: string[]) {
  const input: ContextResolutionInput = {
    controlRoot: ws.control, namespace: "poimen", project: ws.project, local: {}, taskId: "T-1", phase: "analysis",
    repositories: { primary: "control-repo", supporting: [] }, contextMode: "knowledge-aware", changedPaths: [], topics, now: "2026-12-07T00:00:00Z",
  };
  return resolveTaskContext(input);
}

/** Dry run, then the agent records the human's choice with the reviewed revision. */
async function approveViaAgent(ws: Awaited<ReturnType<typeof workspace>>, overrides: Partial<ApproveAdoptedOptions> = {}): Promise<number> {
  assert.equal(await runKnowledgeApproveAdoptedCommand(ws.control, approve({ ...overrides, dryRun: true }), ws.deps, NO_AGENT_ENV), 0);
  const revision = ws.last().revision as string;
  return runKnowledgeApproveAdoptedCommand(ws.control, approve({ ...overrides, agentSession: true, revision }), ws.deps, NO_AGENT_ENV);
}

test("F-06: human approval of adopted documents", async (t) => {
  t.after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

  await t.test("approval is human-only: AI identities, missing flags, agent shells and non-interactive terminals are refused", async () => {
    const ws = await workspace();
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve({ decidedBy: "Claude" }), ws.deps, NO_AGENT_ENV), /AI-identity/);
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve({ decidedBy: undefined }), ws.deps, NO_AGENT_ENV), /--decided-by/);
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve({ sourceReference: " " }), ws.deps, NO_AGENT_ENV), /--source-reference/);
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve({ paths: [] }), ws.deps, NO_AGENT_ENV), /--path/);
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve({ all: true }), ws.deps, NO_AGENT_ENV), /not both/);
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve(), ws.deps, NO_AGENT_ENV), /human-only and requires an interactive terminal/);
    ws.setInteractive(true);
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve(), ws.deps, { CODEX_THREAD_ID: "1" }), /coding-agent session \(CODEX_THREAD_ID\)/);
    // --agent-session must carry the revision of the dry run the human reviewed.
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve({ agentSession: true }), ws.deps, NO_AGENT_ENV), /--revision/);
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve({ agentSession: true, revision: "adopted-sha256:0" }), ws.deps, NO_AGENT_ENV), /no longer revision/);
    ws.setAnswer(false);
    await assert.rejects(runKnowledgeApproveAdoptedCommand(ws.control, approve(), ws.deps, NO_AGENT_ENV), /Cancelled/);
    assert.equal(fs.existsSync(recordFile(ws.control)), false, "nothing is recorded without a human decision");
  });

  await t.test("a terminal confirmation records a human approval bound to the content hash; status, validate and context reflect it", async () => {
    const ws = await workspace();
    ws.setInteractive(true);
    assert.equal(await runKnowledgeApproveAdoptedCommand(ws.control, approve({ json: false }), ws.deps, NO_AGENT_ENV), 0);
    assert.equal(ws.confirmations(), 1);
    assert.match(ws.out.join("\n"), /docs\/guide\.md[\s\S]*Revision: adopted-sha256:[0-9a-f]{64}/, "the human sees what is approved before confirming");
    const record = parseYaml(fs.readFileSync(recordFile(ws.control), "utf8"));
    assert.equal(record.approvals.length, 1);
    assert.deepEqual({ ...record.approvals[0], approved_at: "x" }, { path: "docs/guide.md", sha256: record.approvals[0].sha256, approved_at: "x", actor_type: "human", decided_by: "Maria Human", source_reference: "review call", channel: "terminal" });

    const lines: string[] = []; const sink = { out: (line: string) => lines.push(line) };
    runStatusCommand(ws.control, sink);
    assert.match(lines.join("\n"), /control-repo: 2 adopted document\(s\) indexed \(index\): 1 approved by a human for their exact current content, 1 unverified draft/);
    lines.length = 0; runStatusCommand(ws.control, sink, true);
    const status = JSON.parse(lines.join("\n")).adopted_documentation.find((entry: { repo_id: string }) => entry.repo_id === "control-repo");
    assert.equal(status.approved, 1); assert.equal(status.verification, "partly-human-approved");
    lines.length = 0; runKnowledgeValidateCommand(ws.control, { approvalReady: false, json: true }, sink);
    assert.equal(JSON.parse(lines.join("\n")).adopted_documents.approved, 1);
    lines.length = 0; runKnowledgeStatusCommand(ws.control, { all: false, json: false }, sink);
    assert.match(lines.join("\n"), /1 approved by a human/);

    const resolved = context(ws, ["guide", "payments"]).selected_context;
    assert.deepEqual(resolved.map((entry) => [entry.relative_path, entry.status, entry.trust]), [["docs/guide.md", "approved", "approved"], ["docs/payments.md", "draft", "draft"]]);

    // Idempotent: approving unchanged content again records nothing new.
    assert.equal(await runKnowledgeApproveAdoptedCommand(ws.control, approve(), ws.deps, NO_AGENT_ENV), 0);
    assert.deepEqual(ws.last().already_approved, ["docs/guide.md"]);
  });

  await t.test("Guarded reads adopted-only references, binds their approvals and never probes checkout drift", async () => {
    const ws = await workspace();
    const ns = buildNamespaceContext("poimen");
    const read = (topic = "guide") => iterateContext(ws.control, ns, [], [topic], true);
    write(ws.control, ".poimen-local/knowledge-refresh/control-repo.json", JSON.stringify({ source_head: "abcdef0", content_revision: "old" }));
    write(ws.control, "private-file.ts", "not in session");
    const marker = path.join(ws.control, "git-probed");
    const previous = process.env.PATH;
    write(ws.control, "bin/git", "#!/bin/sh\ntouch '" + marker + "'\nexit 1\n");
    fs.chmodSync(path.join(ws.control, "bin/git"), 0o755);
    process.env.PATH = path.join(ws.control, "bin") + path.delimiter + previous;
    try {
      const draft = read();
      assert.equal(draft.knowledge[0]?.trust, "draft");
      assert.match(draft.warnings.join(" "), /Source freshness unverified/);
      assert.doesNotMatch(draft.warnings.join(" "), /private-file/);
      assert.equal(fs.existsSync(marker), false);
      assert.equal(read("payments").revision, draft.revision);
    } finally { process.env.PATH = previous; }
    assert.equal(await approveViaAgent(ws), 0);
    const approved = read();
    assert.equal(approved.knowledge[0]?.trust, "approved");
    const record = recordFile(ws.control);
    fs.writeFileSync(record, fs.readFileSync(record, "utf8").replace("Maria Human", "Another Human"));
    assert.notEqual(read().revision, approved.revision);
    fs.unlinkSync(record);
    assert.notEqual(read().revision, approved.revision);
    assert.equal(read().knowledge[0]?.trust, "draft");
    write(ws.control, "docs/guide.md", "# Guide\nUnindexed change");
    assert.notEqual(read().revision, approved.revision);
    assert.deepEqual(read().knowledge, []);
  });

  await t.test("an empty re-index withdraws the last approval even if identical bytes return", async () => {
    const ws = await workspace();
    assert.equal(await approveViaAgent(ws), 0);
    const store = loadKnowledgeStore(resolveKnowledgeSource(ws.control));
    const guide = resolveKnowledge(store, { topics: ["guide"], minTrust: "approved" }).documents[0]!;
    assert.equal(guide.provenance, "adopted");
    assert.equal(guide.source_path, "docs/guide.md");
    assert.match(readKnowledge(store, guide.path).content, /guide works/);
    fs.unlinkSync(path.join(ws.control, "docs/guide.md"));
    fs.unlinkSync(path.join(ws.control, "docs/payments.md"));
    fs.rmdirSync(path.join(ws.control, "docs"));
    assert.equal(await runKnowledgeAdoptCommand(ws.control, adoptBase, ws.deps), 0);
    assert.deepEqual(ws.last().approvals_withdrawn, ["docs/guide.md"]);
    write(ws.control, "docs/guide.md", "# Guide\nhow the guide works\n");
    assert.equal(await runKnowledgeAdoptCommand(ws.control, adoptBase, ws.deps), 0);
    assert.equal(context(ws, ["guide"]).selected_context[0]?.trust, "draft");
  });

  await t.test("a change demotes the document immediately and re-adopting drops the stale approval", async () => {
    const ws = await workspace();
    assert.equal(await approveViaAgent(ws), 0);
    assert.equal(parseYaml(fs.readFileSync(recordFile(ws.control), "utf8")).approvals[0].channel, "agent-session");
    write(ws.control, "docs/guide.md", "# Guide\nedited after approval\n");
    // Before re-indexing: the loaded body no longer matches, so it is stale, never approved.
    const drifted = context(ws, ["guide"]).selected_context[0]!;
    assert.equal(drifted.status, "stale"); assert.equal(drifted.trust, "stale");
    const lines: string[] = []; runStatusCommand(ws.control, { out: (line) => lines.push(line) });
    assert.match(lines.join("\n"), /control-repo: 2 adopted document\(s\) indexed as unverified drafts \(index\); 1 earlier approval\(s\) withdrawn/);
    // A changed document cannot be approved until it is indexed and reviewed again.
    ws.setInteractive(true);
    assert.equal(await runKnowledgeApproveAdoptedCommand(ws.control, approve(), ws.deps, NO_AGENT_ENV), 1);
    assert.match(ws.last().reasons[0], /changed since it was indexed/);
    // Re-adopt: the approval is withdrawn for good, so reverting the edit does not re-approve it.
    assert.equal(await runKnowledgeAdoptCommand(ws.control, adoptBase, ws.deps), 0);
    assert.deepEqual(ws.last().approvals_withdrawn, ["docs/guide.md"]);
    assert.deepEqual(parseYaml(fs.readFileSync(recordFile(ws.control), "utf8")).approvals, []);
    assert.deepEqual(context(ws, ["guide"]).selected_context.map((entry) => entry.trust), ["draft"]);
  });

  await t.test("a deleted or moved document loses its approval", async () => {
    const ws = await workspace();
    assert.equal(await approveViaAgent(ws, { paths: [], all: true }), 0);
    assert.deepEqual(ws.last().approved, ["docs/guide.md", "docs/payments.md"]);
    fs.renameSync(path.join(ws.control, "docs/guide.md"), path.join(ws.control, "docs/moved-guide.md"));
    fs.rmSync(path.join(ws.control, "docs/payments.md"));
    const lines: string[] = []; runStatusCommand(ws.control, { out: (line) => lines.push(line) }, true);
    const status = JSON.parse(lines.join("\n")).adopted_documentation.find((entry: { repo_id: string }) => entry.repo_id === "control-repo");
    assert.equal(status.approved, 0); assert.equal(status.approvals_withdrawn, 2); assert.equal(status.verification, "unverified-draft");
    assert.equal(await runKnowledgeAdoptCommand(ws.control, adoptBase, ws.deps), 0);
    assert.deepEqual(ws.last().approvals_withdrawn.sort(), ["docs/guide.md", "docs/payments.md"]);
    assert.deepEqual(context(ws, ["guide"]).selected_context.map((entry) => [entry.relative_path, entry.trust]), [["docs/moved-guide.md", "draft"]]);
  });

  await t.test("workspace members are approved through their binding; revoke needs --yes and makes them drafts again", async () => {
    const ws = await workspace();
    assert.equal(await approveViaAgent(ws, { repositoryId: "svc-b", paths: ["./docs/billing.md"] }), 0);
    const lines: string[] = []; runKnowledgeStatusCommand(ws.control, { repositoryId: "svc-b", all: false, json: true }, { out: (line) => lines.push(line) });
    assert.equal(JSON.parse(lines.join("\n")).repositories[0].adopted.approved, 1);
    await assert.rejects(runKnowledgeRevokeAdoptedCommand(ws.control, { repositoryId: "svc-b", paths: ["docs/billing.md"], all: false, dryRun: false, yes: false, json: true }, ws.deps), /--yes/);
    await assert.rejects(runKnowledgeRevokeAdoptedCommand(ws.control, { repositoryId: "svc-b", paths: ["docs/nope.md"], all: false, dryRun: false, yes: true, json: true }, ws.deps), /No recorded approval/);
    assert.equal(await runKnowledgeRevokeAdoptedCommand(ws.control, { repositoryId: "svc-b", paths: [], all: true, dryRun: true, yes: false, json: true }, ws.deps), 0);
    assert.equal(parseYaml(fs.readFileSync(recordFile(ws.control, "svc-b"), "utf8")).approvals.length, 1, "dry run writes nothing");
    assert.equal(await runKnowledgeRevokeAdoptedCommand(ws.control, { repositoryId: "svc-b", paths: [], all: true, dryRun: false, yes: true, json: true }, ws.deps), 0);
    assert.deepEqual(ws.last().revoked, ["docs/billing.md"]);
    lines.length = 0; runKnowledgeStatusCommand(ws.control, { repositoryId: "svc-b", all: false, json: true }, { out: (line) => lines.push(line) });
    assert.equal(JSON.parse(lines.join("\n")).repositories[0].adopted.approved, 0);
  });

  await t.test("a malformed approval record is never trusted", async () => {
    const ws = await workspace();
    assert.equal(await approveViaAgent(ws), 0);
    const file = recordFile(ws.control);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("actor_type: human", "actor_type: agent"));
    const lines: string[] = []; runStatusCommand(ws.control, { out: (line) => lines.push(line) }, true);
    const status = JSON.parse(lines.join("\n")).adopted_documentation.find((entry: { repo_id: string }) => entry.repo_id === "control-repo");
    assert.equal(status.approved, 0); assert.match(status.approval_error, /not a valid adopted-document approval record/);
    const resolved = context(ws, ["guide"]);
    assert.equal(resolved.selected_context[0]!.trust, "draft");
    assert.ok(resolved.diagnostics.some((entry) => entry.state === "stale" && /approval record/.test(entry.reasons.join(" "))));
  });
});

test("review-5 F-3, F-5: records and linked folders are checked when read", async (t) => {
  await t.test("a hand-edited AI decider is not an approval", async () => {
    const ws = await workspace();
    assert.equal(await approveViaAgent(ws), 0);
    const file = recordFile(ws.control);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("Maria Human", "claude"));
    await assert.rejects(runKnowledgeRevokeAdoptedCommand(ws.control, { paths: [], all: true, dryRun: true, yes: false, json: true }, ws.deps), /not a valid/);
  });

  await t.test("a docs folder linked outside the repository cannot be approved", async () => {
    const ws = await workspace();
    const outside = makeRepo(); dirs.push(outside);
    fs.cpSync(path.join(ws.control, "docs"), outside, { recursive: true });
    fs.rmSync(path.join(ws.control, "docs"), { recursive: true });
    fs.symlinkSync(outside, path.join(ws.control, "docs"), "junction");
    assert.equal(await runKnowledgeApproveAdoptedCommand(ws.control, approve(), ws.deps, NO_AGENT_ENV), 1);
  });

  dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
});
