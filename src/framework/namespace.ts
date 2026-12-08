import { CliError } from "../types/index.js";
import { registeredAdapterIds } from "../adapters/registry.js";

/**
 * A first-configuration project namespace: controls the Poimen-owned
 * directories, generated instructions, managed markers, and coding-agent
 * skill prefixes materialized into a target repo. The engine identity
 * ("poimen") never changes; the namespace is the project-facing brand.
 */
export interface NamespaceContext {
  id: string;
  displayName: string;
  runtimeDir: string;
  projectDir: string;
  localDir: string;
  tasksDir: string;
  skillPrefix: string;
  managedMarkerPrefix: string;
}

export type TaskHistoryStorage = "local" | "tracked";

export interface TaskStorageIdentity {
  mode: "standalone" | "workspace";
  workspaceRole?: "root" | "member";
  /**
   * Standalone mode only; ignored for workspace mode, which is always local.
   * Defaults to "local". Locked at first configuration alongside the
   * namespace itself — changing it later requires a dedicated migration
   * workflow, since paths.tasks is baked into every already-written task
   * directory path.
   */
  taskHistoryStorage?: TaskHistoryStorage;
}

export const DEFAULT_NAMESPACE_ID = "poimen";

/** Lower-case kebab-case, 2-32 characters, starting with a letter. */
const NAMESPACE_SHAPE = /^[a-z][a-z0-9-]{1,31}$/;

/**
 * Reserved identifiers: engine identity, native agent/tool directory names,
 * and generic filesystem names that would collide with well-known
 * repo conventions if used as a namespace.
 */
export const RESERVED_NAMESPACES: ReadonlySet<string> = new Set([
  // Every registered adapter id is reserved, so a new adapter needs no edit here.
  ...registeredAdapterIds(),
  "claude",
  "openai",
  "gemini",
  "antigravity",
  "google",
  "anthropic",
  "agents",
  "agent",
  "git",
  "github",
  "gitlab",
  "node-modules",
  "npm",
  "npx",
  "src",
  "dist",
  "lib",
  "build",
  "test",
  "tests",
  "config",
  "init",
  "local",
  "project",
  "framework",
  "cli",
  "vscode",
  "idea",
]);

/**
 * Validate a candidate namespace id (shape + reserved names only — this
 * check is pure and does not depend on any target repo). Throws
 * CliError with an actionable message on the first violation found.
 */
export function validateNamespaceId(id: string): void {
  if (id !== id.toLowerCase()) {
    throw new CliError(`Invalid namespace "${id}": must be lower-case.`);
  }
  if (/\s/.test(id)) {
    throw new CliError(`Invalid namespace "${id}": must not contain whitespace.`);
  }
  if (id.includes(".") || id.includes("/") || id.includes("\\")) {
    throw new CliError(`Invalid namespace "${id}": must not contain dots or path separators.`);
  }
  if (id.startsWith("-") || id.endsWith("-")) {
    throw new CliError(`Invalid namespace "${id}": must not start or end with a hyphen.`);
  }
  if (id.includes("--")) {
    throw new CliError(`Invalid namespace "${id}": must not contain consecutive hyphens.`);
  }
  if (!NAMESPACE_SHAPE.test(id)) {
    throw new CliError(
      `Invalid namespace "${id}": must match ${NAMESPACE_SHAPE} (lower-case kebab-case, 2-32 characters, starting with a letter).`,
    );
  }
  if (RESERVED_NAMESPACES.has(id)) {
    throw new CliError(`Namespace "${id}" is reserved and cannot be used as a project namespace.`);
  }
}

/**
 * Deterministic display-name derivation for this phase (no separate
 * display-name option yet): each hyphen-separated segment is capitalized
 * and joined with spaces — "acme" -> "Acme", "acme-corp" -> "Acme Corp".
 */
export function deriveDisplayName(id: string): string {
  return id
    .split("-")
    .map((seg) => (seg.length ? seg[0]!.toUpperCase() + seg.slice(1) : seg))
    .join(" ");
}

/** Build the immutable NamespaceContext for a validated namespace id. */
export function buildNamespaceContext(id: string, taskTier: "project" | "local" = "project"): NamespaceContext {
  validateNamespaceId(id);
  const projectDir = `.${id}-project`;
  const localDir = `.${id}-local`;
  return {
    id,
    displayName: deriveDisplayName(id),
    runtimeDir: `.${id}`,
    projectDir,
    localDir,
    tasksDir: `${taskTier === "local" ? localDir : projectDir}/tasks`,
    skillPrefix: id,
    managedMarkerPrefix: id,
  };
}

/**
 * Task history storage: local by default in every mode. Workspace mode is
 * always machine-local (never shared across machines via Git). Standalone
 * mode is local by default too, unless "tracked" is explicitly chosen at
 * first configuration, in which case curated task artifacts are committed
 * under the tracked project directory instead.
 */
export function withTaskStorage(ns: NamespaceContext, identity: TaskStorageIdentity): NamespaceContext {
  const tracked = identity.mode === "standalone" && identity.taskHistoryStorage === "tracked";
  return { ...ns, tasksDir: `${tracked ? ns.projectDir : ns.localDir}/tasks` };
}
