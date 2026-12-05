import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Deps, FrameworkContext } from "../src/types/index.js";
import { snapshotDir } from "../src/utils/filesystem.js";
import { createFrameworkAssetContext } from "../src/framework/asset-context.js";
import { loadFramework } from "../src/config/framework-loader.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The real, installed framework tree — read-only; tests never mutate it directly. */
export const FRAMEWORK_SRC = path.resolve(HERE, "..", "framework");

/**
 * Create an isolated, empty temporary target application repo. Framework
 * assets are never copied in here: config/init must work against a bare
 * application repo, loading reusable definitions from the installed
 * package instead.
 */
export function makeRepo(): string {
  const root = makePlainDir();
  const result = spawnSync("git", ["-C", root, "init", "-q"], { encoding: "utf8", shell: false });
  if (result.status !== 0) throw new Error(`git init failed in test fixture: ${result.stderr}`);
  return root;
}

/** Create `dir` (if needed) and make it its own Git repository top level. */
export function initRepoAt(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const result = spawnSync("git", ["-C", dir, "init", "-q"], { encoding: "utf8", shell: false });
  if (result.status !== 0) throw new Error(`git init failed in test fixture: ${result.stderr}`);
  return dir;
}

/** An empty temporary directory that is deliberately NOT a Git repository. */
export function makePlainDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "poimen-test-"));
}

/**
 * Build a FrameworkContext over an isolated, mutable copy of the real
 * framework/** tree — for tests that simulate a broken/incomplete
 * installation (a missing renderer, a missing source contract, ...) without
 * touching the real package the rest of the suite resolves against.
 */
export function makeFrameworkFixture(mutate?: (packageRoot: string) => void): { packageRoot: string; ctx: FrameworkContext } {
  const packageRoot = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-framework-"));
  fs.cpSync(FRAMEWORK_SRC, path.join(packageRoot, "framework"), { recursive: true });
  fs.writeFileSync(path.join(packageRoot, "package.json"), JSON.stringify({ name: "poimen-test-fixture", version: "0.0.0-test" }));
  mutate?.(packageRoot);
  return { packageRoot, ctx: loadFramework(createFrameworkAssetContext(packageRoot)) };
}

export interface TestDeps {
  deps: Deps;
  output: string[];
  errors: string[];
}

export function makeDeps(overrides: Partial<Deps> = {}): TestDeps {
  const output: string[] = [];
  const errors: string[] = [];
  const deps: Deps = {
    confirm: async () => true,
    isInteractive: () => true,
    now: () => "2026-07-09T12:00:00Z",
    probeVersion: () => ({ ok: false, output: "not installed (test default)" }),
    out: (l) => output.push(l),
    err: (l) => errors.push(l),
    ...overrides,
  };
  return { deps, output, errors };
}

export function snapshot(dir: string): Map<string, string> {
  return snapshotDir(dir);
}

export function snapshotsEqual(a: Map<string, string>, b: Map<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

export function cleanup(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}
