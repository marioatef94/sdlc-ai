import { loadKnowledgeStore, readKnowledge, resolveKnowledgeSource } from "../knowledge/query.js";
import type { Deps } from "../types/index.js";

export interface KnowledgeReadOptions { section?: string; repo?: string; json: boolean }

/** `poimen knowledge read`: frontmatter plus the whole body or one section. Read-only. */
export function runKnowledgeReadCommand(cwd: string, reference: string, options: KnowledgeReadOptions, deps: Pick<Deps, "out">): number {
  const store = loadKnowledgeStore(resolveKnowledgeSource(cwd, options.repo));
  const result = readKnowledge(store, reference, options.section);
  if (options.json) { deps.out(JSON.stringify(result, null, 2)); return 0; }
  deps.out(`${result.id}  (${result.path})  status=${result.status} trust=${result.trust} classification=${result.classification}`);
  if (result.section) deps.out(`Section: ${result.section.id}`);
  else if (result.outline.length) deps.out(`Sections: ${result.outline.map((entry) => entry.id).join(", ")}`);
  deps.out("");
  deps.out(result.content);
  if (result.truncated) deps.out(`\n[truncated: showing the first part of ${result.total_bytes} bytes; read a single section with --section]`);
  return 0;
}
