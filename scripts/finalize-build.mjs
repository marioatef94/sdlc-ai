import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

// The build wipes dist/, so the CLI entry point is recreated without the executable bit.
// `npm link` / `npm install -g` only set that bit at link time, so a later rebuild of a linked
// source checkout (git pull && npm run build) would leave `poimen` failing with
// "Permission denied". Restore it after every build. POSIX only; Windows uses npm's shims.
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
for (const relative of Object.values(manifest.bin ?? {})) {
  const entry = path.join(packageRoot, relative);
  if (!fs.existsSync(entry)) throw new Error(`Build did not produce the declared bin entry: ${relative}`);
  if (process.platform !== "win32") fs.chmodSync(entry, 0o755);
}
