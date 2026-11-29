import { AdapterDescriptor, FrameworkContext, Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { AgentDetection } from "../config/local-config.js";
import { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath, runtimePath } from "../framework/paths.js";
import { planCoreOutputs } from "./core-materializer.js";
import { planAdapterFiles } from "./adapter-materializer.js";
import { assertFrontmatterParses, assertJsonParses, assertYamlParses } from "../validation/syntax-validator.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { parse as parseYaml } from "yaml";
import { ValidationFailure } from "../types/index.js";
import { ScopeIdentity } from "../config/scope.js";
import * as path from "node:path";
import { readTextIfExists } from "../utils/filesystem.js";
import { normalizeEol } from "../utils/eol.js";
import type { WorkerMaterializationDocuments } from "../rendering/claude-worker-renderer.js";
import { planRetiredWorkflowCleanup } from "./retired-workflow-cleanup.js";
import { LEDGER_FILE, readLedger } from "./generation-ledger.js";

/** Full configuration plan: core outputs first, then adapter-native files. */
export function buildConfigPlan(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  descriptors: readonly AdapterDescriptor[],
  agentIds: readonly string[],
  detections: Record<string, AgentDetection>,
  now: string,
  scope?: ScopeIdentity,
): Plan {
  const coreEntries = planCoreOutputs(ctx, target, ns, agentIds, detections, now, scope);
  const documents = plannedIntegrationDocuments(target, ns, coreEntries);
  const ledger = readLedger(target.root, ns);
  const entries: PlanEntry[] = [
    ...coreEntries,
    ...descriptors.flatMap((descriptor) => planAdapterFiles(ctx, target, ns, descriptor, documents, ledger)),
    ...planRetiredWorkflowCleanup(ctx, target, ns),
  ];
  return { entries };
}

function plannedIntegrationDocuments(target: TargetRepoContext, ns: NamespaceContext, coreEntries: PlanEntry[]): WorkerMaterializationDocuments {
  const readPlanned = (relPath: string): Record<string, any> | undefined => {
    const staged = coreEntries.find((entry) => entry.path === relPath)?.desiredContent;
    const text = staged ?? readTextIfExists(path.join(target.root, relPath));
    if (!text) return undefined;
    try { return parseYaml(text) as Record<string, any>; } catch { return undefined; }
  };
  return { project: readPlanned(projectPath(ns, "project.yaml")), local: readPlanned(localPath(ns, "config.yaml")) };
}

export function planHasConflicts(plan: Plan): boolean {
  return plan.entries.some((e) => e.action === "CONFLICT");
}

export function planWrites(plan: Plan): PlanEntry[] {
  return plan.entries.filter((e) => e.action === "CREATE" || e.action === "UPDATE");
}

export function planDeletes(plan: Plan): PlanEntry[] {
  return plan.entries.filter((e) => e.action === "DELETE");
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
  const generatedLedgerPath = runtimePath(ns, LEDGER_FILE);
  for (const e of planWrites(plan)) {
    const content = e.desiredContent!;
    try {
      const ext = path.posix.extname(e.path).toLowerCase();
      if (ext === ".json") assertJsonParses(content, e.path);
      else if (ext === ".yaml" || ext === ".yml") assertYamlParses(content, e.path);
      else if (ext === ".md" && normalizeEol(content).startsWith("---\n")) assertFrontmatterParses(content, e.path);
      if (e.path === projectConfigPath) {
        schemas.assertValid("project.schema.json", parseYaml(content), e.path);
      }
      if (e.path === localConfigPath) {
        schemas.assertValid("local-config.schema.json", parseYaml(content), e.path);
      }
      if (e.path === generatedLedgerPath) {
        schemas.assertValid("generated-files.schema.json", parseYaml(content), e.path);
      }
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (problems.length) throw new ValidationFailure(problems, "Generated content failed validation (nothing was written)");
}
