// Temporary cross-platform command-level end-to-end check for the packed Poimen CLI.
// Modes: commands | upgrade-prepare | upgrade-verify | mutate | package-temp
// Env: E2E_ROOT (scratch root), E2E_PREFIX (npm prefix dir that holds node_modules/poimen), E2E_EXPECT_VERSION.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

const mode = process.argv[2];
const root = path.resolve(process.env.E2E_ROOT ?? "");
const prefix = path.resolve(process.env.E2E_PREFIX ?? "");
const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const DANGEROUS = "poimen e2e & (test) 'q' %PATH% ü";
const work = path.join(root, "work");
const fixture = path.join(work, DANGEROUS);
const sandboxHome = path.join(root, "home");
const poimenHome = path.join(work, "poimen-home");
const cli = path.join(prefix, "node_modules", "poimen", "dist", "cli.js");
const USER_EDIT = "E2E user edit outside managed markers.";
const MARKER_SENTENCE = "E2E upgrade marker sentence for beta.2.";
const gitIdentity = ["-c", "user.name=T", "-c", "user.email=t@example.invalid"];

let pass = 0, fail = 0;
const failures = [];
const env = () => ({ ...process.env, NO_COLOR: "1", POIMEN_HOME: poimenHome, HOME: sandboxHome, USERPROFILE: sandboxHome, CLAUDECODE: "", CODEX_THREAD_ID: "", CODEX_SANDBOX: "", GEMINI_CLI: "", CLAUDE_CODE_ENTRYPOINT: "" });
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "").replace(/\r\n/g, "\n");

function record(name, ok, detail) {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; failures.push(name); console.log(`FAIL ${name}\n    ${String(detail).slice(0, 1500).replace(/\n/g, "\n    ")}`); }
}
function exec(command, args, options = {}) {
  const r = spawnSync(command, args, { cwd: options.cwd ?? fixture, encoding: "utf8", shell: false, input: "", env: { ...env(), ...options.env } });
  return { status: r.status, out: strip(`${r.stdout ?? ""}${r.stderr ?? ""}`), error: r.error };
}
const poimen = (args, options) => exec(process.execPath, [cli, ...args], options);
function chk(name, want, re, args, options) {
  const r = poimen(args, options);
  const ok = r.status === want && (!re || re.test(r.out));
  record(name, ok, `exit ${r.status}, wanted ${want}, pattern ${re}${r.error ? `, spawn error ${r.error.message}` : ""}\n${r.out}`);
  return r;
}
function git(args, cwd = fixture) {
  const r = exec("git", [...gitIdentity, ...args], { cwd });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.out}`);
  return r.out;
}
function tree(dir) {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); out.push(path.relative(dir, p)); if (e.isDirectory()) walk(p); } };
  if (fs.existsSync(dir)) walk(dir);
  return out.sort();
}
function makeFixture() {
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(fixture, { recursive: true });
  fs.mkdirSync(sandboxHome, { recursive: true });
  git(["init", "-q", "-b", "main"]);
  fs.writeFileSync(path.join(fixture, "package.json"), '{"name":"plain"}\n');
  fs.writeFileSync(path.join(fixture, "README.md"), "# plain\n");
  git(["add", "-A"]);
  git(["commit", "-qm", "init"]);
}
function finish() {
  console.log(`\npass=${pass} fail=${fail}`);
  if (fail) console.log(`FAILED: ${failures.join(" | ")}`);
  process.exit(fail ? 1 : 0);
}

if (!fs.existsSync(cli) && mode !== "package-temp" && mode !== "mutate") { console.error(`CLI not found: ${cli}`); process.exit(2); }

if (mode === "commands") {
  makeFixture();
  console.log(`fixture: ${fixture}`);
  const parent = tree(root);
  const ver = process.env.E2E_EXPECT_VERSION ?? "0.1.0-beta.1";
  chk("version", 0, new RegExp(ver.replaceAll(".", "\\.")), ["--version"]);
  chk("help", 0, /Usage: poimen/, ["--help"]);
  for (const c of ["setup", "upgrade", "status", "workspace", "task", "repo", "agent", "integration", "config", "knowledge", "context"]) chk(`help ${c}`, 0, new RegExp(`Usage: poimen ${c}`), [c, "--help"]);
  chk("unknown command", 1, /Unknown command 'nope'.*poimen --help/s, ["nope"]);
  chk("unknown option", 1, /Unknown option '--bogus'/, ["status", "--bogus"]);
  chk("missing required option", 1, /Required option '--task/, ["task", "summary"]);

  chk("status unconfigured", 0, /setup|Not configured|not configured/, ["status"]);
  chk("config dashboard unconfigured", 1, /poimen setup/, ["config"]);
  chk("setup non-tty", 1, /interactive terminal/, ["setup"]);
  chk("task summary unconfigured", 1, /configured/, ["task", "summary", "--task", "T-1"]);
  const before = tree(fixture).join("\n");
  chk("config dry-run", 0, /Dry run: no files were changed/, ["config", "--agent", "claude-code", "--agent", "codex", "--repo-id", "plain", "--dry-run"]);
  record("config dry-run wrote nothing", tree(fixture).join("\n") === before, "fixture changed");
  chk("config infers identity", 0, /Confidence: high/, ["config", "--agent", "claude-code", "--dry-run"]);
  chk("config apply", 0, /Applied|already match/, ["config", "--agent", "claude-code", "--agent", "codex", "--repo-id", "plain", "--yes"]);
  chk("config idempotent", 0, /already match/, ["config", "--agent", "claude-code", "--agent", "codex", "--repo-id", "plain", "--yes"]);
  const v = poimen(["config", "validate", "--json"]);
  let status;
  try { status = JSON.parse(v.out); } catch { /* reported below */ }
  const findings = status?.findings ?? [];
  record("config validate", v.status === 0 && ["valid", "unavailable"].includes(status?.status) && !findings.some((f) => f.status === "invalid"), `exit ${v.status}\n${v.out}`);
  chk("status configured", 0, /NEXT ACTION/, ["status"]);
  chk("agent list", 0, /claude-code/, ["agent", "list"]);
  chk("agent status", 0, /Codex|codex/, ["agent", "status"]);
  chk("agent add unsupported", 1, /not supported/, ["agent", "add", "cursor", "--yes"]);
  chk("agent add gemini dry-run", 0, /\.gemini[\\/]+commands[\\/]+poimen-requirements\.toml|\.gemini/, ["agent", "add", "gemini-cli", "--dry-run"]);
  record("gemini dry-run wrote nothing native", !fs.existsSync(path.join(fixture, ".gemini")), ".gemini exists");
  chk("profile list", 0, /PROFILE/, ["profile", "list"]);
  chk("workspace readiness (BLOCKED: no agent CLI on runner)", 1, /Workspace Readiness.*BLOCKED/s, ["workspace", "readiness"]);
  chk("knowledge status", 0, /./s, ["knowledge", "status"]);
  chk("knowledge validate (no knowledge)", 1, /missing|INVALID/, ["knowledge", "validate"]);
  chk("lifecycle select full", 0, /"kind":"full"/, ["lifecycle", "select", "--phase", "full", "--mode", "auto"]);
  chk("approve refuses inside agent session", 1, /coding-agent session/, ["approve", "--task", "T-1", "--approve", "--decided-by", "A Human", "--source-reference", "r"], { env: { CLAUDECODE: "1" } });
  chk("upgrade dry-run current", 0, /0 potential|potential managed-file/, ["upgrade", "--workspace", fixture, "--dry-run"]);

  git(["add", "-A"]);
  git(["commit", "-qm", "poimen setup"]);
  chk("task summary unknown task", 1, /Task T-1 has no manifest/, ["task", "summary", "--task", "T-1"]) ;
  chk("branch dry-run", 0, /ready/, ["task", "branch", "--task", "T-1", "--branch", "poimen-t1", "--dry-run"]);
  chk("branch bad name", 1, /Invalid task branch/, ["task", "branch", "--task", "T-1", "--branch", "bad..name"]);
  chk("branch leading dash", 1, /Invalid task branch/, ["task", "branch", "--task", "T-1", "--branch=-evil"]);
  chk("branch create", 0, /ready in 1/, ["task", "branch", "--task", "T-1", "--branch", "poimen-t1"]);
  chk("branch name collision", 1, /already exists/, ["task", "branch", "--task", "T-9", "--branch", "poimen-t1"]);

  record("nothing written outside fixture/POIMEN_HOME", tree(root).filter((p) => !p.startsWith(`work${path.sep}${DANGEROUS}`) && !p.startsWith(`work${path.sep}poimen-home`) && p !== `work${path.sep}${DANGEROUS}` && p !== `work${path.sep}poimen-home`).join("|") === parent.filter((p) => !p.startsWith(`work${path.sep}${DANGEROUS}`)).join("|"), tree(root).join("\n"));
  record("sandbox HOME untouched", tree(sandboxHome).length === 0, tree(sandboxHome).join("\n"));
  finish();
}

if (mode === "upgrade-prepare") {
  makeFixture();
  chk("beta.1 setup", 0, /Applied|already match/, ["config", "--agent", "claude-code", "--agent", "codex", "--repo-id", "plain", "--yes"]);
  const agents = path.join(fixture, "AGENTS.md");
  fs.appendFileSync(agents, `\n${USER_EDIT}\n`);
  const tasks = path.join(fixture, ".poimen", "workflows", "tasks.md");
  record("beta.1 managed file lacks marker sentence", fs.existsSync(tasks) && !fs.readFileSync(tasks, "utf8").includes(MARKER_SENTENCE), "tasks.md missing or already contains marker");
  record("user edit present", fs.readFileSync(agents, "utf8").includes(USER_EDIT), "edit missing");
  finish();
}

if (mode === "mutate") {
  const f = path.join(repoRoot, "framework", "workflows", "tasks.md");
  fs.appendFileSync(f, `\n${MARKER_SENTENCE}\n`);
  const pkgFile = path.join(repoRoot, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
  pkg.version = "0.1.0-beta.2";
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log("mutated framework/workflows/tasks.md and package.json version (working tree only)");
  process.exit(0);
}

if (mode === "upgrade-verify") {
  const agents = path.join(fixture, "AGENTS.md");
  const tasks = path.join(fixture, ".poimen", "workflows", "tasks.md");
  chk("installed version is beta.2", 0, /^0\.1\.0-beta\.2$/m, ["--version"]);
  const agentsBefore = fs.readFileSync(agents);
  const tasksBefore = fs.readFileSync(tasks);
  const dry = chk("upgrade --dry-run lists tasks.md", 0, /\.poimen[\\/]workflows[\\/]tasks\.md/, ["upgrade", "--workspace", fixture, "--dry-run"]);
  record("dry-run left tasks.md byte-identical", Buffer.compare(tasksBefore, fs.readFileSync(tasks)) === 0, dry.out);
  record("dry-run left AGENTS.md byte-identical", Buffer.compare(agentsBefore, fs.readFileSync(agents)) === 0, dry.out);
  chk("upgrade --yes", 0, /./s, ["upgrade", "--workspace", fixture, "--yes"]);
  record("managed file updated", fs.readFileSync(tasks, "utf8").includes(MARKER_SENTENCE), "marker sentence absent from .poimen/workflows/tasks.md");
  record("user edit preserved", fs.readFileSync(agents, "utf8").includes(USER_EDIT), fs.readFileSync(agents, "utf8"));
  chk("--version after upgrade", 0, /^0\.1\.0-beta\.2$/m, ["--version"]);
  chk("status after upgrade", 0, /NEXT ACTION/, ["status"]);
  chk("upgrade idempotent", 0, /0 potential|potential managed-file|up to date|Nothing/i, ["upgrade", "--workspace", fixture, "--dry-run"]);
  finish();
}

if (mode === "package-temp") {
  const npmCli = [process.env.npm_execpath, path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"), path.join(path.dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js")].find((p) => p && fs.existsSync(p));
  if (!npmCli) { console.error("npm cli not found"); process.exit(2); }
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-ptemp-"));
  const run = (tempDir) => {
    fs.mkdirSync(tempDir, { recursive: true });
    const e = { ...process.env, TEMP: tempDir, TMP: tempDir, TMPDIR: tempDir };
    const r = spawnSync(process.execPath, [npmCli, "run", "test:package"], { cwd: repoRoot, encoding: "utf8", shell: false, env: e });
    return { status: r.status, out: strip(`${r.stdout ?? ""}${r.stderr ?? ""}`) };
  };
  if (process.platform === "win32") {
    const bad = run(path.join(base, "tmp & dangerous"));
    record("win32 TEMP with & fails with metacharacter refusal", bad.status !== 0 && /cmd\.exe metacharacters/.test(bad.out), `exit ${bad.status}\n${bad.out.slice(-1500)}`);
    const good = run(path.join(base, "normal temp"));
    record("win32 normal TEMP passes", good.status === 0, `exit ${good.status}\n${good.out.slice(-1500)}`);
  } else {
    const r = run(path.join(base, "tmp with spaces & amp"));
    record("TMPDIR with spaces and & passes", r.status === 0, `exit ${r.status}\n${r.out.slice(-1500)}`);
  }
  finish();
}
console.error(`unknown mode ${mode}`);
process.exit(2);
