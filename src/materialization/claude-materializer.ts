import * as path from "node:path";
import { AdapterDescriptor, FrameworkContext, GeneratedFileDecl, PlanEntry, TargetRepoContext } from "../types/index.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { appendSection, findSection, replaceSection } from "./managed-sections.js";
import { deepMergeOwned, Json, jsonEquals, stableStringifyJson } from "./merge-engine.js";
import { NamespaceContext } from "../framework/namespace.js";
import { managedMarkers, renderTokens } from "../framework/paths.js";
import { renderClaudeSkill } from "../rendering/claude-workflow-renderer.js";
import { renderClaudeWorker, WorkerMaterializationDocuments } from "../rendering/claude-worker-renderer.js";
import { ownedSettingsKeys, renderClaudeRootSection } from "../rendering/claude-settings-renderer.js";
import { LedgerState, planGeneratedFile, readLedger } from "./generation-ledger.js";
import { sameText } from "../utils/eol.js";

/**
 * Claude Code adapter materialization. The descriptor's generated_files list
 * is the AUTHORITATIVE inventory — every entry is planned by dispatching on
 * its declared renderer; no second hardcoded file list exists. Declared
 * paths may contain namespace tokens (e.g. skill paths use
 * {{commands.skill_prefix}}) — resolved here via renderTokens() before use.
 */
export function planClaudeFiles(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, descriptor: AdapterDescriptor, documents: WorkerMaterializationDocuments = {}, ledger: LedgerState = readLedger(target.root, ns)): PlanEntry[] {
  return withCatalogWorkers(ctx, withCatalogWorkflows(ctx, descriptor.generated_files))
    .map((decl) => planClaudeFile(ctx, target, ns, decl, documents, ledger));
}

function withCatalogWorkers(ctx: FrameworkContext, declared: GeneratedFileDecl[]): GeneratedFileDecl[] {
  const prototype = declared.find((entry) => entry.renderer.endsWith("/worker-rendering.md"));
  if (!prototype) return declared;
  const activeContracts = new Set(Object.values(ctx.workerCatalog).map((worker) => worker.contract));
  const activeDeclared = declared.filter((entry) => !entry.renderer.endsWith("/worker-rendering.md") || activeContracts.has(entry.source_contract));
  const existing = new Set(activeDeclared.map((entry) => entry.source_contract));
  const generated = Object.entries(ctx.workerCatalog)
    .filter(([, worker]) => !existing.has(worker.contract))
    .map(([id, worker]): GeneratedFileDecl => ({
      ...prototype,
      path: `.claude/agents/${worker.group}/${id}.md`,
      source_contract: worker.contract,
      verification: ["bounded worker mapped", "three-field return contract documented"],
    }));
  return [...activeDeclared, ...generated];
}

function withCatalogWorkflows(ctx: FrameworkContext, declared: GeneratedFileDecl[]): GeneratedFileDecl[] {
  const prototype = declared.find((entry) => entry.renderer.endsWith("/workflow-rendering.md"));
  if (!prototype) return declared;
  const existing = new Set(declared.map((entry) => entry.source_contract));
  const generated = Object.entries(ctx.workflowCatalog)
    .filter(([, workflow]) => !existing.has(workflow.contract))
    .map(([id, workflow]): GeneratedFileDecl => ({
      ...prototype,
      path: `.claude/skills/${workflow.claude_invocation.replace(/^\//, "")}/SKILL.md`,
      source_contract: workflow.contract,
      verification: ["frontmatter: disable-model-invocation: true", "semantics match the neutral workflow contract"],
    }));
  return [...declared, ...generated];
}

function planClaudeFile(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, decl: GeneratedFileDecl, documents: WorkerMaterializationDocuments, ledger: LedgerState): PlanEntry {
  const resolvedPath = renderTokens(decl.path, ns, `adapter descriptor entry ${decl.path}`);
  const base = { path: resolvedPath, owner: "claude-code" };
  const existing = readTextIfExists(path.join(target.root, resolvedPath));
  const rendererName = decl.renderer.split("/").pop() ?? decl.renderer;

  if (rendererName === "workflow-rendering.md" || rendererName === "worker-rendering.md") {
    const rendered =
      rendererName === "workflow-rendering.md"
        ? renderClaudeSkill(ctx, ns, decl.source_contract)
        : renderClaudeWorker(ctx, ns, decl.source_contract, documents);
    // Drift is replaced only when the ledger proves the file is Poimen's own unmodified
    // earlier render; anything else is report-conflict (rendering contract) and is
    // never silently overwritten.
    return planGeneratedFile(base, existing, rendered,
      { renderer: `claude-code/${rendererName.replace(".md", "")}`, sourceContract: decl.source_contract }, ledger,
      `render ${decl.source_contract} via ${rendererName.replace(".md", "")}`);
  }

  if (rendererName === "settings-rendering.md") {
    if (decl.path === "CLAUDE.md") return planClaudeRoot(ctx, ns, decl, existing);
    if (decl.path === ".claude/settings.json") return planSettingsJson(ctx, decl, existing);
  }
  return { ...base, action: "CONFLICT", reason: `no implemented renderer dispatch for ${decl.renderer}` };
}

function planClaudeRoot(ctx: FrameworkContext, ns: NamespaceContext, decl: GeneratedFileDecl, existing: string | undefined): PlanEntry {
  const base = { path: decl.path, owner: "claude-code" };
  const section = renderClaudeRootSection(ctx, ns, decl.source_contract);
  const markers = managedMarkers(ns);
  if (existing === undefined) {
    return { ...base, action: "CREATE", reason: "thin CLAUDE.md managed section importing @AGENTS.md", desiredContent: section + "\n" };
  }
  const st = findSection(existing, markers);
  if (st.kind === "malformed") return { ...base, action: "CONFLICT", reason: `managed markers malformed: ${st.reason}` };
  if (st.kind === "present") {
    if (sameText(st.section, section)) return { ...base, action: "NO_CHANGE", reason: "managed section already matches" };
    return { ...base, action: "UPDATE", reason: "replace only the Poimen-managed section", desiredContent: replaceSection(existing, markers, section) };
  }
  // Rendering contract: an equivalent @AGENTS.md import anywhere → emit nothing.
  if (/^@AGENTS\.md\s*$/m.test(existing)) {
    return { ...base, action: "PRESERVE", reason: "existing CLAUDE.md already imports @AGENTS.md; nothing emitted" };
  }
  return { ...base, action: "UPDATE", reason: "append Poimen-managed section; user content preserved byte-for-byte", desiredContent: appendSection(existing, section) };
}

/** Arrays are user-owned by default merge; add each owned hook entry whose command is absent. */
function appendOwnedHooks(merged: Json, owned: Json): Json {
  const result = structuredClone(merged) as any;
  for (const [event, entries] of Object.entries((owned as any).hooks ?? {})) {
    const list = result?.hooks?.[event];
    if (!Array.isArray(list)) continue;
    for (const entry of entries as any[]) {
      const present = entry.hooks.every((hook: any) => list.some((item: any) => item?.hooks?.some((other: any) => other?.command === hook.command)));
      if (!present) list.push(entry);
    }
  }
  return result as Json;
}

function planSettingsJson(ctx: FrameworkContext, decl: GeneratedFileDecl, existing: string | undefined): PlanEntry {
  const base = { path: decl.path, owner: "claude-code" };
  const owned = ownedSettingsKeys(ctx, decl.source_contract) as Json;
  if (existing === undefined) {
    return { ...base, action: "CREATE", reason: "settings.json with only Poimen-declared keys", desiredContent: stableStringifyJson(owned) };
  }
  let parsed: Json;
  try {
    parsed = JSON.parse(existing) as Json;
  } catch {
    return { ...base, action: "CONFLICT", reason: "existing .claude/settings.json is not valid JSON; refusing to merge" };
  }
  const merged = appendOwnedHooks(deepMergeOwned(parsed, owned, { onlyIfMissing: true }), owned);
  if (jsonEquals(merged, parsed)) return { ...base, action: "NO_CHANGE", reason: "Poimen-owned keys already present; user keys preserved" };
  return { ...base, action: "UPDATE", reason: "JSON deep-merge: add Poimen-owned keys, preserve all user keys (no markers in JSON)", desiredContent: stableStringifyJson(merged) };
}
