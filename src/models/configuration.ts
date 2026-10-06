import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { CliError } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath } from "../framework/paths.js";
import { serializeLocalConfig } from "../config/local-config.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { syncPersistedRoutes, upsertAgentRoute } from "../routing/model-routes.js";

export const capabilityProfiles = [
  "frontier-long-horizon", "deep-reasoning", "balanced-engineering", "fast-bounded-worker",
] as const;
export type CapabilityProfile = typeof capabilityProfiles[number];

export interface ModelMappingInput {
  agent: string;
  capability: CapabilityProfile;
  model: string;
  verified: boolean;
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
    if (!capabilityProfiles.includes(input.capability)) throw new CliError(`Unknown capability profile "${input.capability}".`);
    if (!input.model.trim()) throw new CliError("Concrete model identifier is required.");
    local.agents[input.agent].model_mapping ??= {};
    local.agents[input.agent].model_mapping_verification ??= {};
    local.agents[input.agent].model_mapping[input.capability] = input.model.trim();
    local.agents[input.agent].model_mapping_verification[input.capability] = {
      status: input.verified ? "passed" : "pending",
      verified_at: input.verified ? now : null,
    };
  }
  // Once routing is confirmed, this interactive journey edits the same routes as `poimen model route`.
  const routed = syncPersistedRoutes(project, effective(target, plan, localRel), local, (routes) => inputs.reduce(
    (current, input) => upsertAgentRoute(current, input.capability, input.agent, input.model.trim(), input.verified, now), routes));
  const desired = serializeLocalConfig(routed);
  return {
    project,
    local: routed,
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
