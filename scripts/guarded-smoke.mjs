// Optional POSIX smoke test. Build the CLI and trusted Docker images first.
// node scripts/guarded-smoke.mjs sha256:<worker-id> sha256:<renderer-id>
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";

// Append --vite when the renderer includes Vite under /opt/node_modules.
const vite = process.argv[4] === "--vite";
const images = process.argv.slice(2, vite ? 4 : undefined);
assert.ok(images.length === 2 && images.every(id => /^sha256:[a-f0-9]{64}$/.test(id)),
  "Supply the full local worker and renderer image IDs, in order.");
const [worker, renderer] = images;
const cli = join(import.meta.dirname, "../dist/cli.js");
const sandbox = mkdtempSync(join(tmpdir(), "poimen-smoke-"));
const cwd = join(sandbox, "repo");
const env = {
  HOME: process.env.HOME, DOCKER_CONFIG: process.env.DOCKER_CONFIG,
  PATH: sandbox + ":" + process.env.PATH, POIMEN_HOME: join(sandbox, "state"),
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
};
const git = (...args) => execFileSync("git", args, { cwd, env, encoding: "utf8" });
function run(args, input, expected = 0) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, env, input, encoding: "utf8", timeout: 135000 });
  if (result.error) throw result.error;
  assert.equal(result.status, expected, result.stderr || result.stdout);
  return result.stdout;
}
const iterate = (...args) => JSON.parse(run(["iterate", ...args]));

function fixture() {
  mkdirSync(cwd);
  // Record the real Docker IDs for targeted cleanup even when assertions fail.
  writeFileSync(join(sandbox, "docker"), [
    "#!/bin/sh",
    'PATH=${PATH#*:}',
    'if [ "$1" = run ]; then',
    '  shift',
    '  exec docker run --cidfile "$(dirname "$0")/$$.cid" "$@"',
    'fi',
    'exec docker "$@"',
    "",
  ].join("\n"), { mode: 0o700 });
  git("init", "-q", "-b", "main");
  const write = (file, text) => writeFileSync(join(cwd, file), text);
  write("unscoped.txt", "Excluded from both guests");
  write("color.txt", "red");
  if (vite) {
    write("index.html", '<!doctype html><html><head><link rel="stylesheet" href="/style.css"></head><body onclick="document.body.style.border=&quot;100px solid blue&quot;">Hello</body></html>');
    write("style.css", "body { background: red; min-height: 600px; }");
    write("vite.config.mjs", 'export default {};');
  }
  write("package.json", JSON.stringify({ private: true, scripts: {
    check: "node check.mjs",
    fail: "node -e 'process.exit(17)'",
    scratch: "node -e 'require(\"fs\").writeFileSync(\"/tmp/marker\", \"ok\")'",
    dev: vite ? "vite --host 127.0.0.1 --port 3333" : "node dev.mjs",
  }}));
  write("check.mjs", `
    import assert from "node:assert/strict";
    import { existsSync, readFileSync } from "node:fs";
    assert.equal(existsSync("unscoped.txt"), false);
    assert.equal(existsSync("/tmp/marker"), false);
    assert.equal(readFileSync("color.txt", "utf8"), "red");
    console.log("scope checked");
  `);
  write("dev.mjs", `
    import { createServer } from "node:http";
    import { existsSync, readFileSync } from "node:fs";
    if (existsSync("unscoped.txt")) throw new Error("scope");
    const page = '<!doctype html><body style="background:red"><script>' +
      'onclick = () => document.body.style.border = "100px solid blue";' +
      'setInterval(async () => document.body.style.background = await (await fetch("/color")).text(), 100);' +
      '</script>';
    createServer((req, res) => {
      res.setHeader("Cache-Control", "no-store");
      if (req.url === "/color") return res.end(readFileSync("color.txt"));
      res.writeHead(200, {"Content-Type":"text/html"}).end(page);
    }).listen(Number(process.env.PORT), "127.0.0.1");
  `);
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.org", "commit", "-qm", "base");
}

function post(url, action, origin = url.origin) {
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: "127.0.0.1", port: url.port, path: url.pathname + "frame", method: "POST",
      headers: { Host: url.host, Origin: origin }, agent: false, timeout: 5000,
    }, res => {
      let data = "";
      res.on("data", chunk => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, data }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("Viewer timed out")));
    req.on("error", reject);
    req.end(JSON.stringify(action));
  });
}

async function frame(url, revision, previous) {
  const deadline = Date.now() + (previous ? 15000 : 100000);
  while (Date.now() < deadline) {
    const response = await post(url, {});
    assert.equal(response.status, 200);
    const data = JSON.parse(response.data);
    if (data.revision === revision && data.jpeg && data.jpeg !== previous) {
      assert.match(data.jpeg, /^\/9j\//);
      return data.jpeg;
    }
    await wait(150);
  }
  throw new Error("No fresh JPEG for checkpoint " + revision);
}

let preview;
let closed;
const stop = () => preview?.kill("SIGTERM");
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
  fixture();
  const base = git("show-ref");
  run(["setup", "--local", "--agent", "codex"]);
  const scope = [...(vite ? ["index.html", "style.css", "vite.config.mjs"] : []), "package.json", "color.txt", "dev.mjs", "check.mjs"];
  const { status } = iterate("start", "--agent", "codex", "--intent", "Smoke test", ...scope.flatMap(p => ["--scope", p]));
  const session = ["--session", status.session];
  const writer = [...session, "--generation", String(status.generation)];
  for (const [name, code] of [["scratch", 0], ["check", 0], ["fail", 17]]) {
    const args = ["iterate", "verify", ...writer, "--image", worker, "--script", name];
    const result = JSON.parse(run(args, undefined, code ? 1 : 0));
    assert.equal(result.code, code, result.output);
    assert.equal(result.files, scope.length);
    assert.equal(result.checkpoint, status.checkpoint);
    if (name === "check") assert.match(result.output, /scope checked/);
    console.log("Verified", name, "exit", code);
  }
  preview = spawn(process.execPath, [cli, "iterate", "preview", ...session,
    "--script", "dev", "--port", "3333", "--image", renderer], { cwd, env, stdio: ["ignore", "pipe", "inherit"] });
  closed = once(preview, "close");
  const lines = createInterface({ input: preview.stdout });
  const [message] = await Promise.race([
    once(lines, "line", { signal: AbortSignal.timeout(15000) }),
    closed.then(() => { throw new Error("Preview exited during startup"); }),
  ]);
  const url = new URL(String(message).match(/http:\/\/[a-f0-9]+\.localhost:\d+\/[a-f0-9]+\//)[0]);
  assert.equal((await post(url, {}, "https://example.org")).status, 403);
  const first = await frame(url, status.checkpoint);
  assert.equal((await post(url, { click: [80, 80] })).status, 200);
  const clicked = await frame(url, status.checkpoint, first);
  const proposal = run(["iterate", "propose", ...writer, "--expected-checkpoint", status.checkpoint],
    JSON.stringify([vite ? { path: "style.css", content: "body { background: green; min-height: 600px; }" } : { path: "color.txt", content: "green" }]));
  const checkpoint = JSON.parse(proposal).status.checkpoint;
  assert.notEqual(checkpoint, status.checkpoint);
  const changed = await frame(url, checkpoint, clicked);
  assert.ok(changed !== first);
  if (vite) {
    const reverted = run(["iterate", "propose", ...writer, "--expected-checkpoint", checkpoint],
      JSON.stringify([{ path: "style.css", content: "body { background: red; min-height: 600px; }" }]));
    const restored = await frame(url, JSON.parse(reverted).status.checkpoint, changed);
    assert.ok(restored === clicked, "CSS hot reload did not preserve the clicked state.");
    console.log("Verified Vite CSS hot reload with retained page state");
  }
  console.log("Verified origin, JPEG, click and checkpoint refresh");
  iterate("pause", ...writer);
  assert.deepEqual(await Promise.race([closed, wait(15000, null, { ref: false })]), [0, null], "Pause did not stop the preview cleanly");
  await assert.rejects(post(url, {}), { code: "ECONNREFUSED" });
  assert.equal(git("show-ref"), base);
  assert.equal(git("status", "--porcelain", "--ignored"), "");
  console.log("Verified pause, closed viewer and clean checkout");
} finally {
  stop();
  if (closed && !await Promise.race([closed, wait(15000, null, { ref: false })])) {
    preview.kill("SIGKILL");
    await closed;
  }
  try {
    const ids = readdirSync(sandbox).filter(f => f.endsWith(".cid"))
      .map(f => readFileSync(join(sandbox, f), "utf8").trim()).filter(s => /^[a-f0-9]{64}$/.test(s));
    const active = () => execFileSync("docker", ["ps", "-aq", "--no-trunc"], { env, encoding: "utf8" })
      .split("\n").filter(id => ids.includes(id));
    const left = active();
    if (left.length) execFileSync("docker", ["rm", "-f", ...left], { env });
    assert.deepEqual(active(), []);
    console.log("Removed containers", ids.map(id => id.slice(0, 12)).join(", "));
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
}
