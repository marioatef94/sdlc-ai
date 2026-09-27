import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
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

const windowsCi = process.platform === "win32" && Boolean(process.env.CI);
const concurrency = windowsCi ? 2 : 4;
const timeout = windowsCi ? 120000 : 60000;
const result = spawnSync(process.execPath, ["--test", `--test-concurrency=${concurrency}`, `--test-timeout=${timeout}`, ...files], {
  cwd: packageRoot,
  encoding: "utf8",
  shell: false,
  stdio: "inherit",
});
process.exitCode = result.status ?? 1;
