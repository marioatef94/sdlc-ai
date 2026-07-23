import { AdapterDescriptor, FrameworkContext, Plan, PlanEntry, TargetRepositoryContext } from "../types/index.js";
import { AgentDetection } from "../config/local-config.js";
import { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath } from "../framework/paths.js";
import { planCoreOutputs } from "./core-materializer.js";
import { planAdapterFiles } from "./adapter-materializer.js";
import { assertFrontmatterParses, assertJsonParses, assertYamlParses } from "../validation/syntax-validator.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { parse as parseYaml } from "yaml";
import { ValidationFailure } from "../types/index.js";
import { ScopeIdentity } from "../config/scope.js";

/** Full configuration plan: core outputs first, then adapter-native files. */
export function buildConfigPlan(
  ctx: FrameworkContext,
  target: TargetRepositoryContext,
  ns: NamespaceContext,
  descriptors: readonly AdapterDescriptor[],
  agentIds: readonly string[],
  detections: Record<string, AgentDetection>,
  now: string,
  scope?: ScopeIdentity,
): Plan {
  const entries: PlanEntry[] = [
    ...planCoreOutputs(ctx, target, ns, agentIds, detections, now, scope),
    ...descriptors.flatMap((descriptor) => planAdapterFiles(ctx, target, ns, descriptor)),
  ];
  return { entries };
}

export function planHasConflicts(plan: Plan): boolean {
  return plan.entries.some((e) => e.action === "CONFLICT");
}

export function planWrites(plan: Plan): PlanEntry[] {
  return plan.entries.filter((e) => e.action === "CREATE" || e.action === "UPDATE");
}

/**
 * Validate every staged result BEFORE any write: generated YAML/JSON parses,
 * generated frontmatter parses, and schema-bound documents validate.
 * No partial writes after a validation failure.
 */
export function validatePlannedContent(ctx: FrameworkContext, ns: NamespaceContext, plan: Plan, schemas: SchemaValidator): void {
  const problems: string[] = [];
  const projectConfigPath = projectPath(ns, "project.yaml");
  const localConfigPath = localPath(ns, "config.yaml");
  for (const e of planWrites(plan)) {
    const content = e.desiredContent!;
    try {
      if (e.path.endsWith(".json")) assertJsonParses(content, e.path);
      else if (e.path.endsWith(".yaml") || e.path.endsWith(".yml")) assertYamlParses(content, e.path);
      else if (e.path.endsWith(".md") && content.startsWith("---\n")) assertFrontmatterParses(content, e.path);
      if (e.path === projectConfigPath) {
        schemas.assertValid("project.schema.json", parseYaml(content), e.path);
      }
      if (e.path === localConfigPath) {
        schemas.assertValid("local-config.schema.json", parseYaml(content), e.path);
      }
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (problems.length) throw new ValidationFailure(problems, "Generated content failed validation (nothing was written)");
}
