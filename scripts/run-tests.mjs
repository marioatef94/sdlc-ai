import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const packageRoot = path.resolve(import.meta.dirname, "..");
const testRoot = path.join(packageRoot, ".test-dist", "tests");
const requested = process.argv.slice(2).map((value) => value.replaceAll("\\", "/").replace(/^tests\//, "").replace(/\.ts$/, ".js"));
const files = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolute);
    else if (entry.isFile() && entry.name.endsWith(".test.js")) {
      const relative = path.relative(testRoot, absolute).replaceAll("\\", "/");
      if (!requested.length || requested.some((item) => relative === item || relative.endsWith(item))) files.push(absolute);
    }
  }
}
walk(testRoot);
if (!files.length) throw new Error(`No compiled tests matched: ${requested.join(", ") || "tests/**/*.test.ts"}`);

// Isolate per-user state: tests must never read or write the developer's real global
// skill store (POIMEN_HOME) or user-level native agent skill directories (POIMEN_USER_HOME).
const isolated = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-test-env-"));
const windowsCi = process.platform === "win32" && Boolean(process.env.CI);
const ci = Boolean(process.env.CI);
const concurrency = windowsCi ? 2 : 4;
// Shared GitHub runners can be substantially slower than developer machines. The
// timeout is per compiled test file, not per assertion; keep local feedback fast
// while avoiding false failures when a large integration file narrowly exceeds 60s.
const timeout = windowsCi ? 180000 : ci ? 120000 : 60000;
// Check native Git, SQLite and filesystem assumptions before the longer
// Windows integration suite. Keep each test in exactly one batch.
const native = windowsCi && !requested.length
  ? files.filter(file => file.startsWith(path.join(testRoot, "guarded") + path.sep) || file === path.join(testRoot, "goal", "command.test.js"))
  : [];
const batches = native.length ? [native, files.filter(file => !native.includes(file))] : [files];
try {
  for (const batch of batches) {
    if (!batch.length) continue;
    const result = spawnSync(process.execPath, ["--test", ...(process.env.POIMEN_COVERAGE ? ["--experimental-test-coverage", "--test-coverage-include=.test-dist/src/**"] : []), `--test-concurrency=${concurrency}`, `--test-timeout=${timeout}`, ...batch], {
      cwd: packageRoot,
      encoding: "utf8",
      shell: false,
      stdio: "inherit",
      env: { ...process.env, POIMEN_HOME: path.join(isolated, "poimen-home"), POIMEN_USER_HOME: path.join(isolated, "user-home") },
    });
    if (result.status !== 0) {
      process.exitCode = result.status ?? 1;
      break;
    }
  }
} finally {
  fs.rmSync(isolated, { recursive: true, force: true });
}
