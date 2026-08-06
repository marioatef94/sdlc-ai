import * as fs from "node:fs";
import * as path from "node:path";
import { buildNamespaceContext, NamespaceContext, withTaskStorage } from "./namespace.js";
import { parseRuntimeManifest, RuntimeManifest } from "../config/manifest.js";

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
  candidateDir: string; // e.g. ".konovo"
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
      doc = parseRuntimeManifest(fs.readFileSync(manifestPath, "utf8"));
    } catch {
      continue; // unparseable manifest is not a valid candidate (not-configured territory, not a conflict)
    }
    if (isValidManifestShape(doc)) found.push({ candidateDir: entry.name, manifestPath, manifest: doc });
  }
  return found;
}

/** A manifest whose declared identity/paths do not match its own on-disk location. */
function findManifestMismatch(root: string, candidate: ManifestCandidate): string | undefined {
  const { candidateDir, manifest } = candidate;
  const expectedDir = `.${manifest.namespace.id}`;
  if (candidateDir !== expectedDir) {
    return `Runtime manifest at ${candidateDir}/manifest.yaml declares namespace "${manifest.namespace.id}" but lives in "${candidateDir}" (expected "${expectedDir}").`;
  }
  const baseNs = buildNamespaceContext(manifest.namespace.id);
  const ns = manifest.identity ? withTaskStorage(baseNs, {
    mode: manifest.identity.mode,
    workspaceRole: manifest.identity.workspace?.role,
  }) : baseNs;
  if (manifest.paths.runtime !== ns.runtimeDir || manifest.paths.project !== ns.projectDir || manifest.paths.local !== ns.localDir ||
    (manifest.paths.tasks !== undefined && manifest.paths.tasks !== ns.tasksDir)) {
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
    ns: candidate.manifest.identity ? withTaskStorage(buildNamespaceContext(candidate.manifest.namespace.id), {
      mode: candidate.manifest.identity.mode,
      workspaceRole: candidate.manifest.identity.workspace?.role,
    }) : buildNamespaceContext(candidate.manifest.namespace.id),
    manifest: candidate.manifest,
    manifestPath: candidate.manifestPath,
  };
}
