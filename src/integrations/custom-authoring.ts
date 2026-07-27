import * as path from "node:path";
import { parse as parseYaml, stringify as yaml } from "yaml";
import type { FrameworkContext, Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { CliError } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { projectPath } from "../framework/paths.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { SchemaValidator } from "../validation/schema-validator.js";

const ID = /^[a-z][a-z0-9-]*$/;
const TRANSPORTS = new Set(["native-integration", "cli", "mcp", "api"]);

export interface CustomProviderInput {
  capability: string;
  id: string;
  displayName?: string;
  supportedTransports: string[];
  supportedBindings?: Record<string, string[]>;
  contractMarkdown?: string;
}

export interface CustomCapabilityInput {
  id: string;
  purpose: string;
  neutralOperations: string[];
  prohibitedOperations: string[];
  readBoundaries: string[];
  writeBoundaries: string[];
  defaultPermissions: Record<string, "allowed" | "approval-required" | "prohibited">;
  fallback: { type: string; description: string };
  normalizedEvidence: string[];
  contextLoadingPolicy: string;
  securityBehavior: string;
  providers: Array<Omit<CustomProviderInput, "capability">>;
  capabilityContractMarkdown?: string;
}

export function composeCustomProvider(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  input: CustomProviderInput,
): Plan {
  const capability = input.capability.trim();
  const catalogCapability = ctx.integrationCatalog[capability];
  if (!catalogCapability) throw new CliError(`Unknown integration capability "${capability}". No files were changed.`);
  const provider = normalizeProvider(input, capability);
  if (catalogCapability.providers.some((entry: any) => entry.id === provider.id)) {
    throw new CliError(`Custom provider "${provider.id}" collides in capability "${capability}". No files were changed.`);
  }
  const { rel, extension } = readExtension(target, ns);
  extension.providers ??= {};
  const existing = extension.providers[capability] ?? [];
  if (existing.some((entry: any) => entry.id === provider.id)) {
    throw new CliError(`Custom provider "${provider.id}" already exists for "${capability}". No files were changed.`);
  }
  const contractRel = `${capability}/providers/${provider.id}.md`;
  extension.providers[capability] = [...existing, {
    id: provider.id,
    ...(provider.display_name ? { display_name: provider.display_name } : {}),
    provider_contract: contractRel,
    supported_transports: provider.supported_transports,
    ...(provider.supported_bindings ? { supported_bindings: provider.supported_bindings } : {}),
  }];
  return authoringPlan(ctx, target, ns, rel, extension, [{
    rel: projectPath(ns, `integrations/${contractRel}`),
    content: safeContract(
      input.contractMarkdown,
      starterProviderContract(capability, provider.id, provider.supported_transports),
    ),
    reason: `declarative custom provider contract for ${capability}/${provider.id}`,
  }]);
}

export function composeCustomCapability(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  input: CustomCapabilityInput,
): Plan {
  const id = input.id.trim();
  assertId(id, "capability");
  if (ctx.integrationCatalog[id]) {
    throw new CliError(`Custom capability "${id}" collides with a built-in ID. No files were changed.`);
  }
  const { rel, extension } = readExtension(target, ns);
  extension.capabilities ??= {};
  if (extension.capabilities[id]) {
    throw new CliError(`Custom capability "${id}" already exists. No files were changed.`);
  }
  if (!input.providers.length) {
    throw new CliError(`Custom capability "${id}" must declare at least one provider. No files were changed.`);
  }
  const operations = unique(input.neutralOperations);
  const prohibited = unique(input.prohibitedOperations);
  if (!operations.length || !prohibited.length) {
    throw new CliError("Custom capabilities require neutral and prohibited operations. No files were changed.");
  }
  const allOperations = new Set([...operations, ...prohibited]);
  if (Object.keys(input.defaultPermissions).some((operation) => !allOperations.has(operation)) ||
      [...allOperations].some((operation) => !(operation in input.defaultPermissions))) {
    throw new CliError("Custom capability permissions must define every declared operation and no unknown operations. No files were changed.");
  }
  const providers = input.providers.map((provider) => normalizeProvider({ ...provider, capability: id }, id));
  if (new Set(providers.map((provider) => provider.id)).size !== providers.length) {
    throw new CliError("Custom capability provider IDs must be unique. No files were changed.");
  }
  const capabilityContract = `${id}/capability.md`;
  extension.capabilities[id] = {
    purpose: required(input.purpose, "Purpose"),
    neutral_operations: operations,
    prohibited_operations: prohibited,
    read_write_boundaries: {
      read: unique(input.readBoundaries),
      write: unique(input.writeBoundaries),
    },
    default_permissions: input.defaultPermissions,
    default_fallback: {
      type: required(input.fallback.type, "Fallback type"),
      description: required(input.fallback.description, "Fallback description"),
    },
    normalized_evidence: { fields: unique(input.normalizedEvidence) },
    context_loading_policy: required(input.contextLoadingPolicy, "Context-loading policy"),
    security_behavior: required(input.securityBehavior, "Security behavior"),
    capability_contract: capabilityContract,
    providers: providers.map((provider) => ({
      id: provider.id,
      ...(provider.display_name ? { display_name: provider.display_name } : {}),
      provider_contract: `${id}/providers/${provider.id}.md`,
      supported_transports: provider.supported_transports,
      ...(provider.supported_bindings ? { supported_bindings: provider.supported_bindings } : {}),
    })),
  };
  const contracts = [
    {
      rel: projectPath(ns, `integrations/${capabilityContract}`),
      content: safeContract(input.capabilityContractMarkdown, starterCapabilityContract(id, input)),
      reason: `declarative custom capability contract for ${id}`,
    },
    ...providers.map((provider) => ({
      rel: projectPath(ns, `integrations/${id}/providers/${provider.id}.md`),
      content: safeContract(
        input.providers.find((candidate) => candidate.id.trim() === provider.id)?.contractMarkdown,
        starterProviderContract(id, provider.id, provider.supported_transports),
      ),
      reason: `declarative custom provider contract for ${id}/${provider.id}`,
    })),
  ];
  return authoringPlan(ctx, target, ns, rel, extension, contracts);
}

function authoringPlan(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  catalogRel: string,
  extension: any,
  contracts: Array<{ rel: string; content: string; reason: string }>,
): Plan {
  new SchemaValidator(ctx).assertValid(
    "integration-extension-catalog.schema.json",
    extension,
    "Custom integration catalog validation failed",
  );
  const entries = [
    entry(target, catalogRel, yaml(extension, { lineWidth: 0 }), "project-scoped declarative integration catalog"),
    ...contracts.map((contract) => entry(target, contract.rel, contract.content, contract.reason)),
  ];
  for (const current of entries) {
    const integrationPrefix = projectPath(ns, "integrations/").replaceAll("\\", "/");
    if (!current.path.replaceAll("\\", "/").startsWith(integrationPrefix)) {
      throw new CliError(`Generated custom integration path escapes ${integrationPrefix}. No files were changed.`);
    }
  }
  return { entries };
}

function normalizeProvider(input: CustomProviderInput, capability: string): any {
  const id = input.id.trim();
  assertId(id, "provider");
  const transports = unique(input.supportedTransports);
  if (!transports.length || transports.some((transport) => !TRANSPORTS.has(transport))) {
    throw new CliError(`Custom provider "${id}" has invalid supported transports. No files were changed.`);
  }
  const supportedBindings: Record<string, string[]> = {};
  for (const [agent, values] of Object.entries(input.supportedBindings ?? {})) {
    const normalized = unique(values);
    if (!ID.test(agent) || !normalized.length || normalized.some((value) => !transports.includes(value))) {
      throw new CliError(`Custom provider "${id}" has invalid compatibility for "${agent}". No files were changed.`);
    }
    supportedBindings[agent] = normalized;
  }
  return {
    id,
    ...(input.displayName?.trim() ? { display_name: input.displayName.trim() } : {}),
    supported_transports: transports,
    ...(Object.keys(supportedBindings).length ? { supported_bindings: supportedBindings } : {}),
    capability,
  };
}

function readExtension(target: TargetRepoContext, ns: NamespaceContext): { rel: string; extension: any } {
  const rel = projectPath(ns, "integrations/catalog.yaml");
  const existing = readTextIfExists(path.join(target.root, rel));
  let extension: any = { catalog_version: 1 };
  if (existing) {
    try {
      extension = parseYaml(existing) ?? extension;
    } catch (error) {
      throw new CliError(`Custom integration catalog is not valid YAML: ${rel}: ${String(error)}`);
    }
  }
  return { rel, extension };
}

function safeContract(value: string | undefined, starter: string): string {
  const text = value?.trim() ? `${value.trim()}\n` : starter;
  if (/```(?:js|javascript|ts|typescript|sh|shell|bash|powershell|ps1|bat|batch|cmd)\b|^#!|<script\b/i.test(text)) {
    throw new CliError("Executable content is prohibited in custom integration contracts. No files were changed.");
  }
  return text;
}

function starterProviderContract(capability: string, provider: string, transports: string[]): string {
  return `# ${provider} provider contract\n\n` +
    `Capability: \`${capability}\`\n\n` +
    `Supported transports: ${transports.map((value) => `\`${value}\``).join(", ")}.\n\n` +
    "Verification: manual review required. This declarative contract supplies no executable verifier.\n";
}

function starterCapabilityContract(id: string, input: CustomCapabilityInput): string {
  return `# ${id} capability contract\n\n${input.purpose.trim()}\n\n` +
    `Neutral operations: ${unique(input.neutralOperations).map((value) => `\`${value}\``).join(", ")}.\n\n` +
    `Prohibited operations: ${unique(input.prohibitedOperations).map((value) => `\`${value}\``).join(", ")}.\n\n` +
    "Verification: manual review required. This declarative contract supplies no executable verifier.\n";
}

function entry(target: TargetRepoContext, rel: string, content: string, reason: string): PlanEntry {
  const current = readTextIfExists(path.join(target.root, rel));
  return {
    path: rel,
    action: current === undefined ? "CREATE" : current === content ? "NO_CHANGE" : "UPDATE",
    owner: "core",
    reason,
    ...(current === content ? {} : { desiredContent: content }),
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function required(value: string, label: string): string {
  const result = value.trim();
  if (!result) throw new CliError(`${label} is required. No files were changed.`);
  return result;
}

function assertId(value: string, kind: string): void {
  if (!ID.test(value)) throw new CliError(`Invalid custom ${kind} ID "${value}". No files were changed.`);
}
