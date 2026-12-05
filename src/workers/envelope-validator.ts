import { randomUUID } from "node:crypto";
import { FrameworkContext, ValidationFailure } from "../types/index.js";
import { ResolvedIntegrationBinding } from "../integrations/binding-resolver.js";
import type { SelectedContextEntry } from "../context/types.js";
import { containsCredentialMaterial } from "../models/metadata.js";
import type { RoutingDecision } from "../models/routing.js";

export interface WorkerEnvelopeV2 {
  schema_version: 2;
  invocation_id: string;
  sequence: number;
  worker: string;
  objective: string;
  task: { id: string; phase: string };
  allowed_scope: { description: string; paths: string[] };
  prohibited_actions: string[];
  required_artifacts: string[];
  selected_knowledge: SelectedContextEntry[] | unknown[];
  selected_guardrails: { catalog_version: number; catalog_hash: string; rules: unknown[] };
  integration_permissions: Record<string, Record<string, string>>;
  integration_binding?: ResolvedIntegrationBinding;
  model_routing?: RoutingDecision;
  write_boundaries: string[];
  output_contract: { return_lines: 3; artifact_reference: string };
  escalation: { protocol: string };
  provenance: { generated_by_phase: string; generated_at: string; context_mode: string };
}

export interface EnvelopeBoundary {
  allowedScope: string[];
  allowedWrites: string[];
  allowedArtifacts: string[];
  guardrailHash: string;
}

/** New envelopes are v2 and always receive a fresh invocation identity. */
export function createEnvelopeV2(
  input: Omit<WorkerEnvelopeV2, "schema_version" | "invocation_id" | "sequence">,
  sequence: number,
): WorkerEnvelopeV2 {
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new ValidationFailure(["sequence must be a positive integer"], "Invalid worker envelope");
  return { schema_version: 2, invocation_id: `${input.task.id || "init"}:${input.worker}:${sequence}:${randomUUID()}`, sequence, ...input };
}

/** v1 is readable for history; only v2 is eligible for a new invocation. */
export function assertReadableEnvelope(envelope: any): void {
  if (envelope?.schema_version !== 1 && envelope?.schema_version !== 2) {
    throw new ValidationFailure(["unsupported worker envelope schema_version"], "Invalid worker envelope");
  }
}

export function validateEnvelopeSemantics(ctx: FrameworkContext, envelope: any, boundary: EnvelopeBoundary): void {
  assertReadableEnvelope(envelope);
  const problems: string[] = [];
  const worker = ctx.workerCatalog[envelope.worker];
  if (!worker) {
    const alias = ctx.workerLegacyAliases[envelope.worker];
    problems.push(alias ? `deprecated worker ${envelope.worker} is readable only; migrate to ${alias.target}` : `inactive or unknown worker ${envelope.worker}`);
  } else if (!worker.allowed_phases.includes(envelope.task?.phase)) {
    problems.push(`${envelope.worker} is not permitted in phase ${envelope.task?.phase}`);
  }
  if (envelope.schema_version === 2) {
    if (!envelope.invocation_id || !Number.isSafeInteger(envelope.sequence) || envelope.sequence < 1) problems.push("v2 requires a unique invocation_id and positive sequence");
    if (envelope.worker === "integration-agent" && !envelope.integration_binding) problems.push("integration-agent requires exactly one integration_binding");
    if (envelope.worker !== "integration-agent" && envelope.integration_binding) problems.push("integration_binding is forbidden for non-integration workers");
  }
  subset(envelope.allowed_scope?.paths, boundary.allowedScope, "scope", problems);
  subset(envelope.write_boundaries, boundary.allowedWrites, "write boundary", problems);
  subset(envelope.required_artifacts, boundary.allowedArtifacts, "artifact", problems);
  if (!boundary.allowedArtifacts.includes(envelope.output_contract?.artifact_reference)) problems.push("output artifact exceeds invocation boundary");
  if (envelope.selected_guardrails?.catalog_hash !== boundary.guardrailHash) problems.push("selected guardrail hash is stale or incorrect");
  if (envelope.integration_binding) {
    const binding = envelope.integration_binding;
    if (binding.output_artifact !== envelope.output_contract?.artifact_reference) problems.push("integration output artifact does not match envelope output artifact");
    const permission = envelope.integration_permissions?.[binding.capability] ?? {};
    for (const operation of binding.allowed_operations ?? []) if (!Object.hasOwn(permission, operation)) problems.push(`operation ${operation} is absent from integration_permissions`);
  }
  rejectSecrets(envelope, problems);
  if (problems.length) throw new ValidationFailure(problems, "Invalid worker envelope");
}

function subset(actual: unknown, allowed: string[], label: string, problems: string[]): void {
  if (!Array.isArray(actual)) { problems.push(`${label} list is missing`); return; }
  for (const item of actual) if (typeof item !== "string" || !allowed.includes(item)) problems.push(`${label} ${String(item)} exceeds the parent boundary`);
}

function rejectSecrets(value: unknown, problems: string[], key = ""): void {
  if (/(?:password|secret|token|api[_-]?key|cookie|authorization|bearer)/i.test(key)) problems.push(`credential-like field ${key} is forbidden`);
  if (typeof value === "string" && containsCredentialMaterial(value)) problems.push("secret-like value is forbidden");
  else if (Array.isArray(value)) value.forEach((entry) => rejectSecrets(entry, problems));
  else if (value && typeof value === "object") Object.entries(value).forEach(([childKey, child]) => rejectSecrets(child, problems, childKey));
}
