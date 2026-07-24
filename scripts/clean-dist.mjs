import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(packageRoot, "dist");
if (path.dirname(dist) !== packageRoot || path.basename(dist) !== "dist") {
  throw new Error(`Refusing to clean unexpected build directory: ${dist}`);
}
fs.rmSync(dist, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
