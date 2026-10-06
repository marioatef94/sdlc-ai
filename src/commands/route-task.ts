import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { CliError } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";

/** Manifest lifecycle vocabulary → routable phase ids. */
const PHASE_ALIASES: Record<string, string> = { review: "ai_review", "human-review": "human_review" };

export interface TaskRoutingFacts {
  currentPhase?: string;
  risk?: string;
  /** Undefined for older manifests without workflow_selection: they read as the full lifecycle. */
  selectedPhases?: string[];
}

/** Read-only view of the facts routing needs from a task manifest. */
export function readManifest(root: string, ns: NamespaceContext, taskId: string): TaskRoutingFacts {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(taskId)) throw new CliError("Invalid task ID.");
  const rel = `${ns.tasksDir}/${taskId}/manifest.yaml`;
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) throw new CliError(`Task manifest not found: ${rel}`);
  const manifest = parseYaml(fs.readFileSync(file, "utf8")) as any;
  const current = manifest?.lifecycle?.current_phase;
  const selected = manifest?.lifecycle?.workflow_selection?.selected;
  return {
    currentPhase: typeof current === "string" && current ? PHASE_ALIASES[current] ?? current : undefined,
    risk: typeof manifest?.risk?.classification === "string" && manifest.risk.classification ? manifest.risk.classification : undefined,
    selectedPhases: Array.isArray(selected) ? selected.map(String) : undefined,
  };
}
