import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localSetup, installation } from "../../src/guarded/local.js";
import { authority } from "../../src/guarded/policy.js";
import { runSession } from "../../src/guarded/session.js";

test("private preview authenticates loopback, serves only the scoped overlay and stops on SIGTERM", { timeout: 25000 }, async t => {
  const temp = mkdtempSync(join(tmpdir(), "poimen-preview-"));
  const previous = process.env.POIMEN_HOME;
  process.env.POIMEN_HOME = join(temp, "home");
  t.after(() => {
    if (previous === undefined) delete process.env.POIMEN_HOME; else process.env.POIMEN_HOME = previous;
    rmSync(temp, { recursive: true, force: true });
  });
  const root = join(temp, "repo");
  mkdirSync(join(root, "web"), { recursive: true });
  const file = join(root, "web/index.html");
  writeFileSync(file, "<h1>base</h1>");
  writeFileSync(join(root, "web/theme.css"), "h1{color:red}");
  writeFileSync(join(root, "outside.css"), "body{color:green}");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.org", "-c", "commit.gpgSign=false", "commit", "-qm", "base");
  writeFileSync(file, "<h1>private editor save</h1>");
  localSetup(root, {});
  const location = installation(root);
  const options = { ...authority(location), role: "host" as const, owner: "codex" };
  const status = runSession(root, location.storage, "start", { ...options, scope: ["web"], intent: "Preview changes" }).status!;
  const binding = { ...options, session: status.session, generation: status.generation };
  const module = new URL("../../src/guarded/preview.js", import.meta.url);
  const child = spawn(process.execPath, ["--input-type=module", "-e",
    `import { runPreview } from ${JSON.stringify(module.href)}; await runPreview(".", ${JSON.stringify(status.session)}, "web/index.html");`,
  ], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  const exited = once(child, "exit");
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await exited;
  };
  let url: URL;
  function get(route: string, headers: Record<string, string> = {}) {
    return new Promise<{ status?: number; text: string; csp?: string }>((resolve, reject) => {
      const req = request({ hostname: "127.0.0.1", port: url.port, path: route, headers: { Host: url.host, ...headers }, agent: false }, res => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", chunk => { text += chunk; });
        res.on("end", () => resolve({ status: res.statusCode, text, csp: String(res.headers["content-security-policy"]) }));
      });
      req.on("error", reject);
      req.end();
    });
  }
  try {
    const [line] = await Promise.race([once(child.stdout, "data"), exited.then(() => { throw new Error("Preview exited before listening"); })]);
    url = new URL(String(line).match(/http:\/\/\S+/)![0]);
    assert.match(url.hostname, /^[a-f0-9]{48}\.localhost$/);
    const path = url.pathname;
    assert.equal((await get("/")).status, 403);
    assert.equal((await get(path, { Host: "unrelated.localhost" })).status, 403);
    assert.equal((await get(path, { Origin: "https://example.org" })).status, 403);
    assert.equal((await get(path, { "Sec-Fetch-Site": "cross-site" })).status, 403);
    const shell = await get(path);
    assert.match(shell.csp!, /default-src 'none'/);
    assert.match(shell.text, /<iframe [^>]*sandbox hidden>/);
    const current = JSON.parse((await get(path + "current")).text);
    assert.equal(current.text, "<h1>base</h1>");
    const style = (file: string) => get(path + "style?checkpoint=" + current.checkpoint + "&file=" + encodeURIComponent(file));
    assert.equal(JSON.parse((await style("web/theme.css")).text).text, "h1{color:red}");
    for (const file of ["outside.css", "web/../outside.css", "web/.hidden.css", "web/index.html"]) assert.equal((await style(file)).status, 404);
    const proposal = "<h1>proposal</h1><script>throw 0</script>";
    runSession(root, location.storage, "write", { ...binding, changes: [{ path: "web/index.html", content: proposal }] });
    assert.equal((await style("web/theme.css")).status, 404);
    assert.equal(JSON.parse((await get(path + "current?checkpoint=" + current.checkpoint)).text).text, proposal);
    assert.equal(readFileSync(file, "utf8"), "<h1>private editor save</h1>");
    const paused = runSession(root, location.storage, "pause", binding).status!;
    assert.equal((await get(path + "current")).status, 404);
    runSession(root, location.storage, "resume", { ...binding, generation: paused.generation });
    assert.equal((await get(path + "current")).status, 404);
  } finally { await stop(); }
  if (process.platform !== "win32") assert.equal(child.exitCode, 0);
  await assert.rejects(get("/"), /ECONNREFUSED/);
});
