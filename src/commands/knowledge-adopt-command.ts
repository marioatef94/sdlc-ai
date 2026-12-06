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
import { MAX_REPOSITORY_TEXT_BYTES, applyStaged, readBoundedText } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export interface KnowledgeAdoptOptions {
  repositoryId?: string;
  dirs: string[];
  mode?: string;
  dryRun: boolean;
  yes: boolean;
  json: boolean;
}

const MODES = ["index", "migrate", "cancel"] as const;
/** Generating missing knowledge from adopted documentation is not implemented, so the mode is refused rather than recorded. */
const ENRICH_MESSAGE = 'The "enrich" mode is not implemented: adopted documentation is only indexed (or copied with --mode migrate); Poimen does not generate missing knowledge from it. Use --mode index.';

export async function runKnowledgeAdoptCommand(cwd: string, options: KnowledgeAdoptOptions, deps: Pick<Deps, "out" | "err" | "now" | "isInteractive" | "confirm">): Promise<number> {
  // Validate the mode before any discovery so a typo fails the same way in every repository.
  if (options.mode === "enrich") throw new CliError(ENRICH_MESSAGE);
  if (options.mode && !MODES.includes(options.mode as never)) throw new CliError(`Invalid --mode "${options.mode}". Choose one of: ${MODES.join(", ")}.`);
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
  // Poimen's own knowledge is never user documentation: a member's knowledge root is `knowledge/`,
  // and migrated copies live under `<root>/adopted` (otherwise each migrate would copy the previous copies).
  const knowledgeRoot = knowledgeRootRelative(role, projectDir, policy)!;
  const excluded = role === "member" ? [knowledgeRoot] : [`${knowledgeRoot}/adopted`];
  const candidates = discoverCandidateDirectories(root, sources, excluded);
  const selected = sources.length ? sources : candidates.map((candidate) => candidate.path);
  const emit = (value: Record<string, unknown>, lines: string[]) => deps.out(options.json ? JSON.stringify(value, null, 2) : lines.join("\n"));

  if (!candidates.length) {
    emit({ repository_id: repoId, candidates: [], adopted: false }, [`No existing documentation found in ${CANDIDATE_LABEL}. Use --dir <path> to point at a custom directory.`]);
    return 0;
  }

  let mode = options.mode as typeof MODES[number] | undefined;
  const header = [`Existing documentation for ${repoId}:`, ...candidates.map((candidate) => `  ${candidate.path}/  ${candidate.documents} document(s)${candidate.truncated ? " (scan limit reached)" : ""}`)];
  if (!mode) {
    if (!deps.isInteractive()) throw new CliError("Choose how to adopt existing documentation with --mode index|migrate (index in place is recommended), or --mode cancel.");
    deps.out([...header, "", "1) Index existing knowledge in place (recommended, changes no documents)", "2) Migrate to Poimen's canonical structure (copies documents; originals are kept)", "3) Cancel"].join("\n"));
    const { select } = await import("@inquirer/prompts");
    mode = await select({ message: "How should Poimen adopt it?", choices: [{ name: "Index in place (recommended)", value: "index" }, { name: "Migrate to canonical structure", value: "migrate" }, { name: "Cancel", value: "cancel" }] }) as typeof MODES[number];
  }
  if (mode === "cancel") { emit({ repository_id: repoId, adopted: false, cancelled: true }, ["Cancelled. Nothing was changed."]); return 0; }

  const built = buildAdoptionEntries(root, selected, excluded);
  const diff = diffAdoption(existing, built.entries);
  const index: AdoptionIndex = {
    schema_version: 1, repo_id: repoId, mode: mode as AdoptionMode, enrich_authorized: false,
    sources: selected, generated_at: deps.now(), truncated: built.truncated, entries: built.entries,
  };
  const indexRel = adoptionIndexRelative(projectDir, repoId);
  const writes: Array<{ relPath: string; content: string }> = [{ relPath: indexRel, content: renderAdoptionIndex(index) }];
  const migrated: string[] = []; const skipped: string[] = []; const copies: Array<{ from: string; to: string }> = [];
  if (mode === "migrate") {
    const kroot = knowledgeRoot;
    for (const entry of built.entries) {
      if (entry.duplicate_of) { skipped.push(entry.path); continue; }
      const target = `${kroot}/adopted/${entry.path}`;
      if (fs.existsSync(path.join(root, target))) { skipped.push(entry.path); continue; }
      migrated.push(target); copies.push({ from: entry.path, to: target });
    }
  }

  const summary = {
    repository_id: repoId, mode, dry_run: options.dryRun, index: indexRel, documents: built.entries.length, truncated: built.truncated,
    changes: diff, migrated_copies: migrated, skipped,
    note: "Adopted documents stay unverified drafts: they have no approval path yet and are never promoted to approved knowledge. Existing documents were not modified.",
  };
  const lines = [...header, "", `Mode: ${mode}`, `Documents: ${built.entries.length}${built.truncated ? " (scan limit reached; narrow with --dir)" : ""}`,
    `Added ${diff.added.length}, changed ${diff.changed.length}, deleted ${diff.deleted.length}, moved ${diff.moved.length}, duplicates ${diff.duplicates.length}, shared titles ${diff.collisions.length} (warning only)`,
    ...(mode === "migrate" ? [`Copies into ${knowledgeRootRelative(role, projectDir, policy)}/adopted: ${migrated.length} (originals are kept)`] : []),
    summary.note];
  if (options.dryRun) { emit(summary, [...lines, "Dry run: no files were changed."]); return 0; }
  if (!options.yes) {
    if (!deps.isInteractive()) throw new CliError("Adoption writes a managed index. Re-run with --yes to confirm, or --dry-run to preview.");
    deps.out(lines.join("\n"));
    if (!(await deps.confirm(`Write ${indexRel}?`))) { deps.out("Cancelled. Nothing was changed."); return 0; }
  }
  if (copies.length) applyStaged(root, copies.map((copy) => ({ relPath: copy.to, content: readBoundedText(path.join(root, copy.from), MAX_REPOSITORY_TEXT_BYTES, copy.from, { noFollow: true }) })));
  applyStaged(controlRoot, writes);
  emit(summary, [...lines, `Wrote ${indexRel}.`]);
  return 0;
}
const CANDIDATE_LABEL = "knowledge/, docs/, documentation/ or architecture/";
