import { CliError } from "../types/index.js";
import { KNOWLEDGE_QUERY_LIMITS, loadKnowledgeStore, readKnowledge, resolveKnowledge, summarizeKnowledgeIndex, type KnowledgeSource } from "../knowledge/query.js";

/**
 * Minimal, read-only MCP server over stdio (newline-delimited JSON-RPC 2.0).
 *
 * Why not the official SDK: it pulls in a large transitive tree (schema, HTTP and auth stacks)
 * into a CLI that has two runtime dependencies, and this server needs only initialize, ping,
 * tools/list and tools/call. Hand-rolling it keeps the surface auditable: no network code, no
 * shell, no write tools, and every limit is visible in this file.
 */

export const MCP_MAX_REQUEST_BYTES = 256 * 1024;
export const MCP_MAX_RESPONSE_BYTES = 512 * 1024;
const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Json = Record<string, unknown>;
interface Tool { name: string; description: string; inputSchema: Json; call(args: Json): unknown }

const stringList = (description: string): Json => ({ type: "array", items: { type: "string", maxLength: KNOWLEDGE_QUERY_LIMITS.maxArgumentChars }, description });

function asStrings(value: unknown, name: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) throw new CliError(`"${name}" must be an array of strings.`);
  return value as string[];
}

function minTrust(value: unknown): "approved" | "draft" | "any" | undefined {
  if (value === undefined) return undefined;
  if (value === "approved" || value === "draft" || value === "any") return value;
  throw new CliError('"min_trust" must be "approved", "draft" or "any".');
}

export function buildTools(source: KnowledgeSource): Tool[] {
  // Loaded per call so edits and approvals are always current; the store only reads.
  const store = () => loadKnowledgeStore(source);
  return [
    {
      name: "knowledge_index",
      description: "Read-only summary of the repository knowledge index: per document id, path, status, trust, classification, last_validated_commit and triggers. Frontmatter only; no bodies.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      call: () => summarizeKnowledgeIndex(store()),
    },
    {
      name: "knowledge_resolve",
      description: "Deterministic match of changed file paths and topics against knowledge path/topic triggers. Returns documents with match reasons and matching section ids; section text only when with_sections is true.",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { paths: stringList("Repository-relative changed file paths."), topics: stringList("Topics to match against topic triggers."), with_sections: { type: "boolean", description: "Include the text of matching sections." }, min_trust: { type: "string", enum: ["approved", "draft", "any"], description: "Lowest trust to return (default any). Use approved to push only human-approved knowledge." } },
      },
      call: (args) => resolveKnowledge(store(), { paths: asStrings(args.paths, "paths"), topics: asStrings(args.topics, "topics"), withSections: args.with_sections === true, minTrust: minTrust(args.min_trust) }),
    },
    {
      name: "knowledge_read",
      description: "Read one knowledge document (by id or knowledge-relative path): frontmatter plus the whole body or one section by its slug id. Output is size-limited.",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["doc"],
        properties: { doc: { type: "string", maxLength: KNOWLEDGE_QUERY_LIMITS.maxArgumentChars, description: "Document id or path relative to the knowledge root." }, section: { type: "string", description: "Section id (heading slug)." } },
      },
      call: (args) => {
        if (typeof args.doc !== "string") throw new CliError('"doc" must be a string.');
        if (args.section !== undefined && typeof args.section !== "string") throw new CliError('"section" must be a string.');
        return readKnowledge(store(), args.doc, args.section as string | undefined);
      },
    },
  ];
}

const rpcError = (id: unknown, code: number, message: string): Json => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Handles one parsed JSON-RPC message; returns the response, or undefined for notifications. The serialized line is bounded. */
export function handleMessage(message: unknown, tools: Tool[]): Json | undefined {
  const response = dispatch(message, tools);
  if (response && Buffer.byteLength(JSON.stringify(response), "utf8") > MCP_MAX_RESPONSE_BYTES) {
    return rpcError(response.id, -32603, `Response exceeds the ${MCP_MAX_RESPONSE_BYTES} byte limit; narrow the request.`);
  }
  return response;
}

function dispatch(message: unknown, tools: Tool[]): Json | undefined {
  if (!message || typeof message !== "object" || Array.isArray(message)) return rpcError(null, -32600, "Invalid Request");
  const request = message as Json;
  const hasId = Object.hasOwn(request, "id");
  const id = request.id;
  const method = request.method;
  if (request.jsonrpc !== "2.0" || typeof method !== "string") return hasId ? rpcError(id, -32600, "Invalid Request") : undefined;
  if (!hasId) return undefined; // notifications (e.g. notifications/initialized) get no response
  const params = (request.params && typeof request.params === "object" && !Array.isArray(request.params) ? request.params : {}) as Json;
  switch (method) {
    case "initialize": {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return { jsonrpc: "2.0", id, result: {
        protocolVersion: SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "poimen-knowledge", version: "1" },
        instructions: "Read-only Poimen knowledge. Use knowledge_resolve to find sections for changed paths, knowledge_read to pull one section.",
      } };
    }
    case "ping": return { jsonrpc: "2.0", id, result: {} };
    case "tools/list": return { jsonrpc: "2.0", id, result: { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } })) } };
    case "tools/call": {
      if (typeof params.name !== "string") return rpcError(id, -32602, "Invalid params: tool name must be a string");
      const tool = tools.find((candidate) => candidate.name === params.name);
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${params.name.slice(0, 100)}`);
      const args = (params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {}) as Json;
      try {
        const text = JSON.stringify(tool.call(args));
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], isError: false } };
      } catch (error) {
        // Tool failures are results, not protocol errors, so the model can read and adjust.
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true } };
      }
    }
    default: return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

/** Serves stdin/stdout until stdin closes. Messages are single lines; oversized lines are rejected. */
export function serveMcp(source: KnowledgeSource, input: NodeJS.ReadableStream, output: { write(chunk: string): unknown }): Promise<void> {
  const tools = buildTools(source);
  return new Promise((resolve) => {
    let pending = "";
    let discarding = false;
    const send = (response: Json | undefined) => { if (response) output.write(`${JSON.stringify(response)}\n`); };
    const handleLine = (line: string) => {
      if (!line.trim()) return;
      let parsed: unknown;
      try { parsed = JSON.parse(line); } catch { return send(rpcError(null, -32700, "Parse error")); }
      send(handleMessage(parsed, tools));
    };
    input.setEncoding?.("utf8");
    input.on("data", (chunk: string | Buffer) => {
      pending += chunk.toString();
      let newline: number;
      while ((newline = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        if (discarding) { discarding = false; continue; }
        if (Buffer.byteLength(line, "utf8") > MCP_MAX_REQUEST_BYTES) { send(rpcError(null, -32600, "Request too large")); continue; }
        handleLine(line);
      }
      if (pending.length > MCP_MAX_REQUEST_BYTES) { pending = ""; discarding = true; send(rpcError(null, -32600, "Request too large")); }
    });
    input.on("end", () => { if (pending.trim() && !discarding) handleLine(pending); resolve(); });
  });
}
