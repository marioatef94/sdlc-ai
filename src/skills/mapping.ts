import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CliError } from "../types/index.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { SkillScope } from "./types.js";
import { readSkill, validateSkillId } from "./store.js";
import { readBoundedYaml } from "../utils/yaml-files.js";

export const DELIVERY_PHASES = ["requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "reviewer"] as const;
export type DeliveryPhase = typeof DELIVERY_PHASES[number];
export interface SkillMapping {
  skill_id: string;
  scope: SkillScope;
  policy: "suggest";
  phases: DeliveryPhase[];
  /** At least one condition must match. Paths are repository-relative prefixes. */
  path_prefixes: string[];
  topics: string[];
}

export function mappingFile(root: string): string {
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Skill mapping requires a configured Poimen project.");
  return path.join(root, discovery.ns.projectDir, "skill-mappings.yaml");
}

export function readMappings(root: string): SkillMapping[] {
  const file = mappingFile(root);
  if (!fs.existsSync(file)) return [];
  const doc = readBoundedYaml(file) as any;
  if (doc?.version !== 1 || !Array.isArray(doc.mappings)) throw new CliError(`Invalid skill mapping file: ${file}`);
  return doc.mappings.map((item: any) => validateMapping(item));
}

export function validateMapping(item: any): SkillMapping {
  validateSkillId(item.skill_id);
  if (item.scope !== "global" && item.scope !== "project") throw new CliError("Mapping scope must be global or project.");
  if (item.policy !== "suggest") throw new CliError("Require is unavailable: native agent invocation cannot be verified reliably.");
  if (!Array.isArray(item.phases) || !item.phases.length || item.phases.some((phase: string) => !(DELIVERY_PHASES as readonly string[]).includes(phase))) throw new CliError("Mapping phases must name active delivery phases.");
  if (!Array.isArray(item.path_prefixes) || !Array.isArray(item.topics) || !item.path_prefixes.length && !item.topics.length) throw new CliError("Mapping needs at least one path prefix or topic condition.");
  // Normalize harmless spellings (`./src`, `src/`, `src\x`) before the safety check.
  item = { ...item, path_prefixes: item.path_prefixes.map((value: unknown) => typeof value === "string" ? value.replaceAll("\\", "/").replace(/^(\.\/)+/, "").replace(/\/+$/, "") : value) };
  for (const prefix of item.path_prefixes) {
    if (typeof prefix !== "string" || !prefix || prefix.startsWith("/") || /^[A-Za-z]:/.test(prefix) || prefix.replaceAll("\\", "/").split("/").some((part) => part === ".." || part === "." || !part)) throw new CliError(`Unsafe mapping path prefix: ${prefix}`);
  }
  for (const topic of item.topics) if (typeof topic !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(topic)) throw new CliError(`Invalid mapping topic: ${topic}`);
  return { skill_id: item.skill_id, scope: item.scope, policy: "suggest", phases: [...new Set(item.phases as string[])] as DeliveryPhase[], path_prefixes: [...new Set((item.path_prefixes as string[]).map((v) => v.replaceAll("\\", "/")))], topics: [...new Set(item.topics as string[])] };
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
    if (!mapping.phases.includes(phase as DeliveryPhase)) continue;
    const skill = readSkill(mapping.scope, mapping.skill_id, root, discoverNamespace(root).status === "configured" ? (discoverNamespace(root) as any).ns : undefined, env);
    if (!skill || skill.meta.status !== "active") continue;
    const prefix = mapping.path_prefixes.find((p) => changedPaths.some((input) => input.replaceAll("\\", "/") === p || input.replaceAll("\\", "/").startsWith(`${p}/`)));
    const topic = mapping.topics.find((t) => topics.includes(t));
    if (!prefix && !topic) continue;
    results.push({ mapping, reason: prefix ? `path prefix ${prefix}` : `topic ${topic}`, content_identity: createHash("sha256").update(JSON.stringify({ instructions: skill.instructions, files: skill.files ?? {} })).digest("hex") });
  }
  return results;
}
