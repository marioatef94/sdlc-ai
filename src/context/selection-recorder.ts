import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { applyStaged } from "../utils/filesystem.js";
import type { ContextMode, ContextResolutionResult, SelectedContextEntry } from "./types.js";

export function normalizeTaskManifestContext(manifest: any, now: string): { manifest: any; migrated: boolean } {
  const next = structuredClone(manifest);
  next.context ??= { strategy: "" };
  const legacy = Array.isArray(next.context.loaded_documents) ? next.context.loaded_documents.filter((item: unknown): item is string => typeof item === "string") : [];
  if (!Array.isArray(next.context.selected_context)) {
    const repoId = next.repos?.primary || next.repos?.affected?.[0]?.name || "legacy-repo";
    const phase = next.lifecycle?.current_phase || "requirements";
    const mode: ContextMode = next.context.mode_at_phase_start === "cost-optimized" ? "cost-optimized" : "knowledge-aware";
    next.context.selected_context = legacy.map((relativePath: string) => legacyContextEntry(repoId, relativePath, phase, mode, now));
  }
  if (legacy.length) next.context.legacy_loaded_documents = [...legacy];
  delete next.context.loaded_documents;
  return { manifest: next, migrated: legacy.length > 0 };
}

export function recordContextSelection(manifest: any, result: ContextResolutionResult): any {
  const normalized = normalizeTaskManifestContext(manifest, result.telemetry.recorded_at).manifest;
  normalized.context.selected_context = result.selected_context;
  normalized.context.mode_at_phase_start = result.telemetry.context_mode;
  normalized.context.resolved_at = result.telemetry.recorded_at;
  normalized.context.resolver_status = result.status;
  normalized.context.diagnostics = result.diagnostics;
  normalized.context.agent_reported_context = result.agent_reported_context;
  return normalized;
}

export function persistContextSelection(root: string, manifestRelativePath: string, result: ContextResolutionResult): any {
  const current = fs.readFileSync(path.join(root, manifestRelativePath), "utf8");
  const manifest = recordContextSelection(parseYaml(current), result);
  applyStaged(root, [{ relPath: manifestRelativePath, content: stringifyYaml(manifest, { lineWidth: 120 }) }]);
  return manifest;
}

function legacyContextEntry(repoId: string, relativePath: string, phase: string, mode: ContextMode, now: string): SelectedContextEntry {
  return {
    repo_id: repoId, knowledge_id: `legacy-${relativePath.split(/[\\/]/).pop()?.replace(/\.md$/i, "") || "document"}`,
    relative_path: relativePath.replaceAll("\\", "/"), content_revision: "unknown", index_revision: "unknown",
    status: "draft", trust: "draft", phase, context_mode: mode,
    selection_reasons: ["legacy:loaded-document"], freshness: { state: "unavailable", checked_at: now }, resolved_at: now,
  };
}
