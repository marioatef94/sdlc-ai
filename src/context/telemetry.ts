import * as fs from "node:fs";
import * as path from "node:path";
import { applyStaged } from "../utils/filesystem.js";
import type { ContextTelemetry } from "./types.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

export function serializeContextTelemetry(telemetry: ContextTelemetry): string {
  const safe = structuredClone(telemetry);
  safe.blocked_repositories = safe.blocked_repositories.map(repoIdOnly);
  safe.unavailable_repositories = safe.unavailable_repositories.map(repoIdOnly);
  return `${JSON.stringify(safe)}\n`;
}

export function appendContextTelemetry(root: string, relativePath: string, telemetry: ContextTelemetry): void {
  const target = path.join(root, relativePath);
  const existing = fs.existsSync(target) ? readBoundedText(target, MAX_REPOSITORY_TEXT_BYTES, "telemetry.ts input") : "";
  applyStaged(root, [{ relPath: relativePath, content: existing + serializeContextTelemetry(telemetry) }]);
}

function repoIdOnly(value: string): string { return value.replace(/[^a-z0-9-]/gi, ""); }
