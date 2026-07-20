import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { stringify as stringifyYaml, parse as parseYaml } from "yaml";
import { sha256 } from "../utils/hashing.js";

export const scanScopes = ["full", "business", "technical", "feature", "targeted"] as const;
export const scanDepths = ["inventory", "standard", "deep"] as const;
export type ScanScope = typeof scanScopes[number];
export type ScanDepth = typeof scanDepths[number];
export type InitializationStage = "registered" | "evidence-prepared" | "taxonomy-proposed" | "taxonomy-approved" | "knowledge-drafted" | "knowledge-reviewed" | "initialized" | "incomplete" | "blocked" | "stale" | "conflicted";

export interface RepositoryInitOptions {
  agent?: string; scan?: ScanScope; depth?: ScanDepth; feature?: string; targets?: string[];
  status?: boolean; resume?: boolean; refresh?: boolean; approveTaxonomy?: boolean;
  approveKnowledge?: boolean; session?: string; approvedBy?: string; sourceReference?: string;
}

export interface SourceSnapshot { commit: string; reference: string; git_status: string[]; untracked_files: string[]; tracked_fingerprint: string; }

const exclusions = new Set([".git", "node_modules", "dist", "build", "coverage", ".next", ".cache"]);

function git(root: string, args: string[]): string {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", shell: false, timeout: 10_000 });
  return result.status === 0 ? result.stdout.trim() : "";
}

export function snapshotSource(root: string): SourceSnapshot {
  const commit = git(root, ["rev-parse", "HEAD"]) || "UNBORN";
  const reference = git(root, ["symbolic-ref", "--short", "-q", "HEAD"]) || commit;
  const git_status = git(root, ["status", "--short", "--untracked-files=all"]).split(/\r?\n/).filter(Boolean);
  const untracked_files = git(root, ["ls-files", "--others", "--exclude-standard"]).split(/\r?\n/).filter(Boolean).sort();
  const tracked = git(root, ["ls-files", "-s"]).split(/\r?\n/).filter(Boolean).sort();
  return { commit, reference, git_status, untracked_files, tracked_fingerprint: sha256(tracked.join("\n")) };
}

function inventory(root: string, depth: ScanDepth, targets: string[]): Array<{ path: string; type: "file" | "directory"; fingerprint?: string }> {
  const result: Array<{ path: string; type: "file" | "directory"; fingerprint?: string }> = [];
  const maxDepth = depth === "inventory" ? 2 : depth === "standard" ? 4 : 12;
  const visit = (abs: string, rel: string, level: number) => {
    if (level > maxDepth) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (exclusions.has(entry.name)) continue;
      const childRel = path.posix.join(rel.replaceAll("\\", "/"), entry.name);
      if (targets.length && !targets.some(t => childRel === t || childRel.startsWith(`${t}/`) || t.startsWith(`${childRel}/`))) continue;
      const child = path.join(abs, entry.name);
      if (entry.isDirectory()) { result.push({ path: childRel, type: "directory" }); visit(child, childRel, level + 1); }
      else if (entry.isFile()) { const size = fs.statSync(child).size; result.push({ path: childRel, type: "file", fingerprint: size <= 5_000_000 ? sha256(fs.readFileSync(child).toString("base64")) : sha256(`size:${size}`) }); }
    }
  };
  visit(root, "", 1); return result;
}

export function validateInitOptions(options: RepositoryInitOptions): Required<Pick<RepositoryInitOptions, "scan" | "depth">> {
  const scan = options.scan ?? "full"; const depth = options.depth ?? "standard";
  if (!scanScopes.includes(scan)) throw new Error(`Invalid scan scope "${scan}".`);
  if (!scanDepths.includes(depth)) throw new Error(`Invalid scan depth "${depth}".`);
  if (scan === "feature" && !options.feature) throw new Error("Feature scan requires --feature <selector>.");
  if (scan === "targeted" && !(options.targets?.length)) throw new Error("Targeted scan requires at least one --target <selector>.");
  if (options.feature && scan !== "feature") throw new Error("--feature is valid only with --scan feature.");
  return { scan, depth };
}

export function buildEvidence(repositoryId: string, root: string, scope: ScanScope, depth: ScanDepth, feature?: string, targets: string[] = []) {
  const source = snapshotSource(root);
  // A semantic feature is intentionally not a path filter. Only explicit targets narrow
  // deterministic inventory; the selected native agent discovers feature-relevant paths.
  const selectedTargets = scope === "targeted" ? targets.map(t => t.replaceAll("\\", "/").replace(/^\.\//, "")) : [];
  const entries = inventory(root, depth, selectedTargets).map((item, index) => ({ id: `${repositoryId}.evidence.${String(index + 1).padStart(4, "0")}`, repository_id: repositoryId, source_type: item.type === "file" ? "source-file" : "directory", relative_path: item.path, source_commit: source.commit, ...(item.fingerprint ? { fingerprint: item.fingerprint } : {}), inspection_status: depth === "inventory" ? "inventoried" : "available-for-agent-inspection", classification: "CONFIRMED" }));
  return { schema_version: 1, repository_id: repositoryId, source, scan: { scope, depth, ...(feature ? { feature_description: feature } : {}), targets: selectedTargets }, exclusions: [...exclusions].sort(), entries };
}

export function sessionId(repositoryId: string, source: SourceSnapshot, scope: string, depth: string, selector = ""): string {
  return `${repositoryId}-${sha256(`${source.commit}\n${source.tracked_fingerprint}\n${scope}\n${depth}\n${selector}`).slice(0, 12)}`;
}

export function readYamlIfExists(file: string): any | undefined { return fs.existsSync(file) ? parseYaml(fs.readFileSync(file, "utf8")) : undefined; }
export function yaml(value: unknown): string { return stringifyYaml(value, { lineWidth: 100 }); }
