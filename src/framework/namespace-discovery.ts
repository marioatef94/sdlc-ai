import * as fs from "node:fs";
import * as path from "node:path";
import { buildNamespaceContext, NamespaceContext, TaskHistoryStorage, withTaskStorage } from "./namespace.js";
import { parseRuntimeManifest, RuntimeManifest } from "../config/manifest.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

export interface NamespaceDiscoveryConfigured {
  status: "configured";
  ns: NamespaceContext;
  manifest: RuntimeManifest;
  manifestPath: string;
}
export interface NamespaceDiscoveryNotConfigured {
  status: "not-configured";
}
export interface NamespaceDiscoveryConflict {
  status: "conflict";
  reason: string;
  candidates: string[];
}
export type NamespaceDiscoveryResult =
  | NamespaceDiscoveryConfigured
  | NamespaceDiscoveryNotConfigured
  | NamespaceDiscoveryConflict;

interface ManifestCandidate {
  candidateDir: string; // e.g. ".acme"
  manifestPath: string;
  manifest: RuntimeManifest;
}

function isValidManifestShape(doc: unknown): doc is RuntimeManifest {
  const m = doc as Partial<RuntimeManifest> | null | undefined;
  return (
    !!m &&
    m.schema_version === 1 &&
    !!m.engine &&
    m.engine.id === "poimen" &&
    !!m.namespace &&
    typeof m.namespace.id === "string" &&
    !!m.paths &&
    typeof m.paths.runtime === "string"
  );
}

/** Inspect immediate hidden-directory candidates of `dir` for a valid runtime manifest. */
function scanDirectoryForManifests(dir: string): ManifestCandidate[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: ManifestCandidate[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(".") || entry.name === "." || entry.name === "..") continue;
    const manifestPath = path.join(dir, entry.name, "manifest.yaml");
    if (!fs.existsSync(manifestPath)) continue;
    let doc: unknown;
    try {
      doc = parseRuntimeManifest(readBoundedText(manifestPath, MAX_REPOSITORY_TEXT_BYTES, "namespace-discovery.ts input"));
    } catch {
      continue; // unparseable manifest is not a valid candidate (not-configured territory, not a conflict)
    }
    if (isValidManifestShape(doc)) found.push({ candidateDir: entry.name, manifestPath, manifest: doc });
  }
  return found;
}

/**
 * Resolve the effective namespace context for an already-configured manifest.
 * `paths.tasks` is a one-time choice locked at first configuration (local or
 * tracked for standalone; always local for workspace) — it is trusted from
 * the manifest rather than recomputed against a single current default, so a
 * repo configured under an earlier default keeps working after the default
 * changes. Only the two values that were ever legitimate to write are
 * accepted; anything else is a mismatch.
 */
function resolveNamespaceFromManifest(manifest: RuntimeManifest): { ns: NamespaceContext; tasksDirValid: boolean } {
  const baseNs = buildNamespaceContext(manifest.namespace.id);
  // A manifest with paths.tasks absent entirely predates task-storage resolution and the
  // local-by-default change; it reconciles to the original tracked default, not the new one.
  const taskHistoryStorage: TaskHistoryStorage =
    manifest.paths.tasks === undefined || manifest.paths.tasks === `${baseNs.projectDir}/tasks` ? "tracked" : "local";
  const ns = manifest.identity ? withTaskStorage(baseNs, {
    mode: manifest.identity.mode,
    workspaceRole: manifest.identity.workspace?.role,
    taskHistoryStorage,
  }) : baseNs;
  const validTasksDirs = new Set([`${baseNs.projectDir}/tasks`, `${baseNs.localDir}/tasks`]);
  const tasksDirValid = manifest.paths.tasks === undefined || validTasksDirs.has(manifest.paths.tasks);
  return { ns, tasksDirValid };
}

/** A manifest whose declared identity/paths do not match its own on-disk location. */
function findManifestMismatch(root: string, candidate: ManifestCandidate): string | undefined {
  const { candidateDir, manifest } = candidate;
  const expectedDir = `.${manifest.namespace.id}`;
  if (candidateDir !== expectedDir) {
    return `Runtime manifest at ${candidateDir}/manifest.yaml declares namespace "${manifest.namespace.id}" but lives in "${candidateDir}" (expected "${expectedDir}").`;
  }
  const { ns, tasksDirValid } = resolveNamespaceFromManifest(manifest);
  if (manifest.paths.runtime !== ns.runtimeDir || manifest.paths.project !== ns.projectDir || manifest.paths.local !== ns.localDir || !tasksDirValid) {
    return `Runtime manifest paths do not match the declared namespace "${manifest.namespace.id}".`;
  }
  if (!fs.existsSync(path.join(root, ns.projectDir))) {
    return `Runtime manifest declares namespace "${manifest.namespace.id}" but ${ns.projectDir}/ does not exist.`;
  }
  return undefined;
}

/**
 * Discover the locked namespace for a target repo: inspects the
 * immediate hidden-directory candidates of `targetRoot` for a valid runtime
 * manifest (engine.id === "poimen"). Exactly one valid manifest is required;
 * zero is "not-configured"; more than one, or one whose declared identity
 * does not match its own on-disk location, is a "conflict".
 */
export function discoverNamespace(targetRoot: string): NamespaceDiscoveryResult {
  const root = path.resolve(targetRoot);
  const found = scanDirectoryForManifests(root);
  if (found.length > 1) {
    return {
      status: "conflict",
      reason: `Multiple runtime manifests found: ${found.map((f) => f.candidateDir).join(", ")}.`,
      candidates: found.map((f) => f.candidateDir),
    };
  }
  if (found.length === 0) return { status: "not-configured" };

  const candidate = found[0]!;
  const mismatch = findManifestMismatch(root, candidate);
  if (mismatch) return { status: "conflict", reason: mismatch, candidates: [candidate.candidateDir] };

  return {
    status: "configured",
    ns: resolveNamespaceFromManifest(candidate.manifest).ns,
    manifest: candidate.manifest,
    manifestPath: candidate.manifestPath,
  };
}
