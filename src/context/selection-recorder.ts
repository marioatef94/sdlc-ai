import * as fs from "node:fs";
import * as path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isMap, isScalar, parse as parseYaml, parseDocument, stringify as stringifyYaml } from "yaml";
import { applyStaged } from "../utils/filesystem.js";
import type { ContextMode, ContextResolutionResult, SelectedContextEntry } from "./types.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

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

/**
 * Rewrites only the top-level blocks that changed, so the rest of the manifest keeps its exact
 * formatting and comments. Falls back to full serialization when splicing cannot reproduce `next`.
 */
export function serializeManifestUpdate(source: string, next: Record<string, unknown>): string {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const render = (value: unknown) => stringifyYaml(value, { lineWidth: 120 }).replace(/\n/g, eol);
  const full = () => render(next);
  const document = parseDocument(source);
  const root = document.contents;
  if (document.errors.length || !isMap(root) || root.flow) return full();
  const previous = document.toJS() as Record<string, unknown>;
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const seen = new Set<string>();
  for (const pair of root.items as any[]) {
    if (!isScalar(pair.key) || !pair.key.range) return full();
    const key = String(pair.key.value);
    seen.add(key);
    if (Object.hasOwn(next, key) && isDeepStrictEqual(previous[key], next[key])) continue;
    const start: number = pair.key.range[0];
    const end: number = pair.value?.range?.[1] ?? pair.key.range[2];
    let text = Object.hasOwn(next, key) ? render({ [key]: next[key] }) : "";
    if (!source.slice(start, end).endsWith("\n")) text = text.replace(/\r?\n$/, "");
    edits.push({ start, end, text });
  }
  let result = source;
  for (const edit of edits.reverse()) result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  const added = Object.keys(next).filter((key) => !seen.has(key) && next[key] !== undefined);
  if (added.length) result = `${result.replace(/(\r?\n)*$/, eol)}${render(Object.fromEntries(added.map((key) => [key, next[key]])))}`;
  try { return isDeepStrictEqual(parseYaml(result), parseYaml(full())) ? result : full(); } catch { return full(); }
}

export function persistContextSelection(root: string, manifestRelativePath: string, result: ContextResolutionResult): any {
  const current = readBoundedText(path.join(root, manifestRelativePath), MAX_REPOSITORY_TEXT_BYTES, "selection-recorder.ts input");
  const manifest = recordContextSelection(parseYaml(current), result);
  applyStaged(root, [{ relPath: manifestRelativePath, content: serializeManifestUpdate(current, manifest) }]);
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
