import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = path.resolve(import.meta.dirname, "..");
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error("npm_execpath is unavailable; run this script through npm run test:package");
const temporaryRoots = [];
let tarballPath;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    encoding: "utf8",
    shell: false,
    env: { ...process.env, ...options.env },
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed (${result.status})\n${result.stdout ?? ""}${result.stderr ?? ""}`,
    );
  }
  return result.stdout ?? "";
}

function runInstalledBinary(binary, args, options = {}) {
  if (process.platform !== "win32") return run(binary, args, options);
  const commandInterpreter = process.env.ComSpec ?? "cmd.exe";
  return run(commandInterpreter, ["/d", "/s", "/c", "call", binary, ...args], options);
}

function snapshot(root) {
  const entries = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).replaceAll("\\", "/");
      if (entry.isDirectory()) {
        entries.push(`d:${relative}`);
        walk(absolute);
      } else if (entry.isFile()) {
        const digest = createHash("sha256").update(fs.readFileSync(absolute)).digest("hex");
        entries.push(`f:${relative}:${digest}`);
      }
    }
  }
  walk(root);
  return entries;
}

try {
  const packOutput = run(process.execPath, [npmCli, "pack", "--json", "--silent", "--ignore-scripts=false"]);
  const packResult = JSON.parse(packOutput);
  if (!Array.isArray(packResult) || typeof packResult[0]?.filename !== "string") {
    throw new Error(`npm pack returned an unexpected result: ${packOutput}`);
  }
  tarballPath = path.join(repoRoot, packResult[0].filename);
  const packedFiles = new Set(packResult[0].files.map((entry) => entry.path.replaceAll("\\", "/")));
  for (const required of ["package.json"]) {
    if (!packedFiles.has(required)) throw new Error(`Packed artifact is missing ${required}`);
  }
  for (const requiredPrefix of ["dist/", "framework/"]) {
    if (![...packedFiles].some((file) => file.startsWith(requiredPrefix))) {
      throw new Error(`Packed artifact is missing ${requiredPrefix}**`);
    }
  }

  const installRoot = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-package-install-"));
  const targetRoot = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-package-target-"));
  temporaryRoots.push(installRoot, targetRoot);
  fs.writeFileSync(path.join(installRoot, "package.json"), '{"name":"poimen-package-smoke","private":true}\n');
  run(process.execPath, [npmCli, "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarballPath], { cwd: installRoot });

  const binary = path.join(installRoot, "node_modules", ".bin", process.platform === "win32" ? "poimen.cmd" : "poimen");
  if (!fs.existsSync(binary)) throw new Error("npm did not create the installed poimen binary");
  const binaryEntrypoint = path.join(installRoot, "node_modules", "poimen-cli-local", "dist", "cli.js");
  const version = runInstalledBinary(binary, ["--version"], { cwd: installRoot }).trim();
  if (version !== "0.1.0") throw new Error(`Installed poimen --version returned ${JSON.stringify(version)}`);
  const help = runInstalledBinary(binary, ["--help"], { cwd: installRoot });
  for (const required of ["setup", "config", "repo", "integration"]) {
    if (!help.includes(required)) throw new Error(`Installed poimen --help is missing ${required}`);
  }
  for (const removed of ["\n  init ", "\n  workspace "]) {
    if (help.includes(removed)) throw new Error(`Installed poimen --help exposes removed route: ${removed.trim()}`);
  }

  const before = snapshot(targetRoot);
  const dryRun = run(process.execPath, [binaryEntrypoint, "config", "--agent", "claude-code", "--dry-run"], { cwd: targetRoot });
  const after = snapshot(targetRoot);
  if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error("config --dry-run modified the target repo");
  const installedFramework = path.join(installRoot, "node_modules", "poimen-cli-local", "framework");
  if (!fs.existsSync(installedFramework)) throw new Error("Installed package has no framework directory");

  process.stdout.write(`Package smoke passed: ${path.basename(tarballPath)} installed offline; isolated dry-run made zero writes.\n`);
} finally {
  for (const root of temporaryRoots) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  if (tarballPath) fs.rmSync(tarballPath, { force: true, maxRetries: 5, retryDelay: 50 });
}
