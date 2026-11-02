import * as path from "node:path";
import { CoreOutputDecl, FrameworkContext, PlanEntry, TargetRepoContext } from "../types/index.js";
import { readTextIfExists } from "../utils/filesystem.js";
import {
  appendSection,
  extractTemplateSection,
  findSection,
  Markers,
  replaceSection,
  TOKEN_HASH_MARKERS,
  TOKEN_MARKDOWN_MARKERS,
} from "./managed-sections.js";
import { NamespaceContext } from "../framework/namespace.js";
import { ScopeIdentity } from "../config/scope.js";
import { hashManagedMarkers, localPath, managedMarkers, renderTokens } from "../framework/paths.js";
import { detectDefaultBaseBranch } from "../config/default-branch.js";
import {
  buildProjectConfig,
  parseProjectConfig,
  projectConfigsEqual,
  reconcileProjectConfig,
  serializeProjectConfig,
} from "../config/project-config.js";
import {
  AgentDetection,
  buildLocalConfig,
  localConfigsEqual,
  parseLocalConfig,
  reconcileLocalConfig,
  serializeLocalConfig,
} from "../config/local-config.js";
import { sameText } from "../utils/eol.js";

/**
 * Core-owned outputs, driven by framework/materialization/core.yaml (the
 * declarations there are authoritative — nothing is hardcoded beyond the
 * per-id content builders the strategies require). Every `out.path` is a
 * namespace-token template resolved here via renderTokens(); dispatch is by
 * the stable `out.id`, never the (namespace-dependent) literal path.
 */
export function planCoreOutputs(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  agentIds: readonly string[],
  detections: Record<string, AgentDetection>,
  now: string,
  scope?: ScopeIdentity,
): PlanEntry[] {
  const entries: PlanEntry[] = [];
  for (const out of ctx.coreOutputs) {
    entries.push(planCoreOutput(ctx, target, ns, out, agentIds, detections, now, scope));
  }
  return entries;
}

function planCoreOutput(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  out: CoreOutputDecl,
  agentIds: readonly string[],
  detections: Record<string, AgentDetection>,
  now: string,
  scope?: ScopeIdentity,
): PlanEntry {
  const resolvedPath = renderTokens(out.path, ns, `materialization/core.yaml (${out.id})`);
  const abs = path.join(target.root, resolvedPath);
  const existing = readTextIfExists(abs);
  const base = { path: resolvedPath, owner: out.owner };

  switch (out.id) {
    case "agents-root": {
      const section = renderTokens(extractTemplateSection(ctx.readText(out.source_template), TOKEN_MARKDOWN_MARKERS), ns, out.source_template);
      return planManagedSection(base, existing, section, managedMarkers(ns));
    }

    case "gitignore": {
      const section = renderTokens(extractTemplateSection(ctx.readText(out.source_template), TOKEN_HASH_MARKERS), ns, out.source_template);
      const markers = hashManagedMarkers(ns);
      if (existing !== undefined && findSection(existing, markers).kind === "absent") {
        const localEntry = `${ns.localDir}/`;
        const ignoresAlready = existing.split("\n").some((l) => l.trim() === localEntry || l.trim() === ns.localDir);
        if (ignoresAlready) {
          return { ...base, action: "PRESERVE", reason: `${localEntry} already ignored outside the Poimen-managed section; nothing redundant added` };
        }
      }
      return planManagedSection(base, existing, section, markers);
    }

    case "project-config": {
      if (existing === undefined) {
        const doc = buildProjectConfig(ctx, ns, agentIds, now, scope!, detectDefaultBaseBranch(target.root));
        return { ...base, action: "CREATE", reason: `tracked project policy (onboarding: configured; ${agentIds.join(", ")} enabled; no integrations/profiles by default)`, desiredContent: serializeProjectConfig(doc) };
      }
      let parsed;
      try {
        parsed = parseProjectConfig(existing);
      } catch {
        return { ...base, action: "CONFLICT", reason: "existing project.yaml is not valid YAML; refusing to merge" };
      }
      const merged = reconcileProjectConfig(parsed, ctx, ns, agentIds, now, scope);
      if (projectConfigsEqual(parsed, merged)) return { ...base, action: "NO_CHANGE", reason: "tracked policy already matches" };
      return { ...base, action: "UPDATE", reason: `deep-merge: enable ${agentIds.join(", ")}, preserve existing policy and timestamps`, desiredContent: serializeProjectConfig(merged) };
    }

    case "project-guardrails": {
      if (existing !== undefined) return { ...base, action: "NO_CHANGE", reason: "human/curated guardrail record — reconcile never regenerates (reconcile_strategy: preserve)" };
      let tpl = ctx.readText(out.source_template);
      tpl = tpl.replace(/<!--[\s\S]*?Reusable framework template[\s\S]*?-->\n*/, "");
      tpl = tpl.replaceAll("<project-name>", path.basename(target.root));
      tpl = renderTokens(tpl, ns, out.source_template);
      return { ...base, action: "CREATE", reason: "project guardrails from template (enforcement claims require evidence)", desiredContent: tpl };
    }

    case "local-config": {
      if (existing === undefined) {
        const doc = buildLocalConfig(ns, detections, now);
        return { ...base, action: "CREATE", reason: `machine-local runtime state for ${agentIds.join(", ")}; gitignored; no credentials`, desiredContent: serializeLocalConfig(doc) };
      }
      let parsed;
      try {
        parsed = parseLocalConfig(existing);
      } catch {
        return { ...base, action: "CONFLICT", reason: `existing ${localPath(ns, "config.yaml")} is not valid YAML; refusing to merge` };
      }
      const merged = reconcileLocalConfig(parsed, ns, detections, now);
      if (localConfigsEqual(parsed, merged)) return { ...base, action: "NO_CHANGE", reason: "local detection state unchanged" };
      return { ...base, action: "UPDATE", reason: "deep-merge: refresh agent detection state", desiredContent: serializeLocalConfig(merged) };
    }

    default:
      return { ...base, action: "CONFLICT", reason: `core output "${out.id}" has no implemented content builder in this pilot` };
  }
}

function planManagedSection(
  base: { path: string; owner: string },
  existing: string | undefined,
  desiredSection: string,
  markers: Markers,
): PlanEntry {
  if (existing === undefined) {
    return { ...base, action: "CREATE", reason: "create file containing only the Poimen-managed section", desiredContent: desiredSection + "\n" };
  }
  const st = findSection(existing, markers);
  if (st.kind === "malformed") {
    return { ...base, action: "CONFLICT", reason: `managed markers malformed: ${st.reason}; requires explicit human resolution` };
  }
  if (st.kind === "absent") {
    return { ...base, action: "UPDATE", reason: "append Poimen-managed section; user content preserved byte-for-byte", desiredContent: appendSection(existing, desiredSection) };
  }
  if (sameText(st.section, desiredSection)) return { ...base, action: "NO_CHANGE", reason: "managed section already matches" };
  return { ...base, action: "UPDATE", reason: "replace only the Poimen-managed section content (replace-managed-content)", desiredContent: replaceSection(existing, markers, desiredSection) };
}
