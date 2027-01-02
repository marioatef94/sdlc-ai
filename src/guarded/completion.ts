// A clean HTTP EOF can still be a failed model call. Validate the provider's
// terminal record on the host, independently of the guest's exit status.
type RecordValue = Record<string, unknown>;
function record(value: unknown): value is RecordValue {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function terminal(route: string, value: unknown, stream: boolean, event: string) {
  if (!record(value) || value.error != null || (event && event !== "message" && event !== value.type)) return "invalid";
  if (route === "/v1/responses") {
    if (!stream) return value.type === undefined && value.status === "completed" &&
      value.incomplete_details == null ? "complete" : "invalid";
    const response = value.response;
    if (response !== undefined && (!record(response) || response.error != null || response.incomplete_details != null ||
      response.status === "failed" || response.status === "incomplete" || response.status === "cancelled")) return "invalid";
    if (value.type === "response.completed") {
      return record(response) && response.status === "completed" ? "complete" : "invalid";
    }
    if (typeof value.type !== "string" || !value.type.startsWith("response.") ||
      ["response.failed", "response.incomplete", "response.error", "response.cancelled"].includes(value.type)) return "invalid";
    return "progress";
  }
  if (route === "/v1/messages") {
    const reason = stream ? (record(value.delta) ? value.delta.stop_reason : undefined) : value.stop_reason;
    if (reason != null && (typeof reason !== "string" || !["end_turn", "tool_use", "stop_sequence"].includes(reason))) return "invalid";
    if (!stream) return value.type === "message" && reason != null ? "complete" : "invalid";
    if (value.type === "message_delta") return reason != null ? "stop_reason" : "invalid";
    if (value.type === "message_stop") return "complete";
    if (value.type === "ping") return Object.keys(value).length === 1 ? "metadata" : "invalid";
    return typeof value.type === "string" && ["message_start", "content_block_start", "content_block_delta", "content_block_stop"]
      .includes(value.type) ? "progress" : "invalid";
  }
  if (!route.endsWith(":generateContent") && !route.endsWith(":streamGenerateContent")) return "invalid";
  if (record(value.promptFeedback) && value.promptFeedback.blockReason) return "invalid";
  if (value.candidates === undefined || (Array.isArray(value.candidates) && !value.candidates.length)) {
    return record(value.usageMetadata) && !value.type ? "metadata" : "invalid";
  }
  if (!Array.isArray(value.candidates) || value.candidates.length !== 1 || value.type !== undefined) return "invalid";
  const candidate = value.candidates[0];
  if (!record(candidate) || (candidate.index !== undefined && candidate.index !== 0)) return "invalid";
  if (candidate.finishReason === undefined) return "progress";
  return candidate.finishReason === "STOP" ? "complete" : "invalid";
}

function validStream(route: string, text: string) {
  let complete = false;
  let done = false;
  let claudeStopReason = false;
  let event = "";
  let data: string[] = [];
  let start = 0;
  for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n", start)) {
    const line = text.slice(start, end).replace(/\r$/, "");
    start = end + 1;
    if (line.startsWith(":") || line.startsWith("id:") || line.startsWith("retry:")) continue;
    if (line.startsWith("event:") && !event) { event = line.slice(6).trim(); continue; }
    if (line.startsWith("data:") && data.length < 4096) { data.push(line.slice(5)); continue; }
    if (line || (event && !data.length)) return false;
    if (!data.length) continue;
    const payload = data.join("\n").trim();
    if (done) return false;
    if (payload === "[DONE]" && !event) {
      if (!complete) return false;
      done = true;
    } else {
      const result = terminal(route, JSON.parse(payload), true, event);
      if (result === "invalid" || (complete && result !== "metadata")) return false;
      if (route === "/v1/messages" && result !== "metadata") {
        // Only pings may separate the final message_delta from message_stop.
        if (claudeStopReason && result !== "complete") return false;
        if (!claudeStopReason && result === "complete") return false;
        if (result === "stop_reason") claudeStopReason = true;
      }
      if (result === "complete") complete = true;
    }
    data = [];
    event = "";
  }
  return complete && !event && !data.length && start === text.length;
}

export function providerCompletion(route: string) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let bytes = 0;
  let chunks = 0;
  let invalid = false;
  return {
    append(data: string) {
      if (invalid) return;
      // Limit the number of retained string fragments as well as decoded bytes.
      if (++chunks > 131072) { invalid = true; return; }
      const chunk = Buffer.from(data, "base64");
      bytes += chunk.length;
      if (bytes > 16 * 1024 * 1024) { invalid = true; return; }
      try { text += decoder.decode(chunk, { stream: true }); }
      catch { invalid = true; }
    },
    valid(mime: string) {
      if (invalid) return false;
      try {
        text += decoder.decode();
        if (mime === "text/event-stream") return validStream(route, text);
        return mime === "application/json" && terminal(route, JSON.parse(text), false, "") === "complete";
      } catch {
        // JSON and decoder exceptions may contain fragments of private text.
        return false;
      }
    },
  };
}
