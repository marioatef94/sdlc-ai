import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { FrameworkContext, PlanEntry, TargetRepoContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { renderTokens, runtimePath } from "../framework/paths.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { sameText } from "../utils/eol.js";

interface RuntimeInventory {
  runtime_inventory_version: number;
  include: string[];
}

const RENDERED_EXTENSIONS = new Set([".md", ".yaml", ".yml", ".txt", ".json"]);

function loadInventory(ctx: FrameworkContext): RuntimeInventory {
  return parseYaml(ctx.readText("materialization/runtime-inventory.yaml")) as RuntimeInventory;
}

/** Recursively list every file under a framework-relative directory (never the CWD). */
function listFrameworkFiles(ctx: FrameworkContext, relDir: string): string[] {
  const abs = path.join(ctx.frameworkRoot, relDir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  const walk = (dir: string, relBase: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), rel);
      else out.push(rel);
    }
  };
  walk(abs, relDir);
  return out;
}

/** Resolve the runtime-inventory "include" list to concrete framework-relative file paths. */
function resolveIncludedFiles(ctx: FrameworkContext, inventory: RuntimeInventory): string[] {
  const files: string[] = [];
  for (const entry of inventory.include) {
    if (entry.endsWith("/**")) files.push(...listFrameworkFiles(ctx, entry.slice(0, -3)));
    else if (ctx.exists(entry)) files.push(entry);
  }
  return files;
}

function planFrameworkFile(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, relFile: string, reason: string): PlanEntry {
  const raw = ctx.readText(relFile);
  const ext = path.extname(relFile);
  const rendered = RENDERED_EXTENSIONS.has(ext) ? renderTokens(raw, ns, relFile) : raw;
  const outRel = runtimePath(ns, relFile);
  const existing = readTextIfExists(path.join(target.root, outRel));
  if (sameText(existing, rendered)) return { path: outRel, owner: "core", action: "NO_CHANGE", reason: "runtime snapshot file already matches" };
  return { path: outRel, owner: "core", action: existing === undefined ? "CREATE" : "UPDATE", reason, desiredContent: rendered };
}

export function planProfileSnapshot(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, profileId: string): PlanEntry[] {
  return listFrameworkFiles(ctx, `profiles/${profileId}`).map(relFile =>
    planFrameworkFile(ctx, target, ns, relFile, `runtime snapshot (enabled profile ${profileId}): ${relFile}`));
}

/**
 * Plan the compact runtime snapshot under `.<namespace>/`: the runtime
 * manifest plus every file declared in the runtime-inventory contract, plus
 * (dynamically) every enabled technology profile and selected adapter's runtime files. Content is
 * rendered through the namespace token resolver before comparison/write.
 */
export function planRuntimeSnapshot(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  manifestRelPath: string,
  manifestContent: string,
  enabledProfiles: string[],
  enabledAdapters: string[] = [],
): PlanEntry[] {
  const entries: PlanEntry[] = [];

  const existingManifest = readTextIfExists(path.join(target.root, manifestRelPath));
  entries.push(
    existingManifest === manifestContent
      ? { path: manifestRelPath, owner: "core", action: "NO_CHANGE", reason: "runtime manifest already matches" }
      : {
          path: manifestRelPath,
          owner: "core",
          action: existingManifest === undefined ? "CREATE" : "UPDATE",
          reason: "namespace bootstrap authority",
          desiredContent: manifestContent,
        },
  );

  const inventory = loadInventory(ctx);
  for (const relFile of resolveIncludedFiles(ctx, inventory)) {
    entries.push(planFrameworkFile(ctx, target, ns, relFile, `runtime snapshot: ${relFile}`));
  }
  for (const profileId of enabledProfiles) {
    entries.push(...planProfileSnapshot(ctx, target, ns, profileId));
  }
  for (const adapterId of enabledAdapters) {
    for (const relFile of listFrameworkFiles(ctx, `adapters/${adapterId}`)) {
      entries.push(planFrameworkFile(ctx, target, ns, relFile, `runtime snapshot (enabled adapter ${adapterId}): ${relFile}`));
    }
  }
  for (const retired of ["workflows/init.md", "workflows/review.md"]) {
    const retiredPath = runtimePath(ns, retired);
    const existing = readTextIfExists(path.join(target.root, retiredPath));
    if (existing === undefined) continue;
    const retiredId = path.basename(retired, ".md");
    const managedFrontmatter = new RegExp(`^---\\r?\\n[\\s\\S]*?^workflow:\\s*${retiredId}\\s*$[\\s\\S]*?^---$`, "m");
    entries.push(managedFrontmatter.test(existing)
      ? { path: retiredPath, owner: "core", action: "DELETE", reason: `remove retired Poimen-managed ${retiredId} workflow contract` }
      : { path: retiredPath, owner: "core", action: "CONFLICT", reason: `retired ${retiredId} workflow path is not a recognizable Poimen-managed contract; refusing to delete` });
  }
  return entries;
}
