import test from "node:test";
import assert from "node:assert/strict";
import { providerBody } from "../../src/guarded/relay.js";

const responses = "/v1/responses";
const messages = "/v1/messages";
const generate = "/v1beta/models/gemini-2.5-flash:streamGenerateContent";
const url = "https://example.invalid";
const local = { name: "session", description: "Inspect the private draft" };

test("Codex relay accepts inline messages and local functions, removes IDs, and disables storage", () => {
  const fn = { ...local, type: "function", parameters: { type: "object" } };
  const message = { type: "message", role: "user", content: [{ type: "input_text", text: "read" }] };
  const payload = { model: "gpt-5.4", store: true, input: [{ id: "msg_1", ...message }], tools: [{ type: "namespace", name: "poimen", tools: [fn] }] };
  const check = (extras: object) => providerBody("codex", responses, { ...payload, ...extras }, payload.model);
  assert.deepEqual(check({}), { ...payload, input: [message], store: false });
  for (const invalid of [
    { model: "other" }, { prompt: { id: "pmpt_1" } }, { previous_response_id: "resp_1" }, { conversation: "conv_1" },
    { input: [{ type: "item_reference", id: "msg_1" }] },
    { input: [{ ...message, content: [{ type: "input_image", image_url: url }] }] },
    { input: [{ type: "function_call_output", output: [{ type: "input_file", file_id: "file_1" }] }] },
    { tools: [{ type: "web_search" }] }, { tools: [{ type: "mcp", server_url: url }] },
    { tools: [{ ...payload.tools[0], tools: [{ type: "file_search" }] }] },
    { tools: [{ ...fn, parameters: { $ref: url } }] },
  ]) assert.throws(() => check(invalid));
});

test("Claude relay restricts both message routes to local tool use and inline text", () => {
  const payload = { model: "claude-sonnet-4-6", messages: [{ role: "user", content: "hello" }],
    tools: [{ ...local, input_schema: { type: "object" } }] };
  for (const route of [messages, messages + "/count_tokens"]) {
    const check = (extras: object) => providerBody("claude-code", route, { ...payload, ...extras }, payload.model);
    assert.deepEqual(check({}), payload);
    for (const invalid of [
      { model: "other" }, { mcp_servers: [{ url }] }, { container: "container-id" },
      { tools: [{ type: "web_search_20250305", name: "web_search" }] },
      { tools: [{ type: "code_execution_20250522", name: "code_execution" }] },
      { messages: [{ role: "user", content: [{ type: "image", source: { type: "url", url } }] }] },
      { messages: [{ role: "user", content: [{ type: "tool_result", content: [{ type: "document", source: { type: "file", file_id: "file" } }] }] }] },
    ]) assert.throws(() => check(invalid));
  }
});

test("Gemini relay binds the model in the route and rejects resource lookups and provider tools", () => {
  const payload = { contents: [{ role: "user", parts: [{ text: "hello" }] }], tools: [{ functionDeclarations: [local] }] };
  const check = (extras: object) => providerBody("gemini-cli", generate, { ...payload, ...extras }, "gemini-2.5-flash");
  assert.deepEqual(check({}), payload);
  assert.throws(() => providerBody("gemini-cli", generate, payload, "other"));
  for (const invalid of [
    { cachedContent: "cachedContents/123" }, { tools: [{ googleSearch: {} }] }, { tools: [{ codeExecution: {} }] },
    { tools: [{ ...payload.tools[0], urlContext: {} }] },
    { contents: [{ parts: [{ fileData: { fileUri: url } }] }] },
    { contents: [{ parts: [{ functionResponse: { name: "session", parts: [{ fileData: { fileUri: url } }] } }] }] },
    { systemInstruction: { parts: [{ file_data: { file_uri: url } }] } },
  ]) assert.throws(() => check(invalid));
});
