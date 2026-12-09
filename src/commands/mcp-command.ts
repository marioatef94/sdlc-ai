import { loadKnowledgeStore, resolveKnowledgeSource } from "../knowledge/query.js";
import { serveMcp } from "../mcp/server.js";

/** `poimen mcp`: read-only knowledge MCP server on stdio. Stdout carries protocol messages only. */
export async function runMcpCommand(cwd: string, options: { repo?: string }): Promise<number> {
  const source = resolveKnowledgeSource(cwd, options.repo);
  loadKnowledgeStore(source); // fail fast with a clear error when there is no usable index
  await serveMcp(source, process.stdin, process.stdout);
  return 0;
}
