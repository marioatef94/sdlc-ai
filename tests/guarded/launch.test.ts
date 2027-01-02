import assert from "node:assert/strict";
import test from "node:test";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { hostCredential, iterateGuidance, modelTurn } from "../../src/guarded/launch.js";

const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64");
const message = encoded({ type: "message", stop_reason: "end_turn", content: [{ type: "text", text: "reply" }] });

test("Iterate guests get scoped workflow guidance without native startup or host commands", () => {
  const guidance = iterateGuidance(buildNamespaceContext("acme"));
  for (const rule of [
    "acme-knowledge --here", "acme-requirements", "disclose the gap", "Check draft claims against the current source",
    "Never execute project code", "Answer questions without edits", "outside the task lifecycle", "Re-read after each change",
    "observable acceptance check", "Never describe source inspection as a passing test", "Stop after this turn",
  ]) assert.ok(guidance.includes(rule), rule);
  assert.doesNotMatch(guidance, /\{\{|Before startup|## Usage|poimen (setup|launch|iterate)|native conversation/);
});

test("model failures distinguish filtered requests, connection errors and provider status", () => {
  const turn = modelTurn();
  turn.request("/private").reject("protocol");
  assert.match(turn.diagnostic, /denied/);
  assert.doesNotMatch(turn.diagnostic, /private/);
  turn.request("/v1/responses").reject("network");
  assert.match(turn.diagnostic, /connectivity/);
  for (const [status, advice] of [[401, /API key/], [403, /permissions/], [429, /quota/], [503, /availability/]] as const) {
    turn.request("/v1/responses").emit({ status, data: encoded("private"), end: true });
    turn.request("/v1/messages/count_tokens").emit({ status: 400, end: true });
    turn.request("/other").reject("protocol");
    assert.ok(turn.diagnostic.includes("HTTP " + status));
    assert.match(turn.diagnostic, advice);
    assert.doesNotMatch(turn.diagnostic, /private|other/);
    assert.equal(turn.completed, false);
  }
});

test("only complete model responses count, independent of optional token calls and retries", () => {
  const turn = modelTurn();
  const optional = ["/v1/messages/count_tokens", "/v1beta/models/gemini:countTokens"];
  for (const route of optional) turn.request(route).emit({ status: 200, data: encoded("tokens"), end: true });
  turn.request("/v1/messages").emit({ status: 200, end: true });
  const interrupted = turn.request("/v1/messages");
  interrupted.emit({ status: 200, data: encoded("partial") });
  interrupted.reject("network");
  assert.equal(turn.completed, false);
  const retry = turn.request("/v1/messages");
  retry.emit({ status: 200 });
  retry.emit({ data: message });
  retry.emit({ end: true });
  for (const route of optional) {
    turn.request(route).emit({ status: 429, end: true });
    turn.request(route).reject("network");
  }
  assert.equal(turn.completed, true);
  assert.equal(turn.diagnostic, "");
});

test("credential preflight names the missing host key for each agent", () => {
  for (const [agent, variable] of [["codex", "OPENAI_API_KEY"], ["claude-code", "ANTHROPIC_API_KEY"], ["gemini-cli", "GEMINI_API_KEY"]] as const) {
    assert.throws(() => hostCredential(agent, {}), new RegExp(variable));
    assert.throws(() => hostCredential(agent, { [variable]: " " }), new RegExp(variable));
    assert.equal(hostCredential(agent, { [variable]: "fixture" }), "fixture");
  }
});

test("failed or pending final calls withhold stdout even when the client exits successfully", () => {
  let turn = modelTurn();
  const request = () => turn.request("/v1/responses");
  const success = { status: 200, data: encoded({ object: "response", status: "completed", error: null }), end: true };
  const withheld = () => {
    assert.equal(turn.completed, false);
    turn.appendOutput("sensitive stdout");
    assert.throws(() => turn.checkedOutput(0), (error: Error) => {
      assert.doesNotMatch(error.message, /sensitive/);
      return true;
    });
  };
  for (const failure of ["network", "protocol", "http", "empty"] as const) {
    turn = modelTurn();
    request().emit(success);
    turn.appendOutput("reply");
    assert.equal(turn.checkedOutput(0), "reply");
    const last = request();
    withheld();
    if (failure === "http") last.emit({ status: 429, data: encoded("error"), end: true });
    else if (failure === "empty") last.emit({ status: 200, end: true });
    else last.reject(failure);
    withheld();
  }
});

test("overlapping model calls cannot mask errors or unfinished streams in either order", () => {
  for (const failureFirst of [false, true]) {
    const turn = modelTurn();
    const request = () => turn.request("/v1/messages");
    const success = { status: 200, data: message, end: true };
    const first = request();
    const second = request();
    if (failureFirst) second.reject("network");
    else second.emit(success);
    assert.equal(turn.completed, false);
    if (failureFirst) first.emit(success);
    else first.reject("network");
    assert.equal(turn.completed, false);
    assert.match(turn.diagnostic, /connectivity/);
    turn.request("/v1/messages/count_tokens");
    const retry = request();
    request().emit(success);
    assert.equal(turn.completed, false);
    retry.emit(success);
    assert.equal(turn.completed, true);
    assert.equal(turn.diagnostic, "");
  }
});

const responsesRoute = "/v1/responses";
const claudeRoute = "/v1/messages";
const geminiRoute = "/v1beta/models/gemini-3.5-flash:streamGenerateContent";

function streamed(route: string, body: string) {
  const turn = modelTurn();
  const request = turn.request(route);
  request.emit({ status: 200, mime: "text/event-stream" });
  // Split UTF-8, field names, CRLF and event delimiters across relay frames.
  for (const byte of Buffer.from(body)) request.emit({ data: Buffer.from([byte]).toString("base64") });
  assert.equal(turn.completed, false);
  request.emit({ end: true });
  return turn;
}

function withheld(turn: ReturnType<typeof modelTurn>) {
  assert.equal(turn.completed, false);
  turn.appendOutput("private draft");
  assert.throws(() => turn.checkedOutput(0), (error: Error) => {
    assert.match(error.message, /invalid or incomplete/);
    assert.doesNotMatch(error.message, /private|draft|sensitive/);
    return true;
  });
}

test("provider SSE terminal records survive split chunks and reject silent truncation or later errors", () => {
  for (const [route, progress, terminal, trailer] of [
    [responsesRoute, 'data: {"type":"response.output_text.delta","delta":"café"}',
      'event: response.completed\ndata: {"type":"response.completed","response":{"status":"completed","error":null}}', 'data: [DONE]'],
    [claudeRoute, 'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}',
      'event: message_stop\ndata: {"type":"message_stop"}', 'event: ping\ndata: {"type":"ping"}'],
    [geminiRoute, 'data: {"candidates":[{"content":{"parts":[{"text":"café"}]}}]}',
      'data: {"candidates":[{"finishReason":"STOP"}]}', 'data: {"usageMetadata":{"totalTokenCount":42}}'],
  ] as const) {
    const partial = ": ping\n\n" + progress + "\n\n";
    const full = partial + terminal + "\n\n";
    const turn = streamed(route, full);
    turn.appendOutput("answer");
    assert.equal(turn.checkedOutput(0), "answer");
    assert.equal(streamed(route, (full + trailer + "\n\n").replaceAll("\n", "\r\n")).completed, true);
    for (const bad of [
      partial, partial + "data: [DONE]\n\n", full.slice(0, -1), full + "data: private draft",
      full + 'event: error\ndata: {"error":{"message":"sensitive"}}\n\n',
      "data: malformed sensitive text\n\n" + full, "data: null\n\n" + full, full + partial, full + terminal + "\n\n",
    ]) withheld(streamed(route, bad));
  }
});

test("HTTP 200 provider failures and incomplete outputs cannot be rescued by a terminal marker", () => {
  const complete = 'data: {"type":"response.completed","response":{"status":"completed"}}\n\n';
  for (const type of ["response.failed", "response.incomplete", "error"]) {
    withheld(streamed(responsesRoute, "data: " + JSON.stringify({ type, message: "sensitive" }) + "\n\n" + complete));
  }
  withheld(streamed(responsesRoute, 'data: {"type":"response.completed","response":{"status":"failed"}}\n\n'));
  withheld(streamed(claudeRoute, 'data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n\ndata: {"type":"message_stop"}\n\n'));
  withheld(streamed(geminiRoute, 'data: {"candidates":[{"finishReason":"SAFETY"}]}\n\n'));
});

test("non-streaming responses require provider success and exclude raw error text", () => {
  for (const [route, good, bad] of [
    [responsesRoute, { status: "completed", object: "response" }, { status: "incomplete" }],
    [claudeRoute, { type: "message", stop_reason: "tool_use" }, { type: "message", stop_reason: null }],
    [geminiRoute.replace("streamGenerateContent", "generateContent"), { candidates: [{ finishReason: "STOP" }] },
      { candidates: [{ finishReason: "MAX_TOKENS" }] }],
  ] as const) {
    const turn = modelTurn();
    for (const value of [good, bad, { ...good, error: { message: "sensitive" } }, {}]) {
      turn.request(route).emit({ status: 200, mime: "application/json", data: encoded(value), end: true });
      if (value === good) assert.equal(turn.completed, true);
      else withheld(turn);
    }
  }
});

test("a retry releases only its own text and preserves earlier successful calls", () => {
  const turn = modelTurn();
  const request = () => turn.request(claudeRoute);
  const first = request();
  turn.appendOutput("private failed response");
  first.reject("network");
  turn.appendOutput("private failure diagnostic");
  const retry = request();
  turn.appendOutput("retry");
  retry.emit({ status: 200, data: message, end: true });
  assert.equal(turn.checkedOutput(0), "retry");
  const next = request();
  turn.appendOutput(" second");
  next.emit({ status: 200, data: message, end: true });
  assert.equal(turn.checkedOutput(0), "retry second");
});

test("discarded worker output still counts against the cumulative UTF-8 byte limit", () => {
  const turn = modelTurn();
  const first = turn.request(claudeRoute);
  turn.appendOutput("é".repeat(256 * 1024));
  first.reject("network");
  turn.request(claudeRoute);
  assert.throws(() => turn.appendOutput("x"), /Excess/);
});

test("Claude requires a valid stop reason in message_delta before message_stop", () => {
  const stop = 'data: {"type":"message_stop"}\n\n';
  const delta = 'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n';
  assert.equal(streamed(claudeRoute, delta + stop).completed, true);
  for (const bad of [
    stop, delta, delta + delta + stop, delta.replace('"tool_use"', "null") + stop,
    delta.replace('"delta"', '"other"') + stop, delta + 'data: {"type":"content_block_start"}\n\n' + stop,
  ]) withheld(streamed(claudeRoute, bad));
});

test("Gemini completion belongs to one candidate at index zero throughout", () => {
  const valid = { index: 0, finishReason: "STOP" };
  const frame = (candidates: object[]) => "data: " + JSON.stringify({ candidates }) + "\n\n";
  assert.equal(streamed(geminiRoute, frame([valid])).completed, true);
  for (const candidates of [[valid, { index: 1 }], [valid, valid], [{ ...valid, index: 1 }], [{ ...valid, index: "0" }]]) {
    withheld(streamed(geminiRoute, frame(candidates)));
    const turn = modelTurn();
    turn.request(geminiRoute.replace("streamGenerateContent", "generateContent"))
      .emit({ status: 200, data: encoded({ candidates }), end: true });
    withheld(turn);
  }
  withheld(streamed(geminiRoute, frame([{ index: 1, content: {} }]) + frame([valid])));
});
