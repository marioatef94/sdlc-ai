import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { resolvePoimenHome } from "../framework/global-home.js";
import { assertModelIdentifier, capabilityProfiles } from "./configuration.js";
import { CliError } from "../types/index.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

/** Machine-local, cross-project model defaults. No credentials or project knowledge. */
export function globalModelFile(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolvePoimenHome(env), "model-mappings.yaml");
}

export interface GlobalModelMappings {
  schema_version: 1;
  agents: Record<string, {
    model_mapping: Record<string, string>;
    model_mapping_verification: Record<string, { status: "pending" | "passed" | "failed"; verified_at: string | null }>;
  }>;
}

export function readGlobalModels(env: NodeJS.ProcessEnv = process.env): GlobalModelMappings {
  const file = globalModelFile(env);
  if (!fs.existsSync(file)) return { schema_version: 1, agents: {} };
  if (fs.lstatSync(file).isSymbolicLink()) throw new CliError("Global model mappings cannot be a symlink.");
  const doc = readBoundedYaml(file) as GlobalModelMappings;
  validateGlobalModels(doc);
  return doc;
}

export function validateGlobalModels(doc: GlobalModelMappings): void {
  if (doc?.schema_version !== 1 || !doc.agents || typeof doc.agents !== "object" || Array.isArray(doc.agents)) {
    throw new CliError("Invalid global model mappings; resolve the file before continuing.");
  }
  for (const [agent, data] of Object.entries(doc.agents)) {
    if (!/^[a-z][a-z0-9-]*$/.test(agent) || !data?.model_mapping || !data.model_mapping_verification) throw new CliError("Invalid global model agent entry.");
    for (const [profile, model] of Object.entries(data.model_mapping)) {
      if (!capabilityProfiles.includes(profile as typeof capabilityProfiles[number]) || typeof model !== "string") throw new CliError("Invalid global model capability.");
      assertModelIdentifier(model);
      const evidence = data.model_mapping_verification[profile];
      if (!evidence || !["pending", "passed", "failed"].includes(evidence.status) || (evidence.status === "passed" && !evidence.verified_at)) throw new CliError("Invalid global model verification state.");
    }
  }
}

export function writeGlobalModels(doc: GlobalModelMappings, env: NodeJS.ProcessEnv = process.env): void {
  const file = globalModelFile(env);
  readGlobalModels(env); // refuse invalid existing input and symlink destinations
  validateGlobalModels(doc);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + ".tmp-" + process.pid;
  try {
    fs.writeFileSync(tmp, "# Machine-local global model defaults. Project settings override these. Never store credentials.\n" + stringifyYaml(doc), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

/** Per-project mapping wins by key. An explicit project mapping with pending evidence
 * must block rather than silently fall through to a verified global mapping. */
export function effectiveModelConfig(local: any, global: GlobalModelMappings): any {
  const effective = structuredClone(local);
  effective.agents ??= {};
  for (const [id, fallback] of Object.entries(global.agents)) {
    const current = effective.agents[id];
    if (!current) continue; // a global default never enables an absent/unavailable coding agent
    const overrides = current.model_mapping ?? {};
    current.model_mapping = { ...fallback.model_mapping, ...overrides };
    current.model_mapping_verification = { ...fallback.model_mapping_verification, ...(current.model_mapping_verification ?? {}) };
  }
  return effective;
}
