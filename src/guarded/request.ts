// Standalone guest-only client. The CLI and MCP transports call exactly the
// same session endpoint, with no host paths, project configuration or keys.
import { createInterface } from "node:readline";

const [, , relay, transport] = process.argv;
if (!relay || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(relay) || !["mcp", "cli"].includes(transport ?? "")) {
  process.exit(1);
}
const strings = { type: "array", items: { type: "string" } };
const tool = {
  name: "poimen_session",
  description: "Index scoped paths, read paths with policy and a fresh receipt, or propose complete replacement files using that receipt. Null content proposes deletion. Proposals remain private drafts.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["action"],
    properties: {
      action: { type: "string", enum: ["index", "read", "propose"] },
      paths: strings, receipt: { type: "string" }, label: { type: "string" },
      changes: { type: "array", items: {
        type: "object", additionalProperties: false, required: ["path", "content"],
        properties: { path: { type: "string" }, content: { anyOf: [{ type: "string" }, { type: "null" }] }, dependsOn: strings },
      } },
    },
  },
};
const output = (value: unknown) => process.stdout.write(JSON.stringify(value) + "\n");
async function call(body: unknown): Promise<{ result?: unknown; error?: string }> {
  if (!body || typeof body !== "object" || !("action" in body) ||
      !["index", "read", "propose"].includes(String(body.action))) return { error: "Invalid session action." };
  try {
    const response = await fetch(relay + "/poimen", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(30_000),
    });
    const data = await response.json() as { result?: unknown; error?: string };
    if (data && typeof data.error === "string") return { error: data.error };
    if (response.ok && data && Object.hasOwn(data, "result")) return { result: data.result };
  } catch { /* generic failure below */ }
  return { error: "Session request failed." };
}

async function handle(line: string) {
  let message;
  try { message = JSON.parse(line); }
  catch { output({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON" } }); return; }
  if (message?.id === undefined) return;
  const frame = { jsonrpc: "2.0", id: message.id };
  if (message.method === "initialize") {
    const version = message.params?.protocolVersion;
    const protocolVersion = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"].includes(version) ? version : "2025-11-25";
    output({ ...frame, result: { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "poimen", version: "1.0.0" } } });
  } else if (message.method === "ping") output({ ...frame, result: {} });
  else if (message.method === "tools/list") output({ ...frame, result: { tools: [tool] } });
  else if (message.method === "tools/call" && message.params?.name === tool.name) {
    const data = await call(message.params.arguments);
    output({ ...frame, result: { isError: data.error !== undefined, content: [{ type: "text", text: JSON.stringify(data) }] } });
  } else {
    output({ ...frame, error: { code: -32601, message: "Unsupported session operation" } });
  }
}

if (transport === "mcp") {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) await handle(line);
} else {
  try {
    const [action, ...args] = process.argv.slice(4);
    let text = "";
    process.stdin.setEncoding("utf8");
    if (!action) for await (const chunk of process.stdin) {
      text += chunk;
      if (text.length > 5 * 1024 * 1024) throw new Error();
    }
    const data = await call(!action ? JSON.parse(text)
      : action === "index" && !args.length ? { action }
      : action === "read" && args.length ? { action, paths: args }
      : action === "propose" && args.length === 3 ? { action, receipt: args[0], changes: [{ path: args[1], content: args[2] }] }
      : undefined);
    output(data);
    if (data.error !== undefined) process.exitCode = 1;
  } catch { output({ error: "Invalid session input." }); process.exitCode = 1; }
}
