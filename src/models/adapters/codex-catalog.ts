import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { excludeUntrustedCandidates, normalizeWindowsCandidates } from "../../utils/process-detection.js";

export interface CatalogTransportOptions {
  timeout_ms?: number;
  spawn_process?: typeof spawn;
  platform?: NodeJS.Platform;
  command_candidates?: string[];
}

/** Fixed native launch arguments only; model identifiers never enter a shell command. */
export function catalogLaunch(command: string, platform: NodeJS.Platform, candidates?: string[]): { command: string; args: string[]; verbatim: boolean } {
  if (!/^[a-z][a-z0-9-]*$/i.test(command)) throw new Error("Unsupported native command");
  if (platform !== "win32") return { command, args: ["app-server"], verbatim: false };
  const paths = candidates ?? excludeUntrustedCandidates(normalizeWindowsCandidates(spawnSync("where.exe", [command], { encoding: "utf8", timeout: 3000, windowsHide: true }).stdout ?? ""), process.cwd());
  const safe = paths.filter(value => /^[A-Za-z]:[\\/]/.test(value) && !/[&|<>^%"!\r\n]/.test(value));
  const executable = safe.find(value => /\.exe$/i.test(value));
  if (executable) return { command: executable, args: ["app-server"], verbatim: false };
  const shim = safe.find(value => /\.cmd$/i.test(value));
  if (!shim) throw new Error("Unsupported native launcher");
  return { command: "cmd.exe", args: ["/d", "/s", "/c", `""${shim}" app-server"`], verbatim: true };
}

/** Read-only JSONL initialize/model-list client. Never starts a thread or turn. */
export async function readNativeModelCatalog(command: string, cwd: string, options: CatalogTransportOptions = {}): Promise<unknown[]> {
  const platform = options.platform ?? process.platform;
  const launch = catalogLaunch(command, platform, options.command_candidates);
  return new Promise((resolve, reject) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = (options.spawn_process ?? spawn)(launch.command, launch.args, {
        cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
        windowsVerbatimArguments: launch.verbatim,
      }) as ChildProcessWithoutNullStreams;
    } catch { reject(new Error("Native catalog could not start")); return; }
    let settled = false;
    let buffer = "";
    let bytes = 0;
    let request = 1;
    let pages = 0;
    const cursors = new Set<string>();
    const models: unknown[] = [];
    const timer = setTimeout(() => finish(new Error("Native catalog timed out")), options.timeout_ms ?? 10000);
    const cancel = () => { const error = new Error("Cancelled"); error.name = "ModelDiscoveryCancelled"; finish(error); };
    process.once("SIGINT", cancel);
    function cleanup() {
      clearTimeout(timer);
      process.removeListener("SIGINT", cancel);
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      if (platform === "win32" && child.pid && !options.spawn_process) {
        // Only the owned transport's PID tree is terminated, including a Windows npm shim.
        spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", timeout: 3000, windowsHide: true });
      } else child.kill();
    }
    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error); else resolve(models);
    }
    function send(value: unknown) { if (!settled) child.stdin.write(`${JSON.stringify(value)}\n`); }
    function page(cursor?: string) {
      if (++pages > 20) { finish(new Error("Native catalog page limit exceeded")); return; }
      request += 1;
      send({ id: request, method: "model/list", params: { limit: 100, includeHidden: false, ...(cursor ? { cursor } : {}) } });
    }
    child.on("error", () => finish(new Error("Native catalog could not start")));
    child.on("close", () => { if (!settled) finish(new Error("Native catalog exited before completion")); });
    child.stdin.on("error", () => finish(new Error("Native catalog input closed")));
    child.stdout.on("error", () => finish(new Error("Native catalog output closed")));
    child.stderr.on("error", () => finish(new Error("Native catalog diagnostics closed")));
    child.stderr.resume();
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (settled) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > 1024 * 1024) { finish(new Error("Native catalog output limit exceeded")); return; }
      buffer += chunk;
      let newline: number;
      while (!settled && (newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        let message: any;
        try { message = JSON.parse(line); } catch { finish(new Error("Malformed native catalog response")); return; }
        if (!message || typeof message !== "object" || Array.isArray(message)) { finish(new Error("Malformed native catalog response")); return; }
        if (message.id !== request) continue;
        if (message.error || !message.result) { finish(new Error("Native catalog request failed")); return; }
        if (request === 1) {
          send({ method: "initialized", params: {} });
          page();
        } else {
          if (!Array.isArray(message.result.data) || models.length + message.result.data.length > 2000) { finish(new Error("Invalid native model catalog")); return; }
          models.push(...message.result.data);
          const cursor = message.result.nextCursor;
          if (cursor == null) finish();
          else if (typeof cursor !== "string" || !cursor || cursor.length > 1024 || cursors.has(cursor)) finish(new Error("Invalid native pagination"));
          else { cursors.add(cursor); page(cursor); }
        }
      }
    });
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "poimen_model_selector", version: "1" } } });
  });
}
