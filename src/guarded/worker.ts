// Standalone ES module executed inside the isolated image. No host paths or credentials.
import * as http from "node:http";
import * as fs from "node:fs";
import { networkInterfaces } from "node:os";
import * as readline from "node:readline";
import { once } from "node:events";
import { spawn } from "node:child_process";

const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (data: object) => process.stdout.write(JSON.stringify(data) + "\n");
const waiting = new Map<number, http.ServerResponse>();
let client: ReturnType<typeof spawn> | undefined;
let finished = false;
let nextId = 0;
const server = http.createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) throw new Error("Too large");
      chunks.push(chunk);
    }
    if (req.method === "GET") { res.end('{"data":[],"models":[]}'); return; }
    if (req.method !== "POST" || waiting.size >= 16) { res.writeHead(403).end(); return; }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const id = ++nextId;
    waiting.set(id, res);
    res.on("close", () => waiting.delete(id));
    send({ id, route: req.url?.split("?")[0], body });
  } catch { res.writeHead(400); res.end(); }
});

interface Setup { agent: string; prompt: string; cli: boolean; model?: string; helper: string }
async function start(config: Setup) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  if (finished) return;
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Cannot start relay.");
  const url = "http://127.0.0.1:" + address.port;
  const home = process.env.HOME!;
  const cwd = home + "/work";
  fs.mkdirSync(cwd, { recursive: true });
  const helper = home + "/request.mjs";
  fs.writeFileSync(helper, config.helper, { mode: 0o600 });
  const tool = { command: process.execPath, args: [helper, url, "mcp"] };
  const mcpServers = config.cli ? {} : { poimen: tool };
  const env: NodeJS.ProcessEnv = {
    HOME: home, PATH: process.env.PATH, LANG: "C.UTF-8", TERM: "dumb",
    NO_BROWSER: "1", DISABLE_AUTOUPDATER: "1", ENABLE_TOOL_SEARCH: "false",
    NO_PROXY: "127.0.0.1,localhost", NO_COLOR: "1",
  };
  const prompt = config.prompt +
    '\nStart with {"action":"index"}, then {"action":"read","paths":["path"]}. Use the current receipt for {"action":"propose","receipt":"...","changes":[{"path":"path","content":"complete replacement text"}]}. Propose only authorized edits.' +
    (config.cli ?
    "\nUse only node " + helper + " " + url + " cli followed by index, read <paths...>, or propose <receipt> <path> <replacement-text>. You may instead supply one JSON request on stdin with no trailing arguments. Do not edit this scratch directory." :
    "\nUse the poimen_session MCP tool for all project operations.");
  const model = config.model ? ["--model", config.model] : [];
  let command: string;
  let args: string[];
  if (config.agent === "codex") {
    command = "codex";
    env.CODEX_HOME = home + "/.codex";
    env.OPENAI_API_KEY = "guest-placeholder";
    fs.mkdirSync(env.CODEX_HOME, { recursive: true });
    const settings = [
      'model_provider = "poimen"', 'web_search = "disabled"',
      '[model_providers.poimen]', 'name = "Poimen"', 'wire_api = "responses"',
      'base_url = "' + url + '/v1"', 'env_key = "OPENAI_API_KEY"',
      'request_max_retries = 0', 'stream_max_retries = 0',
      ...(config.cli ? [] : [
        "[mcp_servers.poimen]", "command = " + JSON.stringify(tool.command),
        "args = " + JSON.stringify(tool.args), "required = true",
        "[mcp_servers.poimen.tools.poimen_session]", 'approval_mode = "approve"',
      ]),
    ];
    fs.writeFileSync(env.CODEX_HOME + "/config.toml", settings.join("\n") + "\n", { mode: 0o600 });
    // The CLI helper uses a local shell. Nested bubblewrap cannot create namespaces
    // in the unprivileged worker. Use the outer Docker boundary for this route
    // only, with no checkout, host mounts, network, credentials or host fallback.
    const isolated = process.pid === 1 && home === "/tmp/home" && process.getuid?.() === 10001 &&
      fs.existsSync("/.dockerenv") && Object.values(networkInterfaces()).flat().every(address => address?.internal) &&
      fs.readFileSync("/proc/self/status", "utf8").includes("NoNewPrivs:\t1") &&
      /^CapEff:\s+0+$/m.test(fs.readFileSync("/proc/self/status", "utf8")) &&
      /^[^ ]+ \/ [^ ]+ ro,/m.test(fs.readFileSync("/proc/mounts", "utf8"));
    const sandbox = config.cli && isolated ? "danger-full-access" : "read-only";
    args = ["exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", sandbox, ...model, "-"];
  } else if (config.agent === "claude-code") {
    command = "claude";
    env.ANTHROPIC_API_KEY = "guest-placeholder";
    env.ANTHROPIC_BASE_URL = url;
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
    args = ["-p", "--bare", "--no-session-persistence", "--strict-mcp-config", ...model,
      "--mcp-config", JSON.stringify({ mcpServers }), "--tools", config.cli ? "Bash" : "",
      "--allowedTools", config.cli ? "Bash(node " + helper + " " + url + " cli:*)" : "mcp__poimen__poimen_session"];
  } else if (config.agent === "gemini-cli") {
    command = "gemini";
    // This is a newly created, empty guest directory, never a mounted checkout.
    env.GEMINI_CLI_TRUST_WORKSPACE = "true";
    env.GEMINI_API_KEY = "guest-placeholder";
    env.GOOGLE_GEMINI_BASE_URL = url;
    fs.mkdirSync(home + "/.gemini", { recursive: true });
    fs.writeFileSync(home + "/.gemini/settings.json", JSON.stringify({
      security: { auth: { selectedType: "gemini-api-key" } },
      general: { enableAutoUpdate: false }, telemetry: { enabled: false },
      mcpServers: config.cli ? {} : { poimen: { ...tool, trust: true } },
    }), { mode: 0o600 });
    args = [...model, "-p", "Follow the request on stdin."];
    if (config.cli) {
      const policy = home + "/session.toml";
      fs.writeFileSync(policy, [
        "[[rule]]", 'toolName = "run_shell_command"', 'decision = "allow"', "priority = 100",
        "commandPrefix = " + JSON.stringify("node " + helper + " " + url + " cli"),
      ].join("\n"), { mode: 0o600 });
      args.push("--policy", policy);
    }
  } else throw new Error("Unknown client.");
  const child = client = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "ignore"] });
  child.stdin.on("error", () => {}); // A client may exit before reading the prompt.
  child.stdin.end(prompt);
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", text => send({ text }));
  const [code] = await once(child, "close");
  if (code !== 0) throw new Error("Client exited.");
}

function finish(failed: boolean) {
  if (finished) return;
  finished = true;
  if (failed) {
    if (client?.pid && client.exitCode === null && client.signalCode === null) client.kill();
    process.exitCode = 1;
  }
  server.close();
  server.closeAllConnections();
  lines.close();
  process.stdin.destroy();
}

lines.once("close", () => { if (!finished) finish(true); });
let started = false;
lines.on("line", line => {
  try {
    const frame = JSON.parse(line);
    if (!started) {
      started = true;
      void start(frame).then(() => finish(false), () => finish(true));
      return;
    }
    const response = waiting.get(frame.id);
    if (!response) return;
    // A failed upstream stream cannot be replaced with a second HTTP response.
    if (frame.status !== undefined && response.headersSent) { response.destroy(); return; }
    if (frame.status !== undefined) response.writeHead(frame.status, { "content-type": frame.mime ?? "application/json" });
    if (frame.data !== undefined) response.write(Buffer.from(frame.data, "base64"));
    if (frame.end) response.end();
  } catch { finish(true); }
});
