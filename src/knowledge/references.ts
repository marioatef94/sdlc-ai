import * as fs from "node:fs";
import * as path from "node:path";
import { resolveRepositoryFile } from "../context/repository-router.js";
import type { ContextDiagnostic } from "../context/types.js";
import { adoptionIndexRelative, normalizeSourceDirectory, readAdoptionIndex, type AdoptedEntry } from "./adoption.js";
import { readAdoptionApprovals, type AdoptedApprovalRecord } from "./adoption-approval.js";

export interface ReferenceSource {
  controlRoot: string;
  projectDir: string;
  repoRoot: string;
  repoId: string;
  knowledgeRoot: string;
}

/** Only indexed Markdown under declared source directories. No linked ancestors or managed paths. */
export function referenceFile(source: ReferenceSource, relative: string, directories: readonly string[]): string {
  const segments = relative.split("/");
  if (!/\.(md|markdown)$/i.test(relative) || relative.includes("\\") || segments.some(segment => !segment || segment.startsWith("."))) {
    throw new Error("Invalid adopted Markdown path.");
  }
  const directory = directories.find(dir => relative.startsWith(dir + "/"));
  if (!directory || normalizeSourceDirectory(source.repoRoot, directory) !== directory) throw new Error("Reference outside its adopted source directory.");
  const root = fs.realpathSync.native(source.repoRoot);
  const file = resolveRepositoryFile(root, relative);
  if (file !== path.join(root, relative) || !fs.lstatSync(file).isFile()) throw new Error("Adopted document must be a regular file without symlinks.");
  if (!path.relative(source.knowledgeRoot, file).startsWith(".." + path.sep)) throw new Error("Canonical knowledge cannot be adopted as a reference.");
  return file;
}

export function adoptedReferences(source: ReferenceSource, diagnostics: ContextDiagnostic[]) {
  const { controlRoot, projectDir, repoId } = source;
  const references: { entry: AdoptedEntry; file: string; approved: boolean; approval?: AdoptedApprovalRecord; directories: string[] }[] = [];
  const report = (state: "blocked" | "stale", relative_path: string, error: unknown) => diagnostics.push({
    state, repo_id: repoId, relative_path, reasons: [error instanceof Error ? error.message : String(error)],
  });
  const relative = adoptionIndexRelative(projectDir, repoId);
  try {
    const index = readAdoptionIndex(controlRoot, projectDir, repoId);
    if (!index) return references;
    let approvals = new Map<string, AdoptedApprovalRecord>();
    try {
      approvals = new Map(readAdoptionApprovals(controlRoot, projectDir, repoId)?.approvals.map(record => [record.path, record]));
    } catch (error) { report("stale", relative, error); }
    for (const entry of index.entries) {
      if (entry.duplicate_of) continue;
      try {
        const file = referenceFile(source, entry.path, index.sources);
        const approval = approvals.get(entry.path);
        const approved = approval?.sha256 === entry.sha256;
        if (!approved && approvals.has(entry.path)) report("stale", entry.path, "Adopted document changed since human approval.");
        references.push({ entry, file, approved, approval, directories: index.sources });
      } catch (error) { report("blocked", entry.path, error); }
    }
  } catch (error) { report("blocked", relative, error); }
  return references;
}
