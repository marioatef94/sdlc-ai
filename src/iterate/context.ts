import { loadFrameworkAssets } from "../framework/asset-context.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { loadGuardrailCatalog } from "../guardrails/catalog.js";
import { loadKnowledgeStore, readKnowledge, resolveKnowledge, resolveKnowledgeSource } from "../knowledge/query.js";
import { assessKnowledge } from "../knowledge/access.js";
import { CliError } from "../types/index.js";
import { readBoundedText, resolveManagedPath } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { sha256 } from "../utils/hashing.js";

export function iterateContext(root: string, ns: NamespaceContext, paths: string[], topics: string[], allowMissing = false) {
  const project = readBoundedText(resolveManagedPath(root, ns.projectDir + "/guardrails.md"), 32_768, "Project guardrails");
  if (!project.trim()) throw new CliError("Restore project guardrails before iterating.");
  const assets = loadFrameworkAssets();
  const config = readBoundedYaml(resolveManagedPath(root, ns.projectDir + "/project.yaml")) as { profiles?: { enabled?: string[] } };
  const enabled = config.profiles?.enabled ?? [];
  if (!Array.isArray(enabled) || enabled.length > 16) throw new CliError("Invalid technology profiles.");
  const profiles = enabled.map(id => {
    if (typeof id !== "string" || !/^[a-z][a-z0-9-]*$/.test(id)) throw new CliError("Invalid technology profile.");
    return assets.readText("profiles/" + id + "/guardrails.md");
  });
  const catalog = loadGuardrailCatalog(assets);
  const scope = [...paths, ...topics].join(" ");
  const categories = ["core", "implementation-and-operations", "testing-evidence-and-review"];
  if (/auth|secret|token|billing|payment|security|integrat|api|permission|credential|external/i.test(scope)) categories.push("integrations-and-security");
  if (/schema|migrat|architect|infra|dependenc|package\.json|database/i.test(scope)) categories.push("architecture-and-planning");
  const rules = categories.flatMap(id => catalog.categories.get(id)!.rules.map(r => r.id + " " + r.rule.trim()));
  const source = resolveKnowledgeSource(root);
  const { validation, warnings, status, approval, baselineRevision, sourceChanges } = assessKnowledge(root, undefined, { inspectCheckout: !allowMissing });
  const policy = [project, config, profiles, catalog.catalogHash, validation.artifact_hashes, status, approval, baselineRevision, sourceChanges];
  const allowEmpty = allowMissing && status === "absent";
  const guidance = "Generate or reconcile knowledge with " + ns.id + "-knowledge --here, run poimen knowledge validate, then retry.";
  if (!allowEmpty && validation.status !== "valid") throw new CliError("Missing or invalid knowledge. " + guidance);
  const store = loadKnowledgeStore(source, { allowEmpty });
  if (status === "stale" || status === "conflicted" || store.diagnostics.some(d => d.state !== "stale") || (!allowEmpty && !store.documents.length) ||
      store.documents.some(d => d.status === "stale" || d.status === "conflicted")) {
    throw new CliError("Knowledge is incomplete, stale or conflicted. " + guidance);
  }
  // Bind the whole verified reference set, including approval identity, independently of this turn’s scope.
  const references = store.documents.filter(doc => doc.provenance === "adopted")
    .map(doc => doc.referenceRevision);
  const revision = sha256(JSON.stringify([...policy, references]));
  if (!store.documents.length) {
    return { revision, project, profiles, rules, warnings, approval: store.approval, knowledge: [], omittedDocuments: 0 };
  }
  const result = resolveKnowledge(store, { paths, topics: topics.length ? topics : ["overview"], minTrust: "draft", withSections: true });
  const selected = result.documents.length ? result.documents : store.documents.filter(d => d.path === "system/overview.md");
  if (!result.documents.length) warnings.push("No knowledge triggers matched. Review the relevant indexed documents before editing.");
  if (selected.some(doc => doc.provenance === "adopted" && doc.trust === "draft")) {
    warnings.push("Unapproved adopted references are evidence only. Check their claims against source.");
  }
  const knowledge = selected.slice(0, 5).map(doc => {
    const sections = "sections" in doc ? doc.sections.map(section => section.text).join("\n").trim() : "";
    const content = sections || readKnowledge(store, doc.path).content;
    return { path: doc.path, trust: doc.trust, ...(doc.provenance ? { provenance: doc.provenance, source_path: doc.source_path } : {}), content: content.slice(0, 2400), truncated: content.length > 2400 };
  });
  return {
    revision,
    warnings, approval: store.approval, knowledge, project, rules, profiles,
    omittedDocuments: selected.length - knowledge.length,
  };
}
