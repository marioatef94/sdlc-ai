// Executed in the offline renderer container. Treat every byte leaving this process as untrusted.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";

const library = "/renderer/node_modules/playwright-core/index.mjs";
const { chromium } = await import(library);
mkdirSync("/tmp/home");
mkdirSync("/tmp/project");
process.chdir("/tmp/project");
// Keep the dependency tree read-only while allowing per-run caches (e.g. Vite).
mkdirSync("node_modules");
if (existsSync("/opt/node_modules")) {
  for (const name of readdirSync("/opt/node_modules")) {
    if (!name.startsWith(".") || name === ".bin") symlinkSync("/opt/node_modules/" + name, "node_modules/" + name);
  }
}
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--disable-dev-shm-usage"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, acceptDownloads: false });
let prior = new Map<string, string>();
let started = false;
let revision = "";
for await (const line of createInterface({ input: process.stdin })) {
  const input = JSON.parse(line);
  if (input.files) {
    const files = new Map<string, string>(input.files);
    for (const path of prior.keys()) if (!files.has(path)) rmSync(path, { force: true });
    for (const [path, text] of files) {
      if (prior.get(path) === text) continue;
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
    prior = files;
    revision = input.checkpoint;
  }
  if (!started) {
    const child = spawn("npm", ["--offline", "--ignore-scripts", "run", input.script], {
      stdio: "ignore", env: { HOME: "/tmp/home", PATH: process.env.PATH, PORT: String(input.port), BROWSER: "none" },
    });
    child.once("exit", () => process.exit(1));
    const deadline = Date.now() + 90000;
    while (!started && Date.now() < deadline) {
      try {
        const response = await page.goto("http://127.0.0.1:" + input.port, { waitUntil: "domcontentloaded", timeout: 5000 });
        started = Boolean(response && response.status() < 500);
      } catch { /* server still starting */ }
      if (!started) await wait(500);
    }
    if (!started) throw new Error("Application did not become ready.");
  }
  if (input.click) await page.mouse.click(...input.click);
  if (input.scroll) await page.mouse.wheel(0, input.scroll);
  if (input.key) await page.keyboard.press(input.key);
  if (input.text) await page.keyboard.insertText(input.text);
  if (input.refresh) await page.reload({ waitUntil: "domcontentloaded" });
  const jpeg = await page.screenshot({ type: "jpeg", quality: 78, timeout: 5000 });
  process.stdout.write(JSON.stringify({ revision, jpeg: jpeg.toString("base64") }) + "\n");
}
await browser.close();
