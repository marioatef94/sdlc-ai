import { CliError } from "../types/index.js";
import { NamespaceContext } from "./namespace.js";

/** Central namespace-resolved path helpers — never hardcode `.poimen*` paths directly. */
export function runtimePath(ns: NamespaceContext, relPath = ""): string {
  return relPath ? `${ns.runtimeDir}/${relPath}` : ns.runtimeDir;
}

export function projectPath(ns: NamespaceContext, relPath = ""): string {
  return relPath ? `${ns.projectDir}/${relPath}` : ns.projectDir;
}

export function localPath(ns: NamespaceContext, relPath = ""): string {
  return relPath ? `${ns.localDir}/${relPath}` : ns.localDir;
}

export function taskPath(ns: NamespaceContext, relPath = ""): string {
  return relPath ? `${ns.tasksDir}/${relPath}` : ns.tasksDir;
}

export function skillName(ns: NamespaceContext, operation: string): string {
  return `${ns.skillPrefix}-${operation}`;
}

export function managedMarkers(ns: NamespaceContext): { start: string; end: string } {
  return {
    start: `<!-- ${ns.managedMarkerPrefix}:managed:start -->`,
    end: `<!-- ${ns.managedMarkerPrefix}:managed:end -->`,
  };
}

export function hashManagedMarkers(ns: NamespaceContext): { start: string; end: string } {
  return {
    start: `# ${ns.managedMarkerPrefix}:managed:start`,
    end: `# ${ns.managedMarkerPrefix}:managed:end`,
  };
}

const TOKEN_RESOLVERS: Record<string, (ns: NamespaceContext) => string> = {
  "namespace.id": (ns) => ns.id,
  "namespace.display_name": (ns) => ns.displayName,
  "paths.runtime": (ns) => ns.runtimeDir,
  "paths.project": (ns) => ns.projectDir,
  "paths.local": (ns) => ns.localDir,
  "paths.tasks": (ns) => ns.tasksDir,
  "commands.skill_prefix": (ns) => ns.skillPrefix,
  "managed.marker_prefix": (ns) => ns.managedMarkerPrefix,
};

const TOKEN_PATTERN = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

/**
 * Substitute every `{{token}}` in `text` with its namespace-resolved value.
 * Fails loudly (rather than emitting broken generated content) if an unknown
 * or otherwise unresolved token remains after substitution.
 */
export function renderTokens(text: string, ns: NamespaceContext, context: string): string {
  const rendered = text.replace(TOKEN_PATTERN, (whole, key: string) => {
    const resolve = TOKEN_RESOLVERS[key];
    if (!resolve) throw new CliError(`Unknown template token {{${key}}} in ${context}.`);
    return resolve(ns);
  });
  const leftover = rendered.match(/\{\{[^{}]*\}\}/);
  if (leftover) {
    throw new CliError(`Unresolved template token ${leftover[0]} remains in ${context}.`);
  }
  return rendered;
}
