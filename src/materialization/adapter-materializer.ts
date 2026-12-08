import * as path from "node:path";
import { AdapterDescriptor, FrameworkContext, GeneratedFileDecl, PlanEntry, TargetRepoContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { managedMarkers, renderTokens } from "../framework/paths.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { renderCodexWorker } from "../rendering/codex-worker-renderer.js";
import { ownedJsonTemplate, renderManagedMarkdownSection, renderTextTemplate } from "../rendering/adapter-settings-renderer.js";
import { appendSection, findSection, replaceSection } from "./managed-sections.js";
import { deepMergeOwned, Json, jsonEquals, stableStringifyJson } from "./merge-engine.js";
import { planClaudeFiles } from "./claude-materializer.js";
import { portableSkillPath, portableWorkflowContracts, renderPortableSkill } from "../rendering/portable-skill-renderer.js";
import { renderGeminiCommand } from "../rendering/gemini-command-renderer.js";
import { renderCopilotWorker, renderGeminiWorker } from "../rendering/generic-worker-renderer.js";
import type { WorkerMaterializationDocuments } from "../rendering/claude-worker-renderer.js";
import { LedgerState, planGeneratedFile, readLedger } from "./generation-ledger.js";
import { sameText } from "../utils/eol.js";

import { getAdapter, isPortableSkillAdapter, isRegisteredAdapterId, type RegisteredAdapterId } from "../adapters/registry.js";

interface FilePlanInput {
  ctx: FrameworkContext; target: TargetRepoContext; ns: NamespaceContext; generatedFiles: GeneratedFileDecl[];
  documents: WorkerMaterializationDocuments; ledger: LedgerState; shared: PlanEntry[]; legacy: PlanEntry[]; descriptor: AdapterDescriptor;
}
// Per-adapter planning table: adding an adapter adds one entry here (plus its registry module).
// Keyed by the registry's id union, so a registered adapter without a planner fails to compile.
export const FILE_PLANNERS: Record<RegisteredAdapterId, (i: FilePlanInput) => PlanEntry[]> = {
  "claude-code": (i) => [...planClaudeFiles(i.ctx, i.target, i.ns, i.descriptor, i.documents, i.ledger), ...i.legacy],
  codex: (i) => [...i.shared, ...i.generatedFiles.map((d) => planCodexFile(i.ctx, i.target, i.ns, d, i.documents, i.ledger)), ...i.legacy],
  "gemini-cli": (i) => [...i.shared, ...withGeminiCatalogWorkflows(i.ctx, i.generatedFiles).map((d) => planGeminiFile(i.ctx, i.target, i.ns, d, i.ledger)), ...i.legacy],
  "antigravity-cli": (i) => [...i.shared, ...i.generatedFiles.map((d) => planAntigravityFile(i.ctx, i.target, i.ns, d))],
  "github-copilot": (i) => [...i.shared, ...i.generatedFiles.map((d) => planCopilotFile(i.ctx, i.target, i.ns, d, i.ledger)), ...i.legacy],
};

export function planAdapterFiles(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, descriptor: AdapterDescriptor, documents: WorkerMaterializationDocuments = {}, ledger: LedgerState = readLedger(target.root, ns)): PlanEntry[] {
  const generatedFiles = withCatalogWorkers(ctx, descriptor.adapter.id, descriptor.generated_files);
  const shared = isPortableSkillAdapter(String(descriptor.adapter.id)) ? planSharedPortableSkills(ctx, target, ns, ledger) : [];
  const legacy = planLegacyWorkerCleanup(ctx, target, String(descriptor.adapter.id));
  const adapterId = String(descriptor.adapter.id);
  const planner = isRegisteredAdapterId(adapterId) ? FILE_PLANNERS[adapterId] : undefined;
  if (planner) return planner({ ctx, target, ns, generatedFiles, documents, ledger, shared, legacy, descriptor });
  return [...shared, ...generatedFiles.map((decl) => ({
    path: renderTokens(decl.path, ns, `adapter descriptor entry ${decl.path}`),
    owner: String(descriptor.adapter.id),
    action: "CONFLICT" as const,
    reason: `no implemented materializer for adapter ${descriptor.adapter.id}`,
  }))];
}

function planLegacyWorkerCleanup(ctx: FrameworkContext, target: TargetRepoContext, adapterId: string): PlanEntry[] {
  const location = getAdapter(adapterId)?.legacyWorkerDefinition;
  if (!location) return [];
  return Object.keys(ctx.workerLegacyAliases).flatMap((workerId): PlanEntry[] => {
    const relPath = `${location.directory}/${workerId}${location.extension}`;
    const existing = readTextIfExists(path.join(target.root, relPath));
    if (existing === undefined) return [];
    const marker = `poimen:generated source=.poimen/workers/${workerId}.md`;
    if (existing.includes(marker)) return [{ path: relPath, owner: adapterId, action: "DELETE", reason: `remove deprecated Poimen-managed worker; alias resolves to integration-agent` }];
    return [{ path: relPath, owner: adapterId, action: "PRESERVE", reason: "legacy worker file is unmanaged or modified; never delete automatically" }];
  });
}

function withCatalogWorkers(
  ctx: FrameworkContext,
  adapterId: string,
  declared: GeneratedFileDecl[],
): GeneratedFileDecl[] {
  const location = getAdapter(adapterId)?.workerDefinition;
  if (!location) return declared;
  const prototype = declared.find((entry) => entry.renderer.endsWith("/worker-rendering.md"));
  if (!prototype) return declared;
  const activeContracts = new Set(Object.values(ctx.workerCatalog).map((worker) => worker.contract));
  const activeDeclared = declared.filter((entry) => !entry.renderer.endsWith("/worker-rendering.md") || activeContracts.has(entry.source_contract));
  const existing = new Set(activeDeclared.map((entry) => entry.source_contract));
  const { directory, extension } = location;
  const generated = Object.entries(ctx.workerCatalog)
    .filter(([, worker]) => !existing.has(worker.contract))
    .map(([id, worker]): GeneratedFileDecl => ({
      ...prototype,
      path: `${directory}/${id}${extension}`,
      source_contract: worker.contract,
      verification: ["bounded worker mapped", "three-field return contract documented"],
    }));
  return [...activeDeclared, ...generated];
}

function withGeminiCatalogWorkflows(ctx: FrameworkContext, declared: GeneratedFileDecl[]): GeneratedFileDecl[] {
  const prototype = declared.find((entry) => entry.renderer.endsWith("/command-rendering.md"));
  if (!prototype) return declared;
  const existing = new Set(declared.map((entry) => entry.source_contract));
  const generated = Object.entries(ctx.workflowCatalog)
    .filter(([, workflow]) => !existing.has(workflow.contract))
    .map(([id, workflow]): GeneratedFileDecl => ({
      ...prototype,
      path: `.gemini/commands/${workflow.codex_invocation.replace(/^\$/, "")}.toml`,
      source_contract: workflow.contract,
      verification: ["explicit command", "semantics match the neutral workflow contract"],
    }));
  return [...declared, ...generated];
}

function planSharedPortableSkills(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, ledger: LedgerState): PlanEntry[] {
  return portableWorkflowContracts(ctx).map((sourceContract) => {
    const rendered = renderPortableSkill(ctx, ns, sourceContract);
    const relPath = portableSkillPath(ctx, ns, sourceContract);
    const existing = readTextIfExists(path.join(target.root, relPath));
    return planExactRendered({ path: relPath, owner: "core" }, existing, rendered, sourceContract, "portable-skill-rendering", ledger);
  });
}

function planCodexFile(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, decl: GeneratedFileDecl, documents: WorkerMaterializationDocuments, ledger: LedgerState): PlanEntry {
  const resolvedPath = renderTokens(decl.path, ns, `adapter descriptor entry ${decl.path}`);
  const base = { path: resolvedPath, owner: "codex" };
  const existing = readTextIfExists(path.join(target.root, resolvedPath));
  const rendererName = decl.renderer.split("/").pop() ?? decl.renderer;

  if (rendererName === "policy-rendering.md") {
    return planExactRendered(base, existing, renderTextTemplate(ctx, ns, decl.source_contract), decl.source_contract, rendererName, ledger);
  }

  if (rendererName === "worker-rendering.md") {
    const rendered = renderCodexWorker(ctx, ns, decl.source_contract, documents);
    // A routing configuration change may remove our own compatibility effort pin.
    // Only an exact known render is safe to migrate; preserve drift conflicts.
    const compatibilityRender = renderCodexWorker(ctx, ns, decl.source_contract);
    if (sameText(existing, compatibilityRender) && !sameText(existing, rendered)) {
      return { ...base, action: "UPDATE", reason: "remove managed compatibility effort pin for configured runtime routing", desiredContent: rendered, generated: planExactRendered(base, undefined, rendered, decl.source_contract, rendererName, ledger).generated };
    }
    return planExactRendered(base, existing, rendered, decl.source_contract, rendererName, ledger);
  }

  if (rendererName === "config-rendering.md") {
    return planExactRendered(base, existing, renderTextTemplate(ctx, ns, decl.source_contract), decl.source_contract, rendererName, ledger);
  }

  return { ...base, action: "CONFLICT", reason: `no implemented renderer dispatch for ${decl.renderer}` };
}

function planGeminiFile(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, decl: GeneratedFileDecl, ledger: LedgerState): PlanEntry {
  const resolvedPath = renderTokens(decl.path, ns, `adapter descriptor entry ${decl.path}`);
  const base = { path: resolvedPath, owner: "gemini-cli" };
  const existing = readTextIfExists(path.join(target.root, resolvedPath));
  const rendererName = decl.renderer.split("/").pop() ?? decl.renderer;

  if (rendererName === "command-rendering.md") {
    return planExactRendered(base, existing, renderGeminiCommand(ctx, ns, decl.source_contract), decl.source_contract, rendererName, ledger);
  }

  if (rendererName === "worker-rendering.md") {
    return planExactRendered(base, existing, renderGeminiWorker(ctx, ns, decl.source_contract), decl.source_contract, rendererName, ledger);
  }

  if (rendererName === "settings-rendering.md") {
    if (decl.path === "GEMINI.md") return planManagedRootMarkdown(ctx, ns, decl, existing, "gemini-cli");
    if (decl.path === ".gemini/settings.json") return planOwnedJson(ctx, decl, existing, "gemini-cli", ".gemini/settings.json");
  }

  return { ...base, action: "CONFLICT", reason: `no implemented renderer dispatch for ${decl.renderer}` };
}

function planAntigravityFile(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, decl: GeneratedFileDecl): PlanEntry {
  const resolvedPath = renderTokens(decl.path, ns, `adapter descriptor entry ${decl.path}`);
  const base = { path: resolvedPath, owner: "antigravity-cli" };
  const existing = readTextIfExists(path.join(target.root, resolvedPath));
  const rendererName = decl.renderer.split("/").pop() ?? decl.renderer;
  if (rendererName === "mcp-rendering.md") {
    return planOwnedJson(ctx, decl, existing, "antigravity-cli", ".agents/mcp_config.json");
  }
  return { ...base, action: "CONFLICT", reason: `no implemented renderer dispatch for ${decl.renderer}` };
}

function planCopilotFile(ctx: FrameworkContext, target: TargetRepoContext, ns: NamespaceContext, decl: GeneratedFileDecl, ledger: LedgerState): PlanEntry {
  const resolvedPath = renderTokens(decl.path, ns, `adapter descriptor entry ${decl.path}`);
  const base = { path: resolvedPath, owner: "github-copilot" };
  const existing = readTextIfExists(path.join(target.root, resolvedPath));
  const rendererName = decl.renderer.split("/").pop() ?? decl.renderer;
  if (rendererName === "instructions-rendering.md") {
    return planManagedRootMarkdown(ctx, ns, decl, existing, "github-copilot");
  }
  if (rendererName === "worker-rendering.md") {
    return planExactRendered(base, existing, renderCopilotWorker(ctx, ns, decl.source_contract), decl.source_contract, rendererName, ledger);
  }
  return { ...base, action: "CONFLICT", reason: `no implemented renderer dispatch for ${decl.renderer}` };
}

function planExactRendered(
  base: { path: string; owner: string },
  existing: string | undefined,
  rendered: string,
  sourceContract: string,
  rendererName: string,
  ledger: LedgerState,
): PlanEntry {
  const renderer = `${base.owner}/${rendererName.replace(".md", "")}`;
  return planGeneratedFile(base, existing, rendered, { renderer, sourceContract }, ledger,
    `render ${sourceContract} via ${rendererName.replace(".md", "")}`);
}

function planManagedRootMarkdown(
  ctx: FrameworkContext,
  ns: NamespaceContext,
  decl: GeneratedFileDecl,
  existing: string | undefined,
  owner: string,
): PlanEntry {
  const base = { path: decl.path, owner };
  const section = renderManagedMarkdownSection(ctx, ns, decl.source_contract);
  const markers = managedMarkers(ns);
  if (existing === undefined) {
    return { ...base, action: "CREATE", reason: "thin managed section importing @AGENTS.md", desiredContent: section + "\n" };
  }
  const st = findSection(existing, markers);
  if (st.kind === "malformed") return { ...base, action: "CONFLICT", reason: `managed markers malformed: ${st.reason}` };
  if (st.kind === "present") {
    if (sameText(st.section, section)) return { ...base, action: "NO_CHANGE", reason: "managed section already matches" };
    return { ...base, action: "UPDATE", reason: "replace only the Poimen-managed section", desiredContent: replaceSection(existing, markers, section) };
  }
  if (/^@AGENTS\.md\s*$/m.test(existing)) {
    return { ...base, action: "PRESERVE", reason: "existing root context already imports @AGENTS.md; nothing emitted" };
  }
  return { ...base, action: "UPDATE", reason: "append Poimen-managed section; user content preserved byte-for-byte", desiredContent: appendSection(existing, section) };
}

function planOwnedJson(
  ctx: FrameworkContext,
  decl: GeneratedFileDecl,
  existing: string | undefined,
  owner: string,
  invalidPathLabel: string,
): PlanEntry {
  const base = { path: decl.path, owner };
  const owned = ownedJsonTemplate(ctx, decl.source_contract) as Json;
  if (existing === undefined) {
    return { ...base, action: "CREATE", reason: "JSON settings with only Poimen-declared keys", desiredContent: stableStringifyJson(owned) };
  }
  let parsed: Json;
  try {
    parsed = JSON.parse(existing) as Json;
  } catch {
    return { ...base, action: "CONFLICT", reason: `existing ${invalidPathLabel} is not valid JSON; refusing to merge` };
  }
  const merged = deepMergeOwned(parsed, owned, { onlyIfMissing: true });
  if (jsonEquals(merged, parsed)) return { ...base, action: "NO_CHANGE", reason: "Poimen-owned keys already present; user keys preserved" };
  return { ...base, action: "UPDATE", reason: "JSON deep-merge: add Poimen-owned keys, preserve all user keys (no markers in JSON)", desiredContent: stableStringifyJson(merged) };
}
