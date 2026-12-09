import { afterEach, describe, expect, it } from "../test-api.js";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { discoverNamespace } from "../../src/framework/namespace-discovery.js";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "dist", "cli.js");
const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

function run(args: string[], cwd: string, input?: string) {
  const { CLAUDECODE: _session, POIMEN_SUMMARY_HOOK: _hook, ...env } = process.env;
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", timeout: 30_000, env, input });
}

async function repoWithKnowledge(): Promise<string> {
  const root = makeRepo(); dirs.push(root);
  await runConfigCommand(root, { agent: ["claude-code"], yes: true, dryRun: false }, makeDeps().deps);
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new Error("fixture repo is not configured");
  const knowledge = path.join(root, discovery.ns.projectDir, "knowledge");
  fs.mkdirSync(path.join(knowledge, "business"), { recursive: true });
  fs.writeFileSync(path.join(knowledge, "index.md"), "---\nlayout: repo-feature-oriented\nrepo_id: x\nscan_mode: full\ncoverage: x\nstatus: draft\ntrust: draft\n---\n- [r](business/refunds.md)\n");
  fs.writeFileSync(path.join(knowledge, "business", "refunds.md"), "---\nfeature: refunds\nstatus: approved\ntrust: approved\ntopic_triggers: [refunds]\npath_triggers: [src/payments/**]\n---\n# Refunds\nIntro.\n## Rules\nRule text for src/payments/a.ts.\n");
  fs.writeFileSync(path.join(root, "outside.md"), "SECRET");
  return root;
}

describe("task-less context resolve, knowledge read and poimen mcp (CLI)", () => {
  it("resolves by --paths without a task, omits bodies by default, and writes nothing", async () => {
    const root = await repoWithKnowledge();
    const before = fs.readdirSync(root, { recursive: true }).map(String).sort();
    const plain = JSON.parse(run(["context", "resolve", "--paths", "src/payments/a.ts", "--json"], root).stdout);
    expect(plain.documents[0]).toMatchObject({ id: "refunds", path: "business/refunds.md", reasons: ["path:src/payments/**"] });
    // No human approval is recorded in this fixture, so the approved label fails closed to draft.
    expect(plain.documents[0].status).toBe("draft");
    expect(plain.documents[0].sections.map((section: any) => section.id)).toEqual(["rules"]);
    expect(plain.documents[0].sections[0].text).toBeUndefined();
    expect(plain.approval.state).toBe("not-approved");
    expect(JSON.parse(run(["context", "resolve", "--paths", "src/payments/a.ts", "--min-trust", "approved", "--json"], root).stdout).documents).toEqual([]);
    expect(run(["context", "resolve", "--task", "T-1", "--min-trust", "approved"], root).stderr).toContain("task-less form");
    const withText = JSON.parse(run(["context", "resolve", "--paths", "src/payments/a.ts", "--with-sections", "--json"], root).stdout);
    expect(withText.documents[0].sections[0].text).toContain("Rule text");
    expect(fs.readdirSync(root, { recursive: true }).map(String).sort()).toEqual(before);
  });

  it("keeps --task and the task-less form separate", async () => {
    const root = await repoWithKnowledge();
    expect(run(["context", "resolve"], root).status).not.toBe(0);
    const mixed = run(["context", "resolve", "--task", "T-1", "--paths", "a.ts"], root);
    expect(mixed.status).not.toBe(0);
    expect(mixed.stderr).toContain("task-less form");
    const taskOnly = run(["context", "resolve", "--paths", "a.ts", "--phase", "analysis"], root);
    expect(taskOnly.status).not.toBe(0);
    expect(taskOnly.stderr).toContain("need --task");
    // The task-based form still demands a task manifest.
    expect(run(["context", "resolve", "--task", "T-1", "--topic", "refunds", "--json"], root).stderr).toContain("Task manifest not found");
  });

  it("reads a document or one section and refuses escapes", async () => {
    const root = await repoWithKnowledge();
    const section = JSON.parse(run(["knowledge", "read", "refunds", "--section", "rules", "--json"], root).stdout);
    expect(section.content).toBe("## Rules\nRule text for src/payments/a.ts.");
    expect(JSON.parse(run(["knowledge", "read", "business/refunds.md", "--json"], root).stdout).outline.map((entry: any) => entry.id)).toEqual(["refunds", "rules"]);
    for (const target of ["../../outside.md", path.join(root, "outside.md")]) {
      const result = run(["knowledge", "read", target, "--json"], root);
      expect(result.status).not.toBe(0);
      expect(result.stdout + result.stderr).not.toContain("SECRET");
    }
  });

  it("refuses a knowledge index that is a symlink to another directory", async () => {
    const root = await repoWithKnowledge();
    const discovery = discoverNamespace(root);
    if (discovery.status !== "configured") throw new Error("not configured");
    const knowledge = path.join(root, discovery.ns.projectDir, "knowledge");
    const other = path.join(root, "other-knowledge");
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, "index.md"), "- [x](x.md)\n");
    fs.rmSync(path.join(knowledge, "index.md"));
    fs.symlinkSync(path.join(other, "index.md"), path.join(knowledge, "index.md"));
    const result = run(["knowledge", "read", "refunds", "--json"], root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("index");
  });

  it("serves the three tools over stdio and exits when stdin closes", async () => {
    const root = await repoWithKnowledge();
    const lines = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "knowledge_read", arguments: { doc: "../../outside.md" } } },
    ].map((message) => JSON.stringify(message)).join("\n") + "\n";
    const result = run(["mcp"], root, lines);
    expect(result.status).toBe(0);
    const responses = result.stdout.trim().split("\n").map((line) => JSON.parse(line));
    expect(responses.map((response) => response.id)).toEqual([1, 2, 3]);
    expect(responses[1].result.tools.map((tool: any) => tool.name)).toEqual(["knowledge_index", "knowledge_resolve", "knowledge_read"]);
    expect(responses[2].result.isError).toBe(true);
    expect(result.stdout).not.toContain("SECRET");
  });
});
