import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { CliError } from "../types/index.js";
import { normalizeEol } from "../utils/eol.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

/**
 * The installed package's reusable framework assets. Never resolved via the
 * current working directory — only via the location of this module itself,
 * so it works identically for local source development, `npm link`, a
 * globally installed package, `npx`, and compiled code under dist/**.
 */
export interface FrameworkAssetContext {
  /** Absolute root of the installed poimen package (contains package.json, dist/, framework/). */
  packageRoot: string;
  /** Absolute root of the reusable framework asset tree (packageRoot/framework). */
  frameworkRoot: string;
  /** framework/poimen.yaml's declared version (independent of the CLI/package version). */
  frameworkVersion: string;
  /** Read a framework-relative file as text (throws CliError if missing). */
  readText(relativePath: string): string;
  /** Resolve a framework-relative path to an absolute path (does not check existence). */
  resolve(relativePath: string): string;
}

/**
 * Historical framework content still references its old on-disk location as
 * `.poimen/<path>` (e.g. `descriptor: .poimen/adapters/claude-code/adapter.yaml`).
 * Rather than blindly rewriting every reference inside that content, a leading
 * `.poimen/` segment is treated as the framework root itself.
 */
function stripLegacyPrefix(relativePath: string): string {
  if (relativePath === ".poimen") return ".";
  if (relativePath.startsWith(".poimen/")) return relativePath.slice(".poimen/".length);
  return relativePath;
}

function readFrameworkVersion(frameworkRoot: string): string {
  const abs = path.join(frameworkRoot, "poimen.yaml");
  if (!fs.existsSync(abs)) return "0.0.0";
  try {
    const doc = readBoundedYaml(abs) as Record<string, any>;
    return String(doc?.poimen?.version ?? "0.0.0");
  } catch {
    return "0.0.0";
  }
}

/** Build a FrameworkAssetContext from an explicit package root (pure; safe for tests). */
export function createFrameworkAssetContext(packageRoot: string): FrameworkAssetContext {
  const frameworkRoot = path.join(packageRoot, "framework");
  if (!fs.existsSync(frameworkRoot)) {
    throw new CliError(
      `Poimen package installation is broken: no framework/ directory found at ${frameworkRoot}.\n` +
        "This indicates framework/** was not included in the installed package.",
    );
  }

  function resolve(relativePath: string): string {
    return path.join(frameworkRoot, stripLegacyPrefix(relativePath));
  }

  function readText(relativePath: string): string {
    const abs = resolve(relativePath);
    if (!fs.existsSync(abs)) throw new CliError(`Referenced framework file missing: ${relativePath}`);
    return normalizeEol(fs.readFileSync(abs, "utf8"));
  }

  return {
    packageRoot,
    frameworkRoot,
    frameworkVersion: readFrameworkVersion(frameworkRoot),
    readText,
    resolve,
  };
}

/** Walk up from `startDir` until a directory containing both package.json and framework/ is found. */
function locatePackageRoot(startDir: string): string {
  let dir = startDir;
  for (;;) {
    if (fs.existsSync(path.join(dir, "package.json")) && fs.existsSync(path.join(dir, "framework"))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new CliError(
        "Could not locate the installed Poimen package's framework/** assets.\n" +
          "Searched every ancestor directory of the running poimen module for one containing both " +
          "package.json and framework/. This indicates a broken installation, not a target-repo problem.",
      );
    }
    dir = parent;
  }
}

/**
 * Production resolver: locates the installed package root from the URL of
 * the running module (never from process.cwd()).
 */
export function loadFrameworkAssets(moduleUrl: string = import.meta.url): FrameworkAssetContext {
  const startDir = path.dirname(fileURLToPath(moduleUrl));
  const packageRoot = locatePackageRoot(startDir);
  return createFrameworkAssetContext(packageRoot);
}
