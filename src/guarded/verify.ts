import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { stripVTControlCharacters } from "node:util";
import { withinScope } from "./broker.js";
import { dockerEnvironment, workerArgs } from "./launch.js";
import { installation } from "./local.js";
import { authority, guardPath, requireClient } from "./policy.js";
import { listBasePaths, readBaseFile } from "./publication.js";
import { readSessionChanges, runSession } from "./session.js";

// Serialized into the offline worker. No project path is mounted or executed on the host.
async function runScript() {
  const fs = await import("node:fs");
  const { dirname } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const { files, script } = JSON.parse(fs.readFileSync(0, "utf8"));
  fs.mkdirSync("/tmp/home");
  fs.mkdirSync("/tmp/project");
  process.chdir("/tmp/project");
  for (const [name, content] of files) {
    fs.mkdirSync(dirname(name), { recursive: true });
    fs.writeFileSync(name, content, { flag: "wx" });
  }
  fs.mkdirSync("node_modules");
  if (fs.existsSync("/opt/node_modules")) {
    for (const name of fs.readdirSync("/opt/node_modules")) {
      if (!name.startsWith(".") || name === ".bin") fs.symlinkSync("/opt/node_modules/" + name, "node_modules/" + name);
    }
  }
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  if (!Object.hasOwn(pkg.scripts ?? {}, script)) throw new Error("Script missing from the snapshot.");
  const result = spawnSync("npm", ["--offline", "--ignore-scripts", "run", script], {
    stdio: ["ignore", "inherit", "inherit"], env: { HOME: "/tmp/home", PATH: process.env.PATH, CI: "true" },
  });
  process.exitCode = result.status ?? 1;
}

export function executionSnapshot(root: string, session: string, generation?: number) {
  const project = installation(root);
  const { storage } = project;
  const policy = authority(project);
  const options = { ...policy, session, generation, role: "host" as const };
  const status = runSession(root, storage, "status", options).status!;
  generation ??= status.generation;
  const owner = requireClient(project, status.owner);
  const bound = { ...options, generation, owner, role: "agent" as const, expectedCheckpoint: status.checkpoint };
  const changes = readSessionChanges(root, storage, bound);
  const files = new Map<string, string>();
  const overlay = new Map(changes.map(c => [c.path, c.content]));
  const names = new Set([...listBasePaths(root, status.base), ...overlay.keys()]);
  let size = 0;
  for (const file of names) {
    if (!withinScope(status, file)) continue;
    try { guardPath(project, file); } catch { continue; }
    const content = overlay.has(file) ? overlay.get(file)! : readBaseFile(root, status.base, file);
    if (content === null) continue;
    policy.validate(file, content);
    size += Buffer.byteLength(content);
    if (size > 8 * 1024 * 1024 || files.size >= 512) throw new Error("Narrow scope for verification (512 files, 8 MiB).");
    files.set(file, content);
  }
  if (!files.has("package.json")) throw new Error("Include package.json in the session scope for npm verification.");
  function current() {
    const fresh = installation(root);
    if (project.project !== fresh.project || authority(fresh).policyRevision !== policy.policyRevision) throw new Error("Verification policy changed.");
    runSession(root, storage, "status", bound);
  }
  current();
  return { files, current, status, project };
}

export async function verifySnapshot(root: string, session: string, generation: number, image: string, script: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(script)) throw new Error("Supply an npm script name.");
  const name = "poimen-check-" + randomBytes(12).toString("hex");
  const args = workerArgs(image, name, "(" + runScript.toString() + ")()");
  const { files, current, status } = executionSnapshot(root, session, generation);
  const config = { cwd: tmpdir(), env: dockerEnvironment() };
  const child = spawn("docker", args, { ...config, stdio: "pipe" });
  let output = "";
  let interrupted = false;
  function stop() {
    if (interrupted) return;
    interrupted = true;
    child.kill();
    spawnSync("docker", ["rm", "-f", name], { ...config, timeout: 10000, stdio: "ignore" });
  }
  const timer = setTimeout(stop, 120000);
  const monitor = setInterval(() => { try { current(); } catch { stop(); } }, 5000);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const exit = new Promise<number | null>((resolve, reject) => {
      child.once("error", () => reject(new Error("Cannot run the offline Docker worker.")));
      child.once("close", resolve);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({ files: [...files], script }));
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", chunk => {
        if (interrupted) return;
        output += chunk;
        if (output.length > 256 * 1024) stop();
      });
    }
    const code = await exit;
    if (interrupted || code === null) throw new Error("Verification interrupted, stale or over budget. No result recorded.");
    current();
    return { session, checkpoint: status.checkpoint, script, image, files: files.size, code, output: stripVTControlCharacters(output) };
  } finally {
    clearTimeout(timer);
    clearInterval(monitor);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
