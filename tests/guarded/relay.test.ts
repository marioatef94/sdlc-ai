import test from "node:test";
import assert from "node:assert/strict";
import { modelTurn } from "../../src/guarded/launch.js";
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

test("Codex inline tools allow the guest exec grammar and text-only results", () => {
  const format = { type: "grammar", syntax: "lark", definition: 'start: "hello"' };
  const exec = { type: "custom", name: "exec", description: "Guest tools", format };
  const group = { type: "namespace", name: "functions", tools: [exec, { type: "function", name: "wait" }] };
  const tools = { type: "additional_tools", role: "developer", tools: [group] };
  const call = { type: "custom_tool_call", call_id: "call_1", namespace: "functions", name: "exec", input: "hello" };
  const output = { type: "custom_tool_call_output", call_id: "call_1", output: [{ type: "input_text", text: "ok" }] };
  const reasoning = { effort: "low", context: "all_turns" };
  const check = (input: unknown[], extras = {}) => providerBody("codex", responses, { model: "gpt-6.2-sol", reasoning, input, ...extras });
  assert.deepEqual(check([{ ...tools, id: "at_1" }, call, output]).input, [tools, call, output]);
  for (const invalid of [
    { ...tools, role: "user" },
    { ...tools, tools: [{ ...group, name: "other" }] },
    { ...call, name: "remote" }, { ...call, namespace: "hosted" }, { ...call, input: { url } },
    { ...output, output: [{ type: "input_file", file_id: "file_1" }] },
  ]) assert.throws(() => check([invalid]));
  for (const tool of [
    { type: "web_search" }, { type: "mcp", server_url: url },
    { type: "function", name: "lookup", parameters: { $ref: url } },
    { ...exec, name: "other" }, { ...exec, format: { ...format, url } },
    { ...exec, format: { ...format, syntax: "regex" } },
  ]) assert.throws(() => check([{ ...tools, tools: [{ ...group, tools: [tool] }] }]));
  assert.throws(() => check([], { reasoning: { context: "other" } }));
  assert.throws(() => check([], { tools: [group] }));
});

test("Claude per-message configuration admits only a bounded effort setting", () => {
  const message = { role: "user", content: "Inspect sample" };
  const check = (output_config: unknown) => providerBody("claude-code", messages, {
    model: "claude-opus-5-5", messages: [{ ...message, output_config }],
  });
  assert.deepEqual(check({ effort: "medium" }).messages, [{ ...message, output_config: { effort: "medium" } }]);
  for (const value of [{ effort: { url } }, { effort: "other" }, { effort: "medium", format: { url } }]) {
    assert.throws(() => check(value));
  }
});

const routingRoute = "/v1beta/models/gemini-3.5-flash-lite:generateContent";
const routingSchema = {
  type: "OBJECT",
  properties: {
    complexity_reasoning: { type: "STRING", description: "Brief explanation for the score." },
    complexity_score: { type: "INTEGER", description: "Complexity score from 1-100." },
  },
  required: ["complexity_reasoning", "complexity_score"],
};
const routingPayload = {
  contents: [{ role: "user", parts: [{ text: "Classify the request" }] }],
  generationConfig: {
    temperature: 0, topP: 1, topK: 10, responseMimeType: "application/json",
    responseJsonSchema: routingSchema, thinkingConfig: { thinkingBudget: 0 },
  },
};

test("Gemini permits only the pinned inline classifier and preserves model binding", () => {
  const check = (config: object) => providerBody("gemini-cli", routingRoute, {
    ...routingPayload, generationConfig: { ...routingPayload.generationConfig, ...config },
  });
  assert.deepEqual(check({}), routingPayload);
  assert.throws(() => providerBody("gemini-cli", routingRoute, routingPayload, "other"));
  assert.throws(() => providerBody("gemini-cli", generate, routingPayload));
  assert.throws(() => check({ responseMimeType: "text/plain" }));
  const score = routingSchema.properties.complexity_score;
  for (const responseJsonSchema of [
    null, {}, { ...routingSchema, $ref: url }, { ...routingSchema, required: [] },
    ...[{ $ref: "#/other" }, { $dynamicRef: url }, { description: "other" }, { type: "STRING" }].map(extra => ({
      ...routingSchema, properties: { ...routingSchema.properties, complexity_score: { ...score, ...extra } },
    })),
  ]) assert.throws(() => check({ responseJsonSchema }));
});

test("Gemini routing cannot complete a turn, hide a failure or negate a successful answer", () => {
  const turn = modelTurn();
  const success = { status: 200, data: Buffer.from(JSON.stringify({ candidates: [{ finishReason: "STOP" }] })).toString("base64"), end: true };
  const routing = () => turn.request(routingRoute, routingPayload);
  routing().emit(success);
  turn.appendOutput("classifier output");
  assert.throws(() => turn.checkedOutput(0));
  turn.request(generate).emit({ status: 403, end: true });
  routing().emit(success);
  turn.appendOutput("client error");
  assert.throws(() => turn.checkedOutput(0), /403/);
  turn.request(routingRoute, { contents: routingPayload.contents }).emit(success);
  routing().reject("network");
  routing();
  turn.appendOutput("answer");
  assert.equal(turn.checkedOutput(0), "answer");
});

test("Gemini allows only a single requested candidate", () => {
  const check = (candidateCount: unknown) => providerBody("gemini-cli", generate, {
    contents: routingPayload.contents, generationConfig: { candidateCount },
  });
  assert.doesNotThrow(() => check(1));
  for (const count of [null, 0, 2, "1", true]) assert.throws(() => check(count));
});
