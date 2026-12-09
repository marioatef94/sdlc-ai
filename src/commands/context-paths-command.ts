import { loadKnowledgeStore, resolveKnowledge, type MinTrust, resolveKnowledgeSource } from "../knowledge/query.js";
import type { Deps } from "../types/index.js";

export interface ContextPathsOptions { paths: string[]; topics: string[]; withSections: boolean; minTrust?: string; repo?: string; json: boolean }

/** Task-less `poimen context resolve --paths ...`: read-only, writes no manifest, telemetry or envelope. */
export function runContextResolvePathsCommand(cwd: string, options: ContextPathsOptions, deps: Pick<Deps, "out">): number {
  const store = loadKnowledgeStore(resolveKnowledgeSource(cwd, options.repo));
  const result = resolveKnowledge(store, { paths: options.paths, topics: options.topics, withSections: options.withSections, minTrust: options.minTrust as MinTrust | undefined });
  if (options.json) { deps.out(JSON.stringify(result, null, 2)); return 0; }
  deps.out(`Knowledge resolution: ${result.documents.length} document(s)`);
  for (const doc of result.documents) {
    deps.out(`  ${doc.path} [${doc.status}/${doc.classification}] <- ${doc.reasons.join(", ")}`);
    for (const section of doc.sections) deps.out(`    section ${section.id}`);
    if (options.withSections) for (const section of doc.sections) if (section.text !== undefined) deps.out(`\n${section.text}\n`);
  }
  if (result.excluded_by_min_trust) deps.out(`${result.excluded_by_min_trust} matching document(s) left out by --min-trust ${result.min_trust}.`);
  if (result.approval.state !== "matches-approved" && result.approval.state !== "not-checked") deps.out(`Approval: ${result.approval.hint}`);
  if (result.truncated) deps.out("Output was truncated to its size limits.");
  return 0;
}
