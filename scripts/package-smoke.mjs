import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = path.resolve(import.meta.dirname, "..");
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error("npm_execpath is unavailable; run this script through npm run test:package");
// npm's CLI is run as a script argument of this Node binary (never through a shell), so it must be an existing JavaScript file.
if (!/\.c?js$/.test(npmCli) || !fs.statSync(npmCli, { throwIfNoEntry: false })?.isFile()) {
  throw new Error(`npm_execpath does not point to npm's JavaScript CLI: ${npmCli}`);
}
const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const packageName = manifest.name;
const packageVersion = manifest.version;
const temporaryRoots = [];
let tarballPath;

function execute(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    encoding: "utf8",
    shell: false,
    env: { ...process.env, ...options.env },
  });
}

function run(command, args, options = {}) {
  const result = execute(command, args, options);
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed (${result.status})\n${result.stdout ?? ""}${result.stderr ?? ""}`,
    );
  }
  return result.stdout ?? "";
}

// Windows runs the npm .cmd shim through cmd.exe, which treats characters such as & | < > ^ % ! " as syntax.
// The shim lives under the temp folder, so refuse any path or argument that cmd.exe could interpret.
function windowsShellCommand(binary, args) {
  for (const value of [binary, ...args]) {
    if (/[&|<>^%!"\r\n]/.test(value)) throw new Error(`Refusing to pass a value with cmd.exe metacharacters to the shell: ${value}`);
  }
  return [path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"), ["/d", "/s", "/c", "call", binary, ...args]];
}

function runInstalledBinary(binary, args, options = {}) {
  if (process.platform !== "win32") return run(binary, args, options);
  const [commandInterpreter, shellArgs] = windowsShellCommand(binary, args);
  return run(commandInterpreter, shellArgs, options);
}

function executeInstalledBinary(binary, args, options = {}) {
  if (process.platform !== "win32") return execute(binary, args, options);
  const [commandInterpreter, shellArgs] = windowsShellCommand(binary, args);
  return execute(commandInterpreter, shellArgs, options);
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
  // When POIMEN_PACKAGE_TARBALL is set (release workflow), verify that exact,
  // already-packed tarball instead of packing again, and leave it in place so the
  // verified bytes are the ones that get published.
  const providedTarball = process.env.POIMEN_PACKAGE_TARBALL;
  let packedFiles;
  if (providedTarball) {
    tarballPath = path.resolve(providedTarball);
    if (!fs.existsSync(tarballPath)) throw new Error(`POIMEN_PACKAGE_TARBALL does not exist: ${tarballPath}`);
    const listing = run("tar", ["-tzf", tarballPath]);
    packedFiles = new Set(listing.split(/\r?\n/).filter(Boolean).map((entry) => entry.replaceAll("\\", "/").replace(/^package\//, "")));
  } else {
    const packOutput = run(process.execPath, [npmCli, "pack", "--json", "--silent", "--ignore-scripts=false"]);
    const packResult = JSON.parse(packOutput);
    if (!Array.isArray(packResult) || typeof packResult[0]?.filename !== "string") {
      throw new Error(`npm pack returned an unexpected result: ${packOutput}`);
    }
    tarballPath = path.join(repoRoot, packResult[0].filename);
    packedFiles = new Set(packResult[0].files.map((entry) => entry.path.replaceAll("\\", "/")));
  }
  for (const required of ["package.json"]) {
    if (!packedFiles.has(required)) throw new Error(`Packed artifact is missing ${required}`);
  }
  for (const requiredPrefix of ["dist/", "framework/"]) {
    if (![...packedFiles].some((file) => file.startsWith(requiredPrefix))) {
      throw new Error(`Packed artifact is missing ${requiredPrefix}**`);
    }
  }
  // Public-artifact hygiene: development records, sources, tests, local state and
  // machine-specific paths must never ship (SEC-13).
  const forbiddenPrefixes = ["framework/architecture/", "src/", "tests/", "scripts/", ".github/", ".poimen-local/", ".test-dist/", "node_modules/"];
  const forbidden = [...packedFiles].filter((file) => forbiddenPrefixes.some((prefix) => file.startsWith(prefix)) || /(^|\/)\.env(\.|$)|\.pem$|\.key$|\.tgz$/.test(file));
  if (forbidden.length) throw new Error(`Packed artifact contains files that must not be published: ${forbidden.join(", ")}`);
  for (const required of ["LICENSE", "README.md", "CHANGELOG.md", "SECURITY.md", "dist/cli.js"]) {
    if (!packedFiles.has(required)) throw new Error(`Packed artifact is missing ${required}`);
  }

  const installRoot = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-package-install-"));
  const targetRoot = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-package-target-"));
  temporaryRoots.push(installRoot, targetRoot);
  // Poimen configures a Git work tree; the smoke target must be one, like a real user repository.
  run("git", ["init", "--quiet", targetRoot], { cwd: targetRoot });
  fs.writeFileSync(path.join(installRoot, "package.json"), '{"name":"poimen-package-smoke","private":true}\n');
  // Cache-first, not cache-only. `npm ci` populates the npm cache from the
  // lockfile's resolved tarball URLs and never fetches registry packuments;
  // this install has no lockfile, so npm must resolve the tarball's semver
  // dependency ranges from those packuments. Under `--offline` that is a
  // guaranteed ENOTCACHED on any cold cache (every CI cache-key miss), which
  // is why past runs needed the cache primed by hand. `--prefer-offline`
  // serves everything the cache already holds and fetches only the missing
  // metadata.
  run(process.execPath, [npmCli, "install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", tarballPath], { cwd: installRoot });

  const binary = path.join(installRoot, "node_modules", ".bin", process.platform === "win32" ? "poimen.cmd" : "poimen");
  if (!fs.existsSync(binary)) throw new Error("npm did not create the installed poimen binary");
  const binaryEntrypoint = path.join(installRoot, "node_modules", packageName, "dist", "cli.js");
  // No machine-specific absolute paths in any shipped text file.
  const installedPackage = path.join(installRoot, "node_modules", packageName);
  const machinePath = /(?:\/Users\/[A-Za-z0-9._-]+\/|\/home\/[a-z][a-z0-9._-]*\/|[A-Za-z]:\\{1,2}Users\\{1,2})/;
  const leaks = [];
  const scan = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== "node_modules") scan(absolute); continue; }
      if (!/\.(js|md|ya?ml|json|toml|mjs|txt)$/.test(entry.name)) continue;
      if (machinePath.test(fs.readFileSync(absolute, "utf8"))) leaks.push(path.relative(installedPackage, absolute));
    }
  };
  scan(installedPackage);
  if (leaks.length) throw new Error(`Packed artifact contains machine-specific absolute paths: ${leaks.join(", ")}`);
  const version = runInstalledBinary(binary, ["--version"], { cwd: installRoot }).trim();
  if (version !== packageVersion) throw new Error(`Installed poimen --version returned ${JSON.stringify(version)}, expected ${JSON.stringify(packageVersion)}`);
  const help = runInstalledBinary(binary, ["--help"], { cwd: installRoot });
  for (const required of ["setup", "config", "repo", "integration", "workspace", "task"]) {
    if (!help.includes(required)) throw new Error(`Installed poimen --help is missing ${required}`);
  }
  for (const removed of ["\n  init "]) {
    if (help.includes(removed)) throw new Error(`Installed poimen --help exposes removed route: ${removed.trim()}`);
  }
  const knowledgeHelp = runInstalledBinary(binary, ["knowledge", "validate", "--help"], { cwd: installRoot });
  if (!knowledgeHelp.includes("--repository-id <registered-repository-id>")) {
    throw new Error("Installed knowledge validate help is missing --repository-id");
  }
  for (const invalid of [["unknown-command"], ["config", "--unknown-option"]]) {
    const result = executeInstalledBinary(binary, invalid, { cwd: installRoot });
    if (result.status === 0) throw new Error(`Installed CLI unexpectedly accepted: ${invalid.join(" ")}`);
  }

  const before = snapshot(targetRoot);
  const dryRun = run(process.execPath, [binaryEntrypoint, "config", "--agent", "claude-code", "--dry-run"], { cwd: targetRoot });
  const after = snapshot(targetRoot);
  if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error("config --dry-run modified the target repo");
  runInstalledBinary(binary, ["config", "--agent=claude-code", "--repo-id", "package-smoke", "--yes"], { cwd: targetRoot });
  const configValidation = JSON.parse(runInstalledBinary(binary, ["config", "validate", "--json"], { cwd: targetRoot }));
  const configFindings = configValidation.findings ?? [];
  const validStructure = ["tracked", "local"].every((code) => configFindings.some((finding) => finding.code === code && finding.status === "valid"));
  const onlyAgentUnavailable = configFindings.filter((finding) => finding.status === "unavailable").every((finding) => String(finding.code).startsWith("agent:"));
  if (!["valid", "unavailable"].includes(configValidation.status) || !validStructure || !onlyAgentUnavailable || configFindings.some((finding) => finding.status === "invalid")) {
    throw new Error(`Installed package schema validation failed: ${JSON.stringify(configValidation)}`);
  }
  const installedFramework = path.join(installRoot, "node_modules", packageName, "framework");
  if (!fs.existsSync(installedFramework)) throw new Error("Installed package has no framework directory");
  for (const relative of [
    "governance/automated-test-lifecycle.md",
    "schemas/testing-report.schema.json",
    "templates/testing-report.json",
    "reporting/render-testing-report.mjs",
  ]) {
    if (!fs.existsSync(path.join(installedFramework, relative))) {
      throw new Error(`Installed package is missing testing runtime asset framework/${relative}`);
    }
    if (!fs.existsSync(path.join(targetRoot, ".poimen", relative))) {
      throw new Error(`Materialized runtime is missing testing asset .poimen/${relative}`);
    }
  }
  const installedWorkspaceKnowledge = fs.readFileSync(path.join(installedFramework, "workflows", "workspace-knowledge.md"), "utf8");
  if (!installedWorkspaceKnowledge.includes("knowledge validate --repository-id <target-repository-id> --json")) {
    throw new Error("Installed package contains stale workspace-member knowledge instructions");
  }

  const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-package-workspace-"));
  temporaryRoots.push(workspaceRoot);
  const controlRoot = path.join(workspaceRoot, "example-workspace");
  const memberRoot = path.join(workspaceRoot, "survey-satisfaction-cdk");
  fs.mkdirSync(controlRoot, { recursive: true });
  fs.mkdirSync(memberRoot, { recursive: true });
  run("git", ["init", "--quiet"], { cwd: controlRoot });
  run("git", ["init", "--quiet"], { cwd: memberRoot });
  fs.mkdirSync(path.join(controlRoot, ".acme"), { recursive: true });
  fs.mkdirSync(path.join(controlRoot, ".acme-project"), { recursive: true });
  fs.mkdirSync(path.join(controlRoot, ".acme-local"), { recursive: true });
  fs.mkdirSync(path.join(memberRoot, "knowledge"), { recursive: true });
  fs.writeFileSync(path.join(controlRoot, ".acme", "manifest.yaml"), `schema_version: 1
engine: { id: poimen, cli_package: ${packageName}, cli_version: ${packageVersion}, framework_version: ${packageVersion} }
namespace: { id: acme, display_name: Acme, locked: true }
paths: { runtime: .acme, project: .acme-project, local: .acme-local, tasks: .acme-local/tasks }
commands: { skill_prefix: acme }
identity: { mode: workspace, repo: { id: example-workspace }, workspace: { id: example-workspace-group, role: root } }
`);
  fs.writeFileSync(path.join(controlRoot, ".acme-project", "project.yaml"), `mode: workspace
repo: { id: example-workspace }
workspace:
  id: example-workspace-group
  role: root
  repos:
    - id: survey-satisfaction-cdk
      enabled: true
      knowledge: { initialization_status: knowledge-drafted, placement_policy: target-repo }
`);
  fs.writeFileSync(path.join(controlRoot, ".acme-local", "config.yaml"), `repo_connections:
  survey-satisfaction-cdk: { path: ${JSON.stringify(memberRoot)} }
`);
  fs.writeFileSync(path.join(memberRoot, "knowledge", "index.md"), "# Survey satisfaction knowledge\n");
  if (fs.existsSync(path.join(memberRoot, ".acme-project"))) throw new Error("Package fixture incorrectly configured the member repository");

  const installedValidation = JSON.parse(runInstalledBinary(binary, [
    "knowledge", "validate", "--repository-id", "survey-satisfaction-cdk", "--json",
  ], { cwd: controlRoot }));
  const sourceValidation = JSON.parse(run(process.execPath, [
    path.join(repoRoot, "dist", "cli.js"), "knowledge", "validate", "--repository-id", "survey-satisfaction-cdk", "--json",
  ], { cwd: controlRoot }));
  for (const result of [installedValidation, sourceValidation]) {
    if (result.status !== "valid" || result.target_repository_id !== "survey-satisfaction-cdk" || result.validation_ran !== true) {
      throw new Error(`Workspace-member package validation returned an unexpected result: ${JSON.stringify(result)}`);
    }
    if (!result.target_knowledge_root.replaceAll("\\", "/").endsWith("survey-satisfaction-cdk/knowledge")) {
      throw new Error(`Workspace-member package validation targeted the wrong knowledge root: ${result.target_knowledge_root}`);
    }
  }
  if (JSON.stringify(installedValidation) !== JSON.stringify(sourceValidation)) {
    throw new Error("Installed and source CLI workspace-member validation results differ");
  }

  // Record the runtime dependency tree that was actually exercised. The smoke
  // install resolves the packed manifest's semver ranges fresh, so these
  // versions are an observed result rather than a lockfile guarantee: state
  // them in the evidence line instead of implying a determinism this install
  // does not provide.
  const resolvedDependencies = Object.keys(manifest.dependencies ?? {}).sort().map((dependency) => {
    const installedManifest = path.join(installRoot, "node_modules", dependency, "package.json");
    if (!fs.existsSync(installedManifest)) {
      throw new Error(`Installed package is missing declared runtime dependency ${dependency}`);
    }
    return `${dependency}@${JSON.parse(fs.readFileSync(installedManifest, "utf8")).version}`;
  });

  process.stdout.write(`Package smoke passed: ${path.basename(tarballPath)} installed from the packed tarball (cache-first); resolved runtime dependencies: ${resolvedDependencies.join(", ")}; testing report assets materialized; workspace-member validation and isolated dry-run succeeded.\n`);
} finally {
  for (const root of temporaryRoots) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  if (tarballPath && !process.env.POIMEN_PACKAGE_TARBALL) fs.rmSync(tarballPath, { force: true, maxRetries: 5, retryDelay: 50 });
}
