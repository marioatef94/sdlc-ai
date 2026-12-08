import * as fs from "node:fs";
import * as path from "node:path";
import { parseIndexReferences } from "./index-reader.js";
import { resolveTaskContext } from "./resolver.js";
import { resolveRepositoryFile, resolveRepositoryRoutes } from "./repository-router.js";
import type { ContextResolutionInput } from "./types.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

export interface ContextBenchmarkResult {
  fixture_name: string;
  eager_bytes: number;
  eager_estimated_tokens: number;
  selected_bytes: number;
  selected_estimated_tokens: number;
  reduction_percentage: number;
  candidates: number;
  bodies_loaded: number;
  context_mode: string;
  measurement: "bytes-measured-tokens-estimated";
}

export function runContextBenchmark(fixtureName: string, input: ContextResolutionInput): ContextBenchmarkResult {
  const resolution = resolveTaskContext(input);
  const routes = resolveRepositoryRoutes(input).routes.filter((route) => route.placement === "target-repo");
  let eagerBytes = 0;
  for (const route of routes) {
    const indexFile = resolveRepositoryFile(route.root, route.indexRelativePath);
    if (!fs.existsSync(indexFile)) continue;
    const index = readBoundedText(indexFile, MAX_REPOSITORY_TEXT_BYTES, "benchmark.ts input");
    eagerBytes += Buffer.byteLength(index, "utf8");
    const root = path.dirname(indexFile);
    for (const reference of parseIndexReferences(index)) {
      const file = resolveRepositoryFile(root, reference);
      if (fs.existsSync(file)) eagerBytes += fs.statSync(file).size;
    }
  }
  const selectedBytes = resolution.telemetry.estimated_bytes_loaded;
  return {
    fixture_name: fixtureName,
    eager_bytes: eagerBytes,
    eager_estimated_tokens: Math.ceil(eagerBytes / 4),
    selected_bytes: selectedBytes,
    selected_estimated_tokens: Math.ceil(selectedBytes / 4),
    reduction_percentage: eagerBytes === 0 ? 0 : Number((((eagerBytes - selectedBytes) / eagerBytes) * 100).toFixed(2)),
    candidates: resolution.telemetry.candidate_documents_identified,
    bodies_loaded: resolution.telemetry.document_bodies_loaded,
    context_mode: resolution.telemetry.context_mode,
    measurement: "bytes-measured-tokens-estimated",
  };
}
