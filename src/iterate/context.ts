import * as fs from "node:fs";
import { loadFrameworkAssets } from "../framework/asset-context.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { loadGuardrailCatalog } from "../guardrails/catalog.js";
import { loadKnowledgeStore, readKnowledge, resolveKnowledge, resolveKnowledgeSource } from "../knowledge/query.js";
import { sourceChangesSince } from "../knowledge/source-drift.js";
import { validateKnowledgeRoot } from "../knowledge/validator.js";
import { CliError } from "../types/index.js";
import { readBoundedText, resolveManagedPath } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { sha256 } from "../utils/hashing.js";

export function iterateContext(root: string, ns: NamespaceContext, paths: string[], topics: string[]) {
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
  const validation = validateKnowledgeRoot(source.knowledgeRoot, source.repoId);
  const guidance = "Generate or reconcile knowledge with " + ns.id + "-knowledge --here, run poimen knowledge validate, then retry.";
  if (validation.status !== "valid") throw new CliError("Missing or invalid knowledge. " + guidance);
  const store = loadKnowledgeStore(source);
  const indexStates = [store.indexMetadata?.status, store.indexMetadata?.trust];
  if (indexStates.some(value => value === "stale" || value === "conflicted" || value === "contradicted") ||
      store.diagnostics.length || !store.documents.length ||
      store.documents.some(d => d.status === "stale" || d.status === "conflicted")) {
    throw new CliError("Knowledge is incomplete, stale or conflicted. " + guidance);
  }
  const warnings: string[] = [];
  if (store.documents.some(d => d.status === "draft")) warnings.push("Draft knowledge is unapproved. Verify against source before relying on it.");
  const baseline = resolveManagedPath(root, ns.localDir + "/knowledge-refresh/" + source.repoId + ".json");
  let head: unknown;
  try {
    if (fs.existsSync(baseline)) head = JSON.parse(readBoundedText(baseline, 65_536, "Knowledge baseline")).source_head;
  } catch { /* An unreadable refresh record cannot establish source freshness. */ }
  const drift = typeof head === "string" ? sourceChangesSince(root, head) : null;
  if (drift === null) warnings.push("Source freshness unverified. Check affected source before editing.");
  else if (drift.length) warnings.push("Source changed since refresh. Reconcile affected facts and propose updates. " + drift.slice(0, 10).join(", "));
  const result = resolveKnowledge(store, { paths, topics: topics.length ? topics : ["overview"], minTrust: "draft", withSections: true });
  const selected = result.documents.length ? result.documents : store.documents.filter(d => d.path === "system/overview.md");
  if (!result.documents.length) warnings.push("No knowledge triggers matched. Review the relevant indexed documents before editing.");
  const knowledge = selected.slice(0, 5).map(doc => {
    const sections = "sections" in doc ? doc.sections.map(section => section.text).join("\n").trim() : "";
    const content = sections || readKnowledge(store, doc.path).content;
    return { path: doc.path, trust: doc.trust, content: content.slice(0, 2400), truncated: content.length > 2400 };
  });
  return {
    revision: sha256(project + JSON.stringify(profiles) + catalog.catalogHash + validation.content_revision),
    warnings, approval: store.approval, knowledge, project, rules, profiles,
    omittedDocuments: selected.length - knowledge.length,
  };
}
