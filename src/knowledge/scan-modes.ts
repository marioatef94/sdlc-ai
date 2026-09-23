import * as path from "node:path";
import { CliError } from "../types/index.js";

export type ScanMode = "full" | "business" | "technical" | "feature" | "changed" | "paths";

export interface ScanRequest {
  mode: ScanMode;
  feature?: string;
  base?: string;
  paths?: string[];
  hasCompatibleBaseline?: boolean;
}

export interface ValidatedScan {
  mode: ScanMode;
  coverage: string;
  completeCoverageEligible: boolean;
  paths: string[];
}

export const WORKSPACE_KNOWLEDGE_USAGE =
  "<workspace-knowledge> [repo --id <repo-id> | --here] --scan <full|business|technical|feature|changed|paths> [mode options]";

export function validateScanRequest(repoRoot: string, request: ScanRequest): ValidatedScan {
  if (!["full", "business", "technical", "feature", "changed", "paths"].includes(request.mode)) {
    throw usageError(`Unknown scan mode "${request.mode}".`);
  }
  if (request.mode === "feature" && !request.feature?.trim()) {
    throw usageError("Feature scan requires --feature <name>.");
  }
  if (request.mode === "paths" && !request.paths?.length) {
    throw usageError("Paths scan requires one or more --path <path> arguments.");
  }
  if (request.mode === "changed" && !request.hasCompatibleBaseline) {
    throw new CliError("Changed scan requires an existing compatible knowledge baseline. Run a full, business, or technical initialization first.");
  }
  const root = path.resolve(repoRoot);
  const resolvedPaths = (request.paths ?? []).map((candidate) => {
    const resolved = path.resolve(root, candidate);
    const relative = path.relative(root, resolved);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw usageError(`Path "${candidate}" is outside the repo boundary.`);
    }
    return relative || ".";
  });
  const coverage = request.mode === "full" ? "Full allowed repo scope" :
    request.mode === "feature" ? `Feature — ${request.feature!.trim()}` :
      request.mode === "paths" ? `Paths — ${resolvedPaths.join(", ")}` :
        request.mode === "changed" ? `Changed since ${request.base?.trim() || "selected baseline"}` :
          `${request.mode[0]!.toUpperCase()}${request.mode.slice(1)} knowledge`;
  return {
    mode: request.mode,
    coverage,
    completeCoverageEligible: request.mode === "full",
    paths: resolvedPaths,
  };
}

function usageError(message: string): CliError {
  return new CliError(`${message}\nUsage: ${WORKSPACE_KNOWLEDGE_USAGE}`);
}
