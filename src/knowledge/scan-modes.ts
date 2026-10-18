import * as path from "node:path";
import { CliError } from "../types/index.js";

export type ScanMode = "full" | "business" | "technical" | "feature" | "changed" | "paths";

export interface ScanRequest {
  mode?: ScanMode;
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
  "<native-knowledge> [repo --id <repo-id> | --here] [--scan <full|business|technical|feature|changed|paths>] [mode options]";

export function validateScanRequest(repoRoot: string, request: ScanRequest): ValidatedScan {
  const mode: ScanMode = request.mode === undefined ? "full" : request.mode;
  if (!["full", "business", "technical", "feature", "changed", "paths"].includes(mode)) {
    throw usageError(`Unknown scan mode "${mode}".`);
  }
  if (mode === "feature" && !request.feature?.trim()) {
    throw usageError("Feature scan requires --feature <name>.");
  }
  if (mode === "paths" && !request.paths?.length) {
    throw usageError("Paths scan requires one or more --path <path> arguments.");
  }
  if (mode === "changed" && !request.hasCompatibleBaseline) {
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
  const coverage = mode === "full" ? "Full allowed repo scope" :
    mode === "feature" ? `Feature — ${request.feature!.trim()}` :
      mode === "paths" ? `Paths — ${resolvedPaths.join(", ")}` :
        mode === "changed" ? `Changed since ${request.base?.trim() || "selected baseline"}` :
          `${mode[0]!.toUpperCase()}${mode.slice(1)} knowledge`;
  return {
    mode: mode,
    coverage,
    completeCoverageEligible: mode === "full",
    paths: resolvedPaths,
  };
}

function usageError(message: string): CliError {
  return new CliError(`${message}\nUsage: ${WORKSPACE_KNOWLEDGE_USAGE}`);
}
