import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { CliError } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath } from "../framework/paths.js";
import { serializeLocalConfig } from "../config/local-config.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { containsCredentialMaterial } from "./metadata.js";

export const capabilityProfiles = [
  "frontier-long-horizon", "deep-reasoning", "balanced-engineering", "fast-bounded-worker",
] as const;
export type CapabilityProfile = typeof capabilityProfiles[number];

export function assertModelIdentifier(model: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,199}$/.test(model.trim()) || containsCredentialMaterial(model)) {
    throw new CliError("Use a non-secret model identifier, without whitespace or credential material.");
  }
}

export interface ModelMappingInput {
  agent: string;
  capability: CapabilityProfile;
  model: string;
  verified: boolean;
}

/** Shared mutation semantics for interactive and noninteractive local commands. */
export function setLocalModelMapping(local: any, input: ModelMappingInput, now: string): void {
  if (!capabilityProfiles.includes(input.capability)) throw new CliError(`Unknown capability profile "${input.capability}".`);
  if (!input.model.trim()) throw new CliError("Concrete model identifier is required.");
  assertModelIdentifier(input.model);
  const state = local.agents?.[input.agent];
  if (!state) throw new CliError("The coding agent has no local configuration. Verify its configuration first.");
  state.model_mapping ??= {};
  state.model_mapping_verification ??= {};
  state.model_mapping[input.capability] = input.model.trim();
  state.model_mapping_verification[input.capability] = { status: input.verified ? "passed" : "pending", verified_at: input.verified ? now : null };
}

export function removeLocalModelMapping(local: any, agent: string, capability?: string): void {
  const state = local.agents?.[agent];
  if (!state) return;
  if (capability) {
    delete state.model_mapping?.[capability];
    delete state.model_mapping_verification?.[capability];
  } else { state.model_mapping = {}; state.model_mapping_verification = {}; }
}

export function composeModelMappings(
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  inputs: readonly ModelMappingInput[],
  now: string,
): { plan: Plan; project: any; local: any } {
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const project = effective(target, plan, projectRel);
  const local = structuredClone(effective(target, plan, localRel));
  for (const input of inputs) {
    if (!project.ai_agents?.[input.agent]?.enabled) throw new CliError(`AI coding agent "${input.agent}" is not enabled.`);
    setLocalModelMapping(local, input, now);
  }
  const desired = serializeLocalConfig(local);
  return {
    project,
    local,
    plan: { entries: plan.entries.map((entry) => entry.path === localRel
      ? update(target, entry, desired)
      : entry) },
  };
}

function effective(target: TargetRepoContext, plan: Plan, rel: string): any {
  const entry = plan.entries.find((candidate) => candidate.path === rel);
  const text = entry?.desiredContent ?? readTextIfExists(path.join(target.root, rel));
  if (!text) throw new CliError(`Configuration plan is missing ${rel}.`);
  return parseYaml(text);
}

function update(target: TargetRepoContext, entry: PlanEntry, desiredContent: string): PlanEntry {
  const current = readTextIfExists(path.join(target.root, entry.path));
  const action = current === desiredContent ? "NO_CHANGE" : current === undefined ? "CREATE" : "UPDATE";
  return { ...entry, action, reason: "machine-local verified model mapping", ...(action === "NO_CHANGE" ? { desiredContent: undefined } : { desiredContent }) };
}
