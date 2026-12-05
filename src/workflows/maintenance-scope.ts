export type MaintenanceScope = "global" | "project";

export const MAINTENANCE_SCOPE_VALUES = ["global", "project"] as const;
export const MAINTENANCE_ARGUMENT_HINT = "[--scope global|project] <request>";

export interface MaintenanceArguments {
  scope: MaintenanceScope;
  request: string[];
}

/**
 * Parse already-tokenized native maintenance arguments. Agent wrappers still pass the
 * original arguments to the authoritative workflow; this shared parser captures the
 * deterministic scope contract for renderers, tests, and future native runtimes.
 */
export function parseMaintenanceArguments(args: readonly string[]): MaintenanceArguments {
  let scope: MaintenanceScope = "global";
  let suppliedScope: MaintenanceScope | undefined;
  const request: string[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const token = args[index]!;
    if (token !== "--scope") {
      if (token.startsWith("--scope=")) throw usageError("Use --scope followed by global or project.");
      request.push(token);
      continue;
    }

    const value = args[index + 1];
    if (value !== "global" && value !== "project") throw usageError(`Invalid scope ${JSON.stringify(value ?? "")}.`);
    if (suppliedScope && suppliedScope !== value) throw usageError("Conflicting --scope values were supplied.");
    suppliedScope = value;
    scope = value;
    index += 1;
  }

  if (request.length === 0) throw usageError("A maintenance request is required.");
  return { scope, request };
}

function usageError(message: string): Error {
  return new Error(`${message} Usage: ${MAINTENANCE_ARGUMENT_HINT}. Valid scope values: global, project.`);
}
