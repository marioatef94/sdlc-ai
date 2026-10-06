import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CliError } from "../types/index.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { SkillScope } from "./types.js";
import { readSkill, validateSkillId } from "./store.js";

export const DELIVERY_PHASES = ["requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "reviewer"] as const;
export type DeliveryPhase = typeof DELIVERY_PHASES[number];
/**
 * Project-approved skill activation. The skill's own metadata never sets this:
 * only a human-confirmed mapping does.
 *  - manual:   available on explicit invocation only (also the behavior of an unmapped skill)
 *  - suggest:  "Suggest when relevant" — surfaced as a candidate when conditions match
 *  - required: "Required when applicable" — surfaced as required; native invocation is
 *              still not attested by Poimen, so evidence stays unverified
 */
export type SkillActivation = "manual" | "suggest" | "required";
export const SKILL_ACTIVATIONS = ["manual", "suggest", "required"] as const;
export const SKILL_ACTIVATION_LABELS: Record<SkillActivation, string> = {
  manual: "Manual only",
  suggest: "Suggest when relevant",
  required: "Required when applicable",
};

export interface SkillMapping {
  skill_id: string;
  scope: SkillScope;
  policy: SkillActivation;
  /** Empty = lifecycle-independent: the skill may apply inside any active phase or outside one. */
  phases: DeliveryPhase[];
  /** At least one condition must match. Paths are repository-relative prefixes. */
  path_prefixes: string[];
  topics: string[];
  /** Optional human-readable contexts ("sprint planning"); matched as topic slugs. */
  relevant_when?: string[];
}

export function contextSlug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function mappingFile(root: string): string {
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Skill mapping requires a configured Poimen project.");
  return path.join(root, discovery.ns.projectDir, "skill-mappings.yaml");
}

export function readMappings(root: string): SkillMapping[] {
  const file = mappingFile(root);
  if (!fs.existsSync(file)) return [];
  const doc = parseYaml(fs.readFileSync(file, "utf8")) as any;
  if (doc?.version !== 1 || !Array.isArray(doc.mappings)) throw new CliError(`Invalid skill mapping file: ${file}`);
  return doc.mappings.map((item: any) => validateMapping(item));
}

export function validateMapping(item: any): SkillMapping {
  validateSkillId(item.skill_id);
  if (item.scope !== "global" && item.scope !== "project") throw new CliError("Mapping scope must be global or project.");
  if (!(SKILL_ACTIVATIONS as readonly string[]).includes(item.policy)) throw new CliError(`Mapping activation must be one of: ${SKILL_ACTIVATIONS.join(", ")}.`);
  const policy = item.policy as SkillActivation;
  const phases = item.phases ?? [];
  const relevantWhen = item.relevant_when ?? [];
  if (!Array.isArray(phases) || phases.some((phase: string) => !(DELIVERY_PHASES as readonly string[]).includes(phase))) throw new CliError("Mapping phases must name active delivery phases.");
  if (!Array.isArray(item.path_prefixes) || !Array.isArray(item.topics) || !Array.isArray(relevantWhen)) throw new CliError("Mapping conditions must be lists.");
  if (policy !== "manual" && !item.path_prefixes.length && !item.topics.length && !relevantWhen.length) throw new CliError("Mapping needs at least one path prefix, topic, or relevant-when condition.");
  for (const prefix of item.path_prefixes) {
    if (typeof prefix !== "string" || !prefix || prefix.startsWith("/") || /^[A-Za-z]:/.test(prefix) || prefix.replaceAll("\\", "/").split("/").some((part) => part === ".." || part === "." || !part)) throw new CliError(`Unsafe mapping path prefix: ${prefix}`);
  }
  for (const topic of item.topics) if (typeof topic !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(topic)) throw new CliError(`Invalid mapping topic: ${topic}`);
  for (const context of relevantWhen) if (typeof context !== "string" || !/^[a-z0-9][a-z0-9 -]{0,63}$/.test(context)) throw new CliError(`Invalid relevant-when context: ${context}`);
  return {
    skill_id: item.skill_id, scope: item.scope, policy,
    phases: [...new Set(phases as string[])] as DeliveryPhase[],
    path_prefixes: [...new Set((item.path_prefixes as string[]).map((v) => v.replaceAll("\\", "/")))],
    topics: [...new Set(item.topics as string[])],
    ...(relevantWhen.length ? { relevant_when: [...new Set(relevantWhen as string[])] } : {}),
  };
}

/**
 * Pure applicability check shared by `context resolve` and routing resolution.
 * Manual-only mappings never match: they are used on explicit invocation only.
 */
export function mappingMatch(mapping: SkillMapping, phase: string | undefined, topics: readonly string[], changedPaths: readonly string[]): string | undefined {
  if (mapping.policy === "manual") return undefined;
  if (mapping.phases.length && (!phase || !mapping.phases.includes(phase as DeliveryPhase))) return undefined;
  const prefix = mapping.path_prefixes.find((p) => changedPaths.some((input) => input.replaceAll("\\", "/") === p || input.replaceAll("\\", "/").startsWith(`${p}/`)));
  if (prefix) return `path prefix ${prefix}`;
  const topic = mapping.topics.find((t) => topics.includes(t));
  if (topic) return `topic ${topic}`;
  const context = (mapping.relevant_when ?? []).find((value) => topics.includes(contextSlug(value)));
  if (context) return `relevant when ${context}`;
  return undefined;
}

export function writeMappings(root: string, mappings: SkillMapping[]): void {
  const file = mappingFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, stringifyYaml({ version: 1, mappings }, { lineWidth: 120 }), "utf8");
  fs.renameSync(temporary, file);
}

export function matchMappings(root: string, phase: string, topics: string[], changedPaths: string[], env: NodeJS.ProcessEnv = process.env): Array<{ mapping: SkillMapping; reason: string; content_identity: string }> {
  const results: Array<{ mapping: SkillMapping; reason: string; content_identity: string }> = [];
  for (const mapping of readMappings(root)) {
    const reason = mappingMatch(mapping, phase, topics, changedPaths);
    if (!reason) continue;
    const skill = readSkill(mapping.scope, mapping.skill_id, root, discoverNamespace(root).status === "configured" ? (discoverNamespace(root) as any).ns : undefined, env);
    if (!skill || skill.meta.status !== "active") continue;
    results.push({ mapping, reason, content_identity: createHash("sha256").update(JSON.stringify({ instructions: skill.instructions, files: skill.files ?? {} })).digest("hex") });
  }
  return results;
}
