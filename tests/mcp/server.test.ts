import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PassThrough } from "node:stream";
import { defaultContextResolverIo } from "../../src/context/index-reader.js";
import { buildTools, handleMessage, serveMcp, MCP_MAX_REQUEST_BYTES, MCP_MAX_RESPONSE_BYTES } from "../../src/mcp/server.js";
import type { KnowledgeSource } from "../../src/knowledge/query.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true }); });

function source(): KnowledgeSource {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-mcp-")); roots.push(root);
  const knowledge = path.join(root, "knowledge");
  fs.mkdirSync(path.join(knowledge, "business"), { recursive: true });
  fs.writeFileSync(path.join(knowledge, "index.md"), "---\nlayout: repo-feature-oriented\nrepo_id: svc\nscan_mode: full\ncoverage: x\nstatus: approved\ntrust: approved\n---\n- [r](business/refunds.md)\n");
  fs.writeFileSync(path.join(knowledge, "business", "refunds.md"), "---\nfeature: refunds\nstatus: approved\ntrust: approved\ntopic_triggers: [refunds]\npath_triggers: [src/payments/**]\nlast_validated_commit: abc\n---\n# Refunds\nIntro.\n## Rules\nRule text.\n");
  fs.writeFileSync(path.join(root, "secret.md"), "SECRET");
  return { knowledgeRoot: fs.realpathSync(knowledge), repoRoot: fs.realpathSync(root), repoId: "svc", io: { ...defaultContextResolverIo(), approvalState: () => "matches-approved" } };
}

function call(tools: ReturnType<typeof buildTools>, name: string, args: Record<string, unknown>): { isError: boolean; text: string } {
  const response: any = handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, tools);
  return { isError: response.result.isError, text: response.result.content[0].text };
}

describe("MCP knowledge server", () => {
  it("negotiates the protocol and lists exactly three read-only tools", () => {
    const tools = buildTools(source());
    const init: any = handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, tools);
    expect(init.result.protocolVersion).toBe("2025-03-26");
    expect(init.result.capabilities).toEqual({ tools: {} });
    expect(handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, tools)).toBeUndefined();
    const list: any = handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, tools);
    expect(list.result.tools.map((tool: any) => tool.name)).toEqual(["knowledge_index", "knowledge_resolve", "knowledge_read"]);
    expect(list.result.tools.every((tool: any) => tool.annotations.readOnlyHint === true)).toBe(true);
    expect((handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/write" }, tools) as any).error.code).toBe(-32601);
    expect((handleMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "run_shell", arguments: {} } }, tools) as any).error.code).toBe(-32602);
  });

  it("serves knowledge_index, knowledge_resolve and knowledge_read", () => {
    const tools = buildTools(source());
    const index = JSON.parse(call(tools, "knowledge_index", {}).text);
    expect(index.documents[0]).toMatchObject({ id: "refunds", path: "business/refunds.md", last_validated_commit: "abc" });
    const resolved = JSON.parse(call(tools, "knowledge_resolve", { paths: ["src/payments/a.ts"] }).text);
    expect(resolved.documents[0].reasons).toEqual(["path:src/payments/**"]);
    expect(resolved.documents[0].sections.every((section: any) => section.text === undefined)).toBe(true);
    const withText = JSON.parse(call(tools, "knowledge_resolve", { topics: ["rules"], with_sections: true }).text);
    expect(withText.documents).toEqual([]); // "rules" is not a document trigger
    const read = JSON.parse(call(tools, "knowledge_read", { doc: "refunds", section: "rules" }).text);
    expect(read.content).toBe("## Rules\nRule text.");
  });

  it("reports tool failures as errors and enforces the path jail through MCP", () => {
    const tools = buildTools(source());
    for (const doc of ["../secret.md", "/etc/passwd", "business/../../secret.md"]) {
      const result = call(tools, "knowledge_read", { doc });
      expect(result.isError).toBe(true);
      expect(result.text).not.toContain("SECRET");
    }
    expect(call(tools, "knowledge_resolve", {}).isError).toBe(true);
    expect(call(tools, "knowledge_resolve", { paths: "src/a.ts" }).isError).toBe(true);
    expect(call(tools, "knowledge_read", { doc: 5 }).isError).toBe(true);
  });

  it("passes min_trust through knowledge_resolve and validates it", () => {
    const tools = buildTools(source());
    const result = JSON.parse(call(tools, "knowledge_resolve", { topics: ["refunds"], min_trust: "approved" }).text);
    expect(result.min_trust).toBe("approved");
    expect(result.approval.state).toBe("matches-approved");
    expect(call(tools, "knowledge_resolve", { topics: ["refunds"], min_trust: "high" }).isError).toBe(true);
  });

  it("rejects non-string tool names and bounds the serialized response", () => {
    const tools = buildTools(source());
    expect((handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: { toString: 1 } } }, tools) as any).error.code).toBe(-32602);
    const huge: any = { name: "x", description: "", inputSchema: {}, call: () => ({ text: '"\\'.repeat(MCP_MAX_RESPONSE_BYTES) }) };
    const response: any = handleMessage({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "x" } }, [huge]);
    expect(response.error.code).toBe(-32603);
    expect(response.id).toBe(9);
  });

  it("speaks newline-delimited JSON-RPC over a stream and rejects malformed and oversized lines", async () => {
    const input = new PassThrough();
    const written: string[] = [];
    const done = serveMcp(source(), input, { write: (chunk: string) => { written.push(chunk); } });
    input.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
    input.write("not json\n");
    input.write(`${"x".repeat(MCP_MAX_REQUEST_BYTES + 10)}\n`);
    input.write('{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n');
    input.end();
    await done;
    const responses = written.join("").trim().split("\n").map((line) => JSON.parse(line));
    expect(responses[0]).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
    expect(responses[1].error.code).toBe(-32700);
    expect(responses[2].error.message).toBe("Request too large");
    expect(responses[3].result.tools).toHaveLength(3);
  });
});
