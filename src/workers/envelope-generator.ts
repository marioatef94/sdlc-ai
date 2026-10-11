import { stringify as stringifyYaml } from "yaml";
import { assertLocalRoutingStorage } from "../models/local-storage.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { loadFramework } from "../config/framework-loader.js";
import type { ContextMode, SelectedContextEntry } from "../context/types.js";
import type { ResolvedIntegrationBinding } from "../integrations/binding-resolver.js";
import { resolveRules } from "../guardrails/catalog.js";
import type { FrameworkContext } from "../types/index.js";
import { CliError } from "../types/index.js";
import { applyStaged } from "../utils/filesystem.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { createEnvelopeV2, validateEnvelopeSemantics, type WorkerEnvelopeV2 } from "./envelope-validator.js";

export interface WorkerEnvelopeGenerationInput {
  worker: string;
  taskId: string;
  phase: string;
  objective: string;
  approvedRepositoryIds: string[];
  selectedContext: SelectedContextEntry[];
  allowedReadPaths: string[];
  allowedWritePaths: string[];
  requiredOutputArtifact: string;
  guardrailRuleIds?: string[];
  integrationPermissions?: Record<string, Record<string, string>>;
  integrationBinding?: ResolvedIntegrationBinding;
  evidenceRequirements?: string[];
  contextMode: ContextMode;
  generatedAt: string;
  sequence: number;
}

export function generateWorkerEnvelope(ctx: FrameworkContext, input: WorkerEnvelopeGenerationInput): WorkerEnvelopeV2 {
  const worker = ctx.workerCatalog[input.worker];
  if (!worker) throw new CliError(`Cannot generate an envelope for unknown worker "${input.worker}".`);
  if (!worker.allowed_phases.includes(input.phase)) throw new CliError(`${input.worker} is not permitted in phase ${input.phase}.`);
  if (!input.approvedRepositoryIds.length) throw new CliError("Worker envelope requires explicit approved repository scope.");
  if (input.worker === "integration-agent" && (!input.integrationBinding || input.integrationBinding.allowed_tools.length === 0)) {
    throw new CliError("integration-agent has no verified adapter-native worker tool binding; parent integration access is not inherited.");
  }
  const selectedRuleIds = [...new Set([...ctx.guardrailCatalog.kernelRuleIds, ...(input.guardrailRuleIds ?? [])])];
  const selectedRules = resolveRules(ctx.guardrailCatalog, selectedRuleIds).map(({ id, rule }) => ({ id, rule }));
  const allowedScope = [...new Set([...input.allowedReadPaths, ...input.selectedContext.map((entry) => entry.relative_path)])].sort();
  const envelope = createEnvelopeV2({
    worker: input.worker,
    objective: input.objective,
    task: { id: input.taskId, phase: input.phase },
    allowed_scope: { description: `Approved repositories: ${[...input.approvedRepositoryIds].sort().join(", ")}`, paths: allowedScope },
    prohibited_actions: [
      "scan repositories or knowledge outside allowed_scope",
      "expand repository or context scope without parent approval",
      "write outside write_boundaries",
      "assume parent filesystem, integration, MCP, or tool access",
      ...(input.evidenceRequirements ?? []).map((requirement) => `report evidence honestly: ${requirement}`),
    ],
    required_artifacts: [input.requiredOutputArtifact],
    selected_knowledge: input.selectedContext,
    selected_guardrails: { catalog_version: ctx.guardrailCatalog.catalogVersion, catalog_hash: ctx.guardrailCatalog.catalogHash, rules: selectedRules },
    integration_permissions: input.integrationPermissions ?? {},
    ...(input.integrationBinding ? { integration_binding: input.integrationBinding } : {}),
    write_boundaries: [...new Set(input.allowedWritePaths)].sort(),
    output_contract: { return_lines: 3, artifact_reference: input.requiredOutputArtifact },
    escalation: { protocol: "Return BLOCKED with the exact missing context. The parent must approve expansion and generate a new envelope; never self-serve." },
    provenance: { generated_by_phase: input.phase, generated_at: input.generatedAt, context_mode: input.contextMode },
  }, input.sequence);
  new SchemaValidator(ctx).assertValid("context-envelope.schema.json", envelope, "generated worker envelope");
  validateEnvelopeSemantics(ctx, envelope, { allowedScope, allowedWrites: input.allowedWritePaths, allowedArtifacts: [input.requiredOutputArtifact], guardrailHash: ctx.guardrailCatalog.catalogHash });
  return envelope;
}

export function persistWorkerEnvelope(root: string, relativePath: string, envelope: WorkerEnvelopeV2): void {
  validateEnvelopePersistence(root, relativePath, envelope);
  applyStaged(root, [{ relPath: relativePath, content: stringifyYaml(envelope, { lineWidth: 120 }) }]);
}

/** Revalidate the completed envelope and enforce routing data's ignored local tier. */
export function validateEnvelopePersistence(root: string, relativePath: string, envelope: WorkerEnvelopeV2): void {
  const ctx = loadFramework();
  new SchemaValidator(ctx).assertValid("context-envelope.schema.json", envelope, "completed worker envelope");
  validateEnvelopeSemantics(ctx, envelope, { allowedScope: envelope.allowed_scope.paths, allowedWrites: envelope.write_boundaries, allowedArtifacts: envelope.required_artifacts, guardrailHash: ctx.guardrailCatalog.catalogHash });
  if (!envelope.model_routing) return;
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Routing envelopes require a resolved local namespace.");
  const prefix = `${discovery.ns.localDir}/tasks/${envelope.task.id}/envelopes/`;
  const rel = relativePath.replaceAll("\\", "/");
  if (!rel.startsWith(prefix) || rel.slice(prefix.length).includes("/") || rel.split("/").includes("..") || !rel.endsWith(".yaml")) throw new CliError("Routing envelopes must remain in the task's ignored local envelope tier.");
  assertLocalRoutingStorage(root, rel, discovery.ns.localDir, envelope.task.id);
}
