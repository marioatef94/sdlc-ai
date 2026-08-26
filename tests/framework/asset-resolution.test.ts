import { describe, expect, it, afterEach } from "../test-api.js";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cleanup, makeRepo } from "../helpers.js";
import { createFrameworkAssetContext, loadFrameworkAssets } from "../../src/framework/asset-context.js";
import { CliError } from "../../src/types/index.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(HERE, "..", "..");
const CLI = path.join(PACKAGE_ROOT, "dist", "cli.js");

function runCli(args: string[], cwd: string) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", timeout: 30_000 });
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

function repo(): string {
  const r = makeRepo();
  dirs.push(r);
  return r;
}

describe("package asset resolver", () => {
  it("resolves framework assets under local source development (src/**)", () => {
    const assets = loadFrameworkAssets();
    expect(fs.existsSync(assets.frameworkRoot)).toBe(true);
    expect(fs.existsSync(path.join(assets.frameworkRoot, "poimen.yaml"))).toBe(true);
    expect(assets.frameworkVersion).not.toBe("0.0.0");
    expect(fs.existsSync(path.join(assets.frameworkRoot, "workflows", "knowledge-approve.md"))).toBe(true);
    expect(fs.existsSync(path.join(assets.frameworkRoot, "templates", "knowledge", "index.md"))).toBe(true);
  });

  it("resolves identically regardless of the module's starting depth (npm link / npx / dist/** all walk up the same way)", () => {
    // A compiled entry can live arbitrarily deep under dist/**; the resolver
    // must still land on the same package root by walking up ancestors.
    const deepModuleUrl = pathToFileURL(path.join(PACKAGE_ROOT, "dist", "some", "nested", "module.js")).toString();
    const assets = loadFrameworkAssets(deepModuleUrl);
    expect(assets.packageRoot).toBe(PACKAGE_ROOT);
    expect(assets.frameworkRoot).toBe(path.join(PACKAGE_ROOT, "framework"));
  });

  it("never uses the current working directory to locate framework assets", () => {
    // A target application repo that happens to contain its own
    // package.json (and even a same-named, but incomplete, framework/
    // directory) must never be mistaken for the reusable framework source.
    // If cwd were consulted, resolution would pick up this decoy directory
    // and fail (it declares none of the required catalogs); spawning the
    // real CLI with cwd set here proves resolution is cwd-independent.
    const target = repo();
    fs.writeFileSync(path.join(target, "package.json"), JSON.stringify({ name: "unrelated-app" }));
    fs.mkdirSync(path.join(target, "framework"));
    fs.writeFileSync(path.join(target, "framework", "decoy.yaml"), "decoy: true\n");

    const res = runCli(["config", "--agent", "claude-code", "--dry-run"], target);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("Poimen configuration plan for");
    // The decoy directory was never touched or extended.
    expect(fs.readdirSync(path.join(target, "framework"))).toEqual(["decoy.yaml"]);
  });

  it("gives an actionable error when the packaged framework/ directory is missing", () => {
    const brokenInstall = repo();
    fs.writeFileSync(path.join(brokenInstall, "package.json"), JSON.stringify({ name: "broken-install" }));
    expect(() => createFrameworkAssetContext(brokenInstall)).toThrow(CliError);
    expect(() => createFrameworkAssetContext(brokenInstall)).toThrow(/no framework\/ directory/);
  });

  it("throws an actionable error when no ancestor directory contains framework/**", () => {
    const isolated = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-isolated-"));
    dirs.push(isolated);
    const nested = path.join(isolated, "a", "b", "c");
    fs.mkdirSync(nested, { recursive: true });
    // No package.json/framework anywhere above `isolated` guarantees failure
    // only if `isolated` itself is not nested under the real package root —
    // true for a fresh os.tmpdir() subtree.
    expect(() => loadFrameworkAssets(pathToFileURL(path.join(nested, "module.js")).toString())).toThrow(
      /Could not locate the installed Poimen package/,
    );
  });
});
