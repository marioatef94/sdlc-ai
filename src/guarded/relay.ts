import { isDeepStrictEqual } from "node:util";
import { request } from "node:https";
import type { Client } from "./local.js";

export const variables: Record<Client, string> = {
  codex: "OPENAI_API_KEY", "claude-code": "ANTHROPIC_API_KEY", "gemini-cli": "GEMINI_API_KEY",
};

export function providerRoute(client: Client, route: string): URL {
  if (client === "codex" && route === "/v1/responses") return new URL("https://api.openai.com/v1/responses");
  if (client === "claude-code" && ["/v1/messages", "/v1/messages/count_tokens"].includes(route)) {
    return new URL("https://api.anthropic.com" + route);
  }
  if (client === "gemini-cli" && /^\/v1(?:beta)?\/models\/[a-zA-Z0-9._-]+:(?:streamGenerateContent|generateContent|countTokens)$/.test(route)) {
    return new URL("https://generativelanguage.googleapis.com" + route + (route.endsWith(":streamGenerateContent") ? "?alt=sse" : ""));
  }
  throw new Error("Unsupported agent endpoint.");
}

// Treat the client as untrusted even though its network namespace is empty.
// A provider can itself resolve files, run tools or contact a remote server.
// Admit only the text and local-function protocol used by the guest clients.
type Fields = Record<string, unknown>;
function refuse(): never { throw new Error("Unsupported model request. Use self-contained text and local functions."); }
function fields(value: unknown, allowed: string): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)) refuse();
  const names = allowed.split(" ");
  if (Object.keys(value).some(key => !names.includes(key))) refuse();
  return value as Fields;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) refuse();
  return value;
}
function scalarOptions(value: unknown, allowed: string) {
  if (value !== undefined && Object.values(fields(value, allowed)).some(v => v !== null && typeof v === "object")) refuse();
}
function schema(value: unknown, depth = 0) {
  if (!value || typeof value !== "object") return;
  if (depth > 64) refuse();
  for (const [key, child] of Object.entries(value)) {
    if (["$ref", "$dynamicRef", "$recursiveRef"].includes(key) && (typeof child !== "string" || !child.startsWith("#"))) refuse();
    schema(child, depth + 1);
  }
}
function textParts(value: unknown, types: string[]) {
  if (typeof value === "string") return;
  for (const part of list(value)) {
    const item = fields(part, "type text cache_control");
    if (!types.includes(String(item.type)) || typeof item.text !== "string") refuse();
    scalarOptions(item.cache_control, "type ttl");
  }
}

function codexFunction(tool: unknown) {
  const declaration = fields(tool, "type name description parameters strict");
  if (declaration.type !== "function" || typeof declaration.name !== "string") refuse();
  schema(declaration.parameters);
}
// Recent Codex clients declare their guest-side tools inline. The only custom
// grammar is the local functions.exec tool. Hosted tools remain disallowed.
function codexNamespace(tool: unknown, inline: boolean) {
  const namespace = fields(tool, "type name description tools");
  if (namespace.type !== "namespace" || typeof namespace.name !== "string") refuse();
  for (const child of list(namespace.tools)) {
    if (inline && namespace.name === "functions" && (child as Fields)?.type === "custom") {
      const declaration = fields(child, "type name description format");
      const format = fields(declaration.format, "type syntax definition");
      if (declaration.name !== "exec" || typeof declaration.description !== "string" ||
          format.type !== "grammar" || format.syntax !== "lark" || typeof format.definition !== "string") refuse();
    } else codexFunction(child);
  }
}
function codexItem(item: unknown) {
  const kind = (item as Fields)?.type;
  let value: Fields;
  if (kind === "message" || kind === undefined) {
    value = fields(item, "type id status role content phase");
    if (!["user", "developer", "system", "assistant"].includes(String(value.role))) refuse();
    textParts(value.content, ["input_text", "output_text"]);
  } else if (kind === "additional_tools") {
    value = fields(item, "type id role tools");
    if (value.role !== "developer") refuse();
    for (const tool of list(value.tools)) codexNamespace(tool, true);
  } else if (kind === "custom_tool_call") {
    value = fields(item, "type id status name namespace input call_id");
    if (value.namespace !== "functions" || value.name !== "exec" || typeof value.input !== "string") refuse();
  } else if (kind === "custom_tool_call_output") {
    value = fields(item, "type id status call_id output");
    textParts(value.output, ["input_text"]);
  } else if (kind === "function_call") {
    value = fields(item, "type id status name namespace arguments call_id");
    if (typeof value.arguments !== "string") refuse();
  } else if (kind === "function_call_output") {
    value = fields(item, "type id status call_id output");
    textParts(value.output, ["input_text"]);
  } else if (kind === "reasoning") {
    value = fields(item, "type id status encrypted_content summary");
    if (typeof value.encrypted_content !== "string") refuse();
    textParts(value.summary, ["summary_text"]);
  } else refuse();
  // Codex annotates inline items with IDs. Never resolve them against account storage.
  const { id, ...inline } = value;
  return inline;
}
function openai(payload: Fields) {
  const { client_metadata, prompt_cache_key, ...body } = fields(payload,
    "model instructions stream input tools tool_choice parallel_tool_calls reasoning store include prompt_cache_key client_metadata text max_output_tokens");
  if (body.instructions !== undefined && typeof body.instructions !== "string") refuse();
  if (body.include !== undefined && list(body.include).some(item => item !== "reasoning.encrypted_content")) refuse();
  if (body.tool_choice !== undefined && body.tool_choice !== "auto" && body.tool_choice !== "none") refuse();
  scalarOptions(body.reasoning, "effort summary context");
  const context = (body.reasoning as Fields | undefined)?.context;
  if (context !== undefined && context !== "all_turns") refuse();
  scalarOptions(body.text, "verbosity");
  for (const tool of list(body.tools ?? [])) {
    if ((tool as Fields)?.type === "namespace") {
      codexNamespace(tool, false);
    } else codexFunction(tool);
  }
  return { ...body, store: false, input: typeof body.input === "string" ? body.input : list(body.input).map(codexItem) };
}

function anthropic(payload: Fields) {
  const { metadata, context_management, ...body } = fields(payload,
    "model messages system tools metadata max_tokens thinking context_management output_config stream temperature top_p top_k stop_sequences tool_choice");
  if (body.system !== undefined) textParts(body.system, ["text"]);
  scalarOptions(body.thinking, "type display budget_tokens");
  scalarOptions(body.output_config, "effort");
  scalarOptions(body.tool_choice, "type name disable_parallel_tool_use");
  for (const tool of list(body.tools ?? [])) {
    const declaration = fields(tool, "name description input_schema cache_control type");
    if ((declaration.type !== undefined && declaration.type !== "custom") || typeof declaration.name !== "string") refuse();
    scalarOptions(declaration.cache_control, "type ttl");
    schema(declaration.input_schema);
  }
  for (const message of list(body.messages)) {
    const { content, output_config } = fields(message, "role content output_config");
    if (output_config !== undefined) {
      const { effort } = fields(output_config, "effort");
      if (typeof effort !== "string" || !["low", "medium", "high", "max"].includes(effort)) refuse();
    }
    if (typeof content === "string") continue;
    for (const block of list(content)) {
      const type = (block as Fields)?.type;
      if (type === "tool_result") {
        const result = fields(block, "type tool_use_id content is_error cache_control");
        textParts(result.content, ["text"]);
      } else if (type === "tool_use") fields(block, "type id name input cache_control");
      else if (type === "thinking") scalarOptions(block, "type thinking signature");
      else if (type === "redacted_thinking") scalarOptions(block, "type data");
      else textParts([block], ["text"]);
      scalarOptions((block as Fields).cache_control, "type ttl");
    }
  }
  return body;
}

// The pinned Gemini CLI uses this classifier before selecting a model.
// Match the entire inline schema so arbitrary references cannot be added.
const complexitySchema = {
  type: "OBJECT",
  properties: {
    complexity_reasoning: { type: "STRING", description: "Brief explanation for the score." },
    complexity_score: { type: "INTEGER", description: "Complexity score from 1-100." },
  },
  required: ["complexity_reasoning", "complexity_score"],
};

export function isGeminiRouting(route: string, payload: Fields) {
  const config = payload.generationConfig as Fields | undefined;
  return route === "/v1beta/models/gemini-3.5-flash-lite:generateContent" &&
    config?.responseMimeType === "application/json" && isDeepStrictEqual(config.responseJsonSchema, complexitySchema);
}

function gemini(route: string, payload: Fields) {
  const body = fields(payload, "contents systemInstruction tools generationConfig toolConfig");
  if (body.generationConfig !== undefined) {
    const { thinkingConfig, responseJsonSchema, ...settings } = fields(body.generationConfig,
      "temperature topP topK maxOutputTokens thinkingConfig responseMimeType responseJsonSchema candidateCount");
    if (responseJsonSchema !== undefined && !isGeminiRouting(route, body)) refuse();
    scalarOptions(thinkingConfig, "includeThoughts thinkingBudget thinkingLevel");
    if (settings.candidateCount !== undefined && settings.candidateCount !== 1) refuse();
    scalarOptions(settings, "temperature topP topK maxOutputTokens responseMimeType candidateCount");
  }
  if (body.toolConfig !== undefined) {
    const { functionCallingConfig } = fields(body.toolConfig, "functionCallingConfig");
    scalarOptions(functionCallingConfig, "mode");
  }
  for (const group of list(body.tools ?? [])) {
    for (const declaration of list(fields(group, "functionDeclarations").functionDeclarations)) {
      const item = fields(declaration, "name description parameters parametersJsonSchema");
      if (typeof item.name !== "string") refuse();
      schema(item.parameters);
      schema(item.parametersJsonSchema);
    }
  }
  for (const message of [...list(body.contents), ...(body.systemInstruction === undefined ? [] : [body.systemInstruction])]) {
    for (const part of list(fields(message, "role parts").parts)) {
      const item = fields(part, "text thought thoughtSignature functionCall functionResponse");
      if (item.functionCall !== undefined) fields(item.functionCall, "name id args");
      else if (item.functionResponse !== undefined) fields(item.functionResponse, "name id response");
      else if (typeof item.text !== "string") refuse();
    }
  }
  return body;
}

export function providerBody(client: Client, route: string, payload: Fields, selectedModel?: string): Fields {
  providerRoute(client, route);
  const model = client === "gemini-cli" ? route.split("/models/")[1]?.split(":")[0] : payload.model;
  if (typeof model !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(model) ||
      (selectedModel !== undefined && model !== selectedModel)) refuse();
  return client === "codex" ? openai(payload) : client === "claude-code" ? anthropic(payload) : gemini(route, payload);
}

type Response = { status?: number; mime?: string; data?: string; end?: true };

// The worker can request model calls, but cannot choose a host, forward headers,
// follow redirects or access a provider credential through the tool channel.
export function relay(client: Client, route: string, payload: Record<string, unknown>, secret: string,
  signal: AbortSignal, send: (response: Response) => void, selectedModel?: string): Promise<void> {
  const url = providerRoute(client, route);
  const body = JSON.stringify(providerBody(client, route, payload, selectedModel));
  const headers: Record<string, string> = { "content-type": "application/json", "content-length": String(Buffer.byteLength(body)) };
  if (client === "codex") {
    headers.authorization = "Bearer " + secret;
  } else if (client === "claude-code") {
    headers["x-api-key"] = secret;
    headers["anthropic-version"] = "2023-06-01";
  } else headers["x-goog-api-key"] = secret;
  return new Promise((resolve, reject) => {
    const req = request(url, { method: "POST", headers, signal, timeout: 120_000 }, res => {
      const mime = res.headers["content-type"]?.includes("text/event-stream") ? "text/event-stream" : "application/json";
      const status = res.statusCode ?? 502;
      if (status !== 200) {
        res.resume();
        send({ status, mime: "application/json", data: Buffer.from('{"error":{"message":"Provider rejected request"}}').toString("base64"), end: true });
        resolve();
        return;
      }
      send({ status, mime });
      let bytes = 0;
      res.on("data", chunk => {
        bytes += chunk.length;
        if (bytes > 16 * 1024 * 1024) { res.destroy(new Error("Model result too large.")); return; }
        send({ data: chunk.toString("base64") });
      });
      res.once("error", reject);
      res.once("end", () => { send({ end: true }); resolve(); });
    });
    req.once("timeout", () => req.destroy(new Error("Model request timed out.")));
    req.once("error", reject);
    req.end(body);
  });
}
