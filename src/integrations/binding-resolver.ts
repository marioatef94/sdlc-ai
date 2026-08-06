import { createHash } from "node:crypto";
import { CliError, FrameworkContext } from "../types/index.js";
import { looksSecret } from "./configuration.js";

export interface IntegrationApprovalEvidence {
  approved_by: string;
  approved_at: string;
  source_reference: string;
}

export interface IntegrationBindingRequest {
  integrationId: string;
  capability: string;
  agentId: string;
  phase: string;
  purpose: string;
  operations: string[];
  outputArtifact: string;
  approvalEvidence?: Record<string, IntegrationApprovalEvidence>;
  resolvedAt: string;
}

export interface ResolvedIntegrationBinding {
  integration_id: string;
  capability: string;
  provider: string;
  transport: string;
  connection_ref: string;
  purpose: string;
  verification_status: "verified";
  binding_fingerprint: string;
  allowed_operations: string[];
  allowed_tools: string[];
  write_policy: "read-only" | "approved-write";
  output_artifact: string;
  resolved_at: string;
}

export type IntegrationResolution =
  | { status: "resolved"; binding: ResolvedIntegrationBinding }
  | { status: "blocked"; reason: string };

const VERIFIED = new Set(["verified", "passed"]);
const SECRET_KEY = /(?:credential|password|secret|token|api[_-]?key|cookie|authorization|bearer)/i;

export function computeBindingFingerprint(input: {
  integrationId: string;
  capability: string;
  agentId: string;
  provider: string;
  transport: string;
  connectionRef: string;
  toolMapping: Record<string, string[]>;
}): string {
  return createHash("sha256").update(JSON.stringify({
    integration_id: input.integrationId,
    capability: input.capability,
    agent_id: input.agentId,
    provider: input.provider,
    transport: input.transport,
    connection_ref: input.connectionRef,
    tool_mapping: Object.fromEntries(Object.entries(input.toolMapping).sort(([a], [b]) => a.localeCompare(b))
      .map(([operation, tools]) => [operation, [...tools].sort()])),
  })).digest("hex");
}

/** Resolve one integration + one purpose + one bounded operation set. */
export function resolveIntegrationBinding(
  ctx: FrameworkContext,
  project: any,
  local: any,
  request: IntegrationBindingRequest,
): IntegrationResolution {
  try {
    assertNoSecretLikeValues(request, "integration binding request");
    if (!request.integrationId || !request.capability) throw new CliError("One invocation must identify exactly one integration and one capability.");
    if (!request.purpose.trim() || !request.outputArtifact.trim()) throw new CliError("Integration purpose and output artifact are required.");
    const worker = ctx.workerCatalog["integration-agent"];
    if (!worker?.allowed_phases.includes(request.phase)) throw new CliError(`integration-agent is not permitted during phase "${request.phase}".`);

    const policy = project.capabilities?.[request.capability];
    if (!policy?.configured || policy.enabled !== true || policy.activation === "disabled") {
      throw new CliError(`Integration "${request.capability}" is not selected and enabled.`);
    }
    if (!project.ai_agents?.[request.agentId]?.enabled || !(policy.allowed_agents ?? []).includes(request.agentId)) {
      throw new CliError(`Agent "${request.agentId}" is not enabled and permitted for "${request.capability}".`);
    }
    const binding = local.integrations?.[request.capability]?.bindings?.[request.agentId];
    if (!binding) throw new CliError(`Integration "${request.capability}" has no local binding for "${request.agentId}".`);
    if (!binding.connection_reference || looksSecret(String(binding.connection_reference))) {
      throw new CliError("The local connection reference is missing or resembles credential material.");
    }
    if (!binding.connected || !binding.authenticated || !binding.available || !VERIFIED.has(String(binding.verification_status))) {
      throw new CliError(`Integration binding is not sufficiently verified locally (${binding.verification_status ?? "missing"}).`);
    }
    const provider = ctx.integrationCatalog[request.capability]?.providers?.find((entry: any) => entry.id === binding.provider);
    if (!provider || !(policy.providers ?? []).includes(binding.provider)) throw new CliError(`Provider "${binding.provider}" is not selected for this integration.`);
    if (!(provider.supported_bindings?.[request.agentId] ?? []).includes(binding.transport)) {
      throw new CliError(`Transport "${binding.transport}" is not supported for ${request.agentId}/${binding.provider}.`);
    }

    const operations = [...new Set(request.operations)];
    if (!operations.length) throw new CliError("At least one neutral operation is required.");
    const mapping = binding.tool_mapping as Record<string, string[]> | undefined;
    if (!mapping) throw new CliError("Verified operation-to-tool mapping is missing; manual review is required.");
    let approvedWrite = false;
    const tools = new Set<string>();
    for (const operation of operations) {
      const permission = policy.permissions?.[operation];
      if (permission === "prohibited" || permission === undefined) throw new CliError(`Operation "${operation}" is prohibited or undeclared.`);
      if (permission === "approval-required") {
        const approval = request.approvalEvidence?.[operation];
        if (!approval?.approved_by || !approval.approved_at || !approval.source_reference) {
          throw new CliError(`Operation "${operation}" requires valid approval evidence.`);
        }
        approvedWrite = true;
      }
      const operationTools = mapping[operation];
      if (!Array.isArray(operationTools) || operationTools.length === 0) throw new CliError(`No verified native tool mapping exists for operation "${operation}".`);
      operationTools.forEach((tool) => tools.add(tool));
    }
    assertNoSecretLikeValues(mapping, "tool mapping");
    const expectedFingerprint = computeBindingFingerprint({
      integrationId: request.integrationId,
      capability: request.capability,
      agentId: request.agentId,
      provider: binding.provider,
      transport: binding.transport,
      connectionRef: binding.connection_reference,
      toolMapping: mapping,
    });
    if (binding.binding_fingerprint !== expectedFingerprint) throw new CliError("Integration binding fingerprint is missing or stale; re-verify the native provider/tool mapping.");

    return { status: "resolved", binding: {
      integration_id: request.integrationId,
      capability: request.capability,
      provider: binding.provider,
      transport: binding.transport,
      connection_ref: binding.connection_reference,
      purpose: request.purpose,
      verification_status: "verified",
      binding_fingerprint: expectedFingerprint,
      allowed_operations: operations,
      allowed_tools: [...tools].sort(),
      write_policy: approvedWrite ? "approved-write" : "read-only",
      output_artifact: request.outputArtifact,
      resolved_at: request.resolvedAt,
    } };
  } catch (error) {
    return { status: "blocked", reason: error instanceof Error ? error.message : String(error) };
  }
}

export function resolveIsolatedIntegrationBindings(
  ctx: FrameworkContext,
  project: any,
  local: any,
  requests: IntegrationBindingRequest[],
): IntegrationResolution[] {
  return requests.map((request) => resolveIntegrationBinding(ctx, project, local, request));
}

function assertNoSecretLikeValues(value: unknown, context: string, key = ""): void {
  if (key && SECRET_KEY.test(key)) throw new CliError(`${context} contains a credential-like field "${key}".`);
  if (typeof value === "string" && looksSecret(value)) throw new CliError(`${context} contains a secret-like value.`);
  if (Array.isArray(value)) return value.forEach((entry) => assertNoSecretLikeValues(entry, context));
  if (value && typeof value === "object") {
    for (const [childKey, child] of Object.entries(value)) assertNoSecretLikeValues(child, context, childKey);
  }
}
