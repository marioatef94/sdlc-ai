import { loadKnowledgeStore, resolveKnowledge, resolveKnowledgeSource } from "../knowledge/query.js";
import type { Deps } from "../types/index.js";

export interface ContextPathsOptions { paths: string[]; topics: string[]; withSections: boolean; repo?: string; json: boolean }

/** Task-less `poimen context resolve --paths ...`: read-only, writes no manifest, telemetry or envelope. */
export function runContextResolvePathsCommand(cwd: string, options: ContextPathsOptions, deps: Pick<Deps, "out">): number {
  const store = loadKnowledgeStore(resolveKnowledgeSource(cwd, options.repo));
  const result = resolveKnowledge(store, { paths: options.paths, topics: options.topics, withSections: options.withSections });
  if (options.json) { deps.out(JSON.stringify(result, null, 2)); return 0; }
  deps.out(`Knowledge resolution: ${result.documents.length} document(s)`);
  for (const doc of result.documents) {
    deps.out(`  ${doc.path} [${doc.status}/${doc.classification}] <- ${doc.reasons.join(", ")}`);
    for (const section of doc.sections) deps.out(`    section ${section.id}`);
    if (options.withSections) for (const section of doc.sections) if (section.text !== undefined) deps.out(`\n${section.text}\n`);
  }
  if (result.truncated) deps.out("Output was truncated to its size limits.");
  return 0;
}
