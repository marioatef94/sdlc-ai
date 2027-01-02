import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dockerEnvironment, workerArgs } from "./launch.js";
import { installation } from "./local.js";
import { authority } from "./policy.js";
import { runSession } from "./session.js";
import { executionSnapshot } from "./verify.js";

// Only image frames cross from the application to the browser. No project JS,
// cookies, response headers, WebSockets or arbitrary URLs reach the host.
function viewer() {
  const image = document.querySelector("img")!;
  const info = document.querySelector("output")!;
  const events: object[] = [];
  const add = (event: object) => { if (events.length < 32) events.push(event); };
  document.querySelector("button")!.onclick = () => add({ refresh: true });
  image.onclick = e => {
    image.focus();
    add({ click: [Math.floor(1200 * e.offsetX / image.width), Math.floor(800 * e.offsetY / image.height)] });
  };
  image.onwheel = e => { e.preventDefault(); add({ scroll: Math.sign(e.deltaY) * 160 }); };
  image.onkeydown = e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key.length === 1) add({ text: e.key });
    else if (/^(Enter|Tab|Backspace|Escape|Arrow(Left|Right|Up|Down))$/.test(e.key)) add({ key: e.key });
    else return;
    e.preventDefault();
  };
  async function next() {
    try {
      if (!document.hidden) {
        const response = await fetch("frame", { method: "POST", credentials: "omit", redirect: "error", body: JSON.stringify(events.shift() ?? {}) });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (data.jpeg) {
          image.src = "data:image/jpeg;base64," + data.jpeg;
          info.textContent = "Snapshot sent " + data.revision + " · App reload timing varies";
        }
      }
    } catch { info.textContent = "Preview stopped. Check session status."; return; }
    setTimeout(next, events.length ? 20 : 400);
  }
  void next();
}

function event(data: string) {
  const e = JSON.parse(data);
  if (Array.isArray(e.click) && e.click.length === 2 &&
    e.click.every((v: number, i: number) => Number.isInteger(v) && v >= 0 && v < (i ? 800 : 1200))) return { click: e.click };
  if ([-160, 160].includes(e.scroll)) return { scroll: e.scroll };
  if (typeof e.text === "string" && e.text.length === 1) return { text: e.text };
  if (typeof e.key === "string" && /^(Enter|Tab|Backspace|Escape|Arrow(Left|Right|Up|Down))$/.test(e.key)) return { key: e.key };
  if (e.refresh === true) return { refresh: true };
  if (Object.keys(e).length) throw new Error("Invalid viewer event.");
  return {};
}

export async function appPreview(root: string, session: string, image: string, script: string, port: number) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(script) || !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("Supply an npm script name and a guest port between 1024 and 65535.");
  }
  const token = () => randomBytes(24).toString("hex");
  const name = "poimen-preview-" + token();
  // Chromium threads count against the same cgroup PID limit as the app and npm.
  const args = workerArgs(image, name, readFileSync(new URL("renderer.js", import.meta.url), "utf8"))
    .map(arg => arg.startsWith("--pids-limit=") ? "--pids-limit=256" : arg);
  let snapshot = executionSnapshot(root, session);
  const { generation, owner, policyRevision } = snapshot.status;
  const identity = snapshot.project.project;
  const prefix = "/" + token() + "/";
  let host = "";
  let frame = "";
  let pending = "";
  let waiting = 0;
  let failure = "";
  let stopped = false;
  let lastUse = Date.now();
  let lastCheck = 0;
  const queue: object[] = [];
  const config = { cwd: tmpdir(), env: dockerEnvironment() };
  const child = spawn("docker", args, { ...config, stdio: "pipe" });
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 5000 }, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    const nonce = token();
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'nonce-" + nonce +
      "'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const site = req.headers["sec-fetch-site"];
    if (!host || req.headers.host !== host || (req.headers.origin && req.headers.origin !== "http://" + host) ||
        (site && site !== "same-origin" && site !== "none")) return void res.writeHead(403).end();
    if (req.method === "GET" && req.url === prefix) {
      res.writeHead(200, { "Content-Type": "text/html;charset=utf-8" }).end(
        '<!doctype html><title>Poimen app preview</title><button>Reload app</button> <output>Starting…</output>' +
        '<p>Private preview · Do not enter credentials</p><img width="1200" height="800" tabindex="0" alt="Waiting for app">' +
        '<script nonce="' + nonce + '">(' + viewer.toString() + ')()</script>');
      return;
    }
    if (req.method !== "POST" || req.url !== prefix + "frame" || req.headers.origin !== "http://" + host) return void res.writeHead(403).end();
    try {
      let input = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        input += part;
        if (input.length > 256) throw new Error();
      }
      const action = event(input);
      // Revalidate before serving even a cached JPEG or forwarding input.
      refresh();
      if (stopped) return;
      if (Object.keys(action).length && queue.length < 32) {
        lastUse = Date.now();
        queue.push(action);
      }
      if (!waiting) send(queue.shift() ?? {});
      res.writeHead(200, { "Content-Type": "application/json" }).end(frame || "{}");
    } catch { res.writeHead(400).end(); }
  });
  server.on("upgrade", (_req, socket) => socket.destroy());
  function send(payload: object) {
    waiting = Date.now();
    child.stdin.write(JSON.stringify(payload) + "\n");
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    server.close();
    server.closeAllConnections();
    child.stdin.destroy();
    child.kill();
    spawnSync("docker", ["rm", "-f", name], { ...config, timeout: 10000, stdio: "ignore" });
  }
  function fail() {
    if (!stopped) failure = "Preview stopped. Check current policy, session, image, script and port.";
    stop();
  }
  child.on("error", fail);
  child.on("close", fail);
  child.stdin.on("error", fail);
  child.stderr.resume();
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    try {
      pending += chunk;
      if (pending.length > 2 * 1024 * 1024) throw new Error();
      if (!pending.endsWith("\n")) return;
      const { revision, jpeg } = JSON.parse(pending);
      if (!waiting || revision !== snapshot.status.checkpoint || typeof jpeg !== "string" || !/^\/9j\/[A-Za-z0-9+/=]+$/.test(jpeg)) throw new Error();
      frame = JSON.stringify({ revision, jpeg });
      waiting = 0;
      pending = "";
    } catch { fail(); }
  });
  function refresh() {
    try {
      if (Date.now() - lastUse > 30 * 60_000) return stop();
      if (waiting && Date.now() - waiting > 100000) return fail();
      if (stopped) return;
      lastCheck = Date.now();
      const project = installation(root);
      const policy = authority(project);
      if (project.project !== identity || policy.policyRevision !== policyRevision) return fail();
      const status = runSession(root, project.storage, "status", {
        session, policyRevision, role: "host", validate: policy.validate,
      }).status!;
      if (status.phase !== "active" || status.owner !== owner || status.generation !== generation) return stop();
      if (status.policyRevision !== policyRevision) return fail();
      if (status.checkpoint === snapshot.status.checkpoint) return;
      frame = "";
      if (waiting) return;
      const next = executionSnapshot(root, session, generation);
      if (next.project.project !== identity || next.status.policyRevision !== policyRevision) return fail();
      snapshot = next;
      lastUse = Date.now();
      send({ files: [...snapshot.files], checkpoint: snapshot.status.checkpoint });
    } catch { fail(); }
  }
  const timer = setInterval(() => {
    if (Date.now() - lastCheck >= 1000) refresh();
  }, 250);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Cannot bind preview.");
    host = token() + ".localhost:" + address.port;
    send({ files: [...snapshot.files], checkpoint: snapshot.status.checkpoint, script, port });
    process.stdout.write("Private application preview (keep URL private, Ctrl+C to stop): http://" + host + prefix + "\n");
    await once(server, "close");
    if (failure) throw new Error(failure);
  } finally {
    clearInterval(timer);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    stop();
  }
}
