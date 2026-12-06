import * as fs from "node:fs";
import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { resolveRepositoryTarget } from "../context/repository-router.js";
import { knowledgeRootRelative } from "../knowledge/placement.js";
import {
  AdoptionIndex, AdoptionMode, adoptionIndexRelative, buildAdoptionEntries, diffAdoption, discoverCandidateDirectories,
  normalizeSourceDirectory, readAdoptionIndex, renderAdoptionIndex,
} from "../knowledge/adoption.js";
import { CliError, type Deps } from "../types/index.js";
import { applyStaged } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export interface KnowledgeAdoptOptions {
  repositoryId?: string;
  dirs: string[];
  mode?: string;
  enrich?: boolean;
  dryRun: boolean;
  yes: boolean;
  json: boolean;
}

const MODES = ["index", "enrich", "migrate", "cancel"] as const;

export async function runKnowledgeAdoptCommand(cwd: string, options: KnowledgeAdoptOptions, deps: Pick<Deps, "out" | "err" | "now" | "isInteractive" | "confirm">): Promise<number> {
  const controlRoot = path.resolve(cwd);
  const discovery = discoverNamespace(controlRoot);
  if (discovery.status === "conflict") throw new CliError(discovery.reason);
  if (discovery.status !== "configured") throw new CliError("No configured Poimen namespace was found here. Run `poimen setup` first, then re-run from the repository or workspace control repository.");
  const projectDir = discovery.ns.projectDir;
  const project = readBoundedYaml(path.join(controlRoot, projectPath(discovery.ns, "project.yaml")));
  const controlId: string | undefined = project?.repo?.id;
  if (!controlId) throw new CliError("The project configuration does not declare repo.id.");

  let repoId = controlId; let root = controlRoot; let role: "standalone" | "control" | "member" = discovery.manifest.identity?.mode === "workspace" ? "control" : "standalone";
  let policy: "target-repo" | "reference-only" = "target-repo";
  if (options.repositoryId && options.repositoryId !== controlId) {
    const localFile = path.join(controlRoot, localPath(discovery.ns, "config.yaml"));
    const local = fs.existsSync(localFile) ? readBoundedYaml(localFile) : {};
    const route = resolveRepositoryTarget({ controlRoot, namespace: discovery.ns.id, project, local }, options.repositoryId);
    repoId = route.repoId; root = route.root; role = "member"; policy = route.placement;
    if (policy === "reference-only") throw new CliError(`Repository "${repoId}" is reference-only: it has no permanent knowledge, so its documentation cannot be adopted.`);
  }

  const existing = readAdoptionIndex(controlRoot, projectDir, repoId);
  const sources = options.dirs.length ? options.dirs.map((dir) => normalizeSourceDirectory(root, dir)) : existing?.sources ?? [];
  const candidates = discoverCandidateDirectories(root, sources);
  const selected = sources.length ? sources : candidates.map((candidate) => candidate.path);
  const emit = (value: Record<string, unknown>, lines: string[]) => deps.out(options.json ? JSON.stringify(value, null, 2) : lines.join("\n"));

  if (!candidates.length) {
    emit({ repository_id: repoId, candidates: [], adopted: false }, [`No existing documentation found in ${CANDIDATE_LABEL}. Use --dir <path> to point at a custom directory.`]);
    return 0;
  }

  let mode = options.mode as typeof MODES[number] | undefined;
  if (options.mode && !MODES.includes(options.mode as never)) throw new CliError(`Invalid --mode "${options.mode}". Choose one of: ${MODES.join(", ")}.`);
  if (options.enrich) { if (mode && mode !== "enrich") throw new CliError("--enrich conflicts with --mode " + mode + "."); mode = "enrich"; }
  const header = [`Existing documentation for ${repoId}:`, ...candidates.map((candidate) => `  ${candidate.path}/  ${candidate.documents} document(s)${candidate.truncated ? " (scan limit reached)" : ""}`)];
  if (!mode) {
    if (!deps.isInteractive()) throw new CliError("Choose how to adopt existing documentation with --mode index|enrich|migrate (index in place is recommended), or --mode cancel.");
    deps.out([...header, "", "1) Index existing knowledge in place (recommended, changes no documents)", "2) Index and enrich (also allow generating missing knowledge later)", "3) Migrate to Poimen's canonical structure (copies documents; originals are kept)", "4) Cancel"].join("\n"));
    const { select } = await import("@inquirer/prompts");
    mode = await select({ message: "How should Poimen adopt it?", choices: [{ name: "Index in place (recommended)", value: "index" }, { name: "Index and enrich", value: "enrich" }, { name: "Migrate to canonical structure", value: "migrate" }, { name: "Cancel", value: "cancel" }] }) as typeof MODES[number];
  }
  if (mode === "cancel") { emit({ repository_id: repoId, adopted: false, cancelled: true }, ["Cancelled. Nothing was changed."]); return 0; }

  const built = buildAdoptionEntries(root, selected);
  const diff = diffAdoption(existing, built.entries);
  const index: AdoptionIndex = {
    schema_version: 1, repo_id: repoId, mode: mode as AdoptionMode, enrich_authorized: mode === "enrich",
    sources: selected, generated_at: deps.now(), truncated: built.truncated, entries: built.entries,
  };
  const indexRel = adoptionIndexRelative(projectDir, repoId);
  const writes: Array<{ relPath: string; content: string }> = [{ relPath: indexRel, content: renderAdoptionIndex(index) }];
  const migrated: string[] = []; const skipped: string[] = []; const copies: Array<{ from: string; to: string }> = [];
  if (mode === "migrate") {
    const kroot = knowledgeRootRelative(role, projectDir, policy)!;
    for (const entry of built.entries) {
      if (entry.duplicate_of) { skipped.push(entry.path); continue; }
      const target = `${kroot}/adopted/${entry.path}`;
      if (fs.existsSync(path.join(root, target))) { skipped.push(entry.path); continue; }
      migrated.push(target); copies.push({ from: entry.path, to: target });
    }
  }

  const summary = {
    repository_id: repoId, mode, dry_run: options.dryRun, index: indexRel, documents: built.entries.length, truncated: built.truncated,
    changes: diff, enrichment_authorized: index.enrich_authorized, migrated_copies: migrated, skipped,
    note: "Adopted documents are unverified drafts until a human approves them. Existing documents were not modified.",
  };
  const lines = [...header, "", `Mode: ${mode}`, `Documents: ${built.entries.length}${built.truncated ? " (scan limit reached; narrow with --dir)" : ""}`,
    `Added ${diff.added.length}, changed ${diff.changed.length}, deleted ${diff.deleted.length}, moved ${diff.moved.length}, duplicates ${diff.duplicates.length}, conflicting ${diff.conflicts.length}`,
    ...(mode === "migrate" ? [`Copies into ${knowledgeRootRelative(role, projectDir, policy)}/adopted: ${migrated.length} (originals are kept)`] : []),
    summary.note];
  if (options.dryRun) { emit(summary, [...lines, "Dry run: no files were changed."]); return 0; }
  if (!options.yes) {
    if (!deps.isInteractive()) throw new CliError("Adoption writes a managed index. Re-run with --yes to confirm, or --dry-run to preview.");
    deps.out(lines.join("\n"));
    if (!(await deps.confirm(`Write ${indexRel}?`))) { deps.out("Cancelled. Nothing was changed."); return 0; }
  }
  if (copies.length) applyStaged(root, copies.map((copy) => ({ relPath: copy.to, content: fs.readFileSync(path.join(root, copy.from), "utf8") })));
  applyStaged(controlRoot, writes);
  emit(summary, [...lines, `Wrote ${indexRel}.`]);
  return 0;
}
const CANDIDATE_LABEL = "knowledge/, docs/, documentation/ or architecture/";
