import * as fs from "node:fs";
import * as path from "node:path";
import { readBoundedText } from "../utils/filesystem.js";
import { parse as parseYaml } from "yaml";
import type { FrameworkContext } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { projectPath } from "../framework/paths.js";
import { CliError } from "../types/index.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { providerCatalogFromCapabilities } from "../config/framework-loader.js";

const ID = /^[a-z][a-z0-9-]*$/;
const REQUIRED_CAPABILITY_FIELDS = [
  "purpose",
  "neutral_operations",
  "prohibited_operations",
  "read_write_boundaries",
  "default_permissions",
  "default_fallback",
  "normalized_evidence",
  "context_loading_policy",
  "security_behavior",
  "providers",
] as const;

/**
 * Deterministically merge declarative project extensions into the trusted
 * framework catalog. Project content is data only and can never add a verifier.
 */
export function withProjectIntegrationCatalog(
  ctx: FrameworkContext,
  root: string,
  ns: NamespaceContext,
): FrameworkContext {
  const rel = projectPath(ns, "integrations/catalog.yaml");
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return ctx;
  let extension: any;
  try {
    extension = parseYaml(readBoundedText(file, 1024 * 1024, rel), { maxAliasCount: 100 }) ?? {};
  } catch (error) {
    throw new CliError(`Custom integration catalog is not valid YAML: ${rel}: ${String(error)}`);
  }
  rejectExecutableContent(extension, rel);
  for (const capabilityId of Object.keys(extension.capabilities ?? {})) {
    if (ctx.integrationCatalog[capabilityId]) {
      throw new CliError(`Custom capability "${capabilityId}" collides with a built-in ID.`);
    }
  }
  for (const [capabilityId, providers] of Object.entries<any>(extension.providers ?? {})) {
    const builtInProviders = new Set((ctx.integrationCatalog[capabilityId]?.providers ?? []).map((entry: any) => entry.id));
    for (const provider of Array.isArray(providers) ? providers : []) {
      if (builtInProviders.has(provider?.id)) {
        throw new CliError(`Custom provider "${provider.id}" collides in capability "${capabilityId}".`);
      }
    }
  }
  new SchemaValidator(ctx).assertValid(
    "integration-extension-catalog.schema.json",
    extension,
    `Custom integration catalog validation failed: ${rel}`,
  );
  validateContractPaths(extension, path.dirname(file));
  const merged = structuredClone(ctx.integrationCatalog);

  for (const [capabilityId, capability] of Object.entries<any>(extension.capabilities ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    assertId(capabilityId, "capability");
    if (merged[capabilityId]) {
      throw new CliError(`Custom capability "${capabilityId}" collides with a built-in ID.`);
    }
    for (const field of REQUIRED_CAPABILITY_FIELDS) {
      if (capability?.[field] == null) {
        throw new CliError(`Custom capability "${capabilityId}" is missing "${field}".`);
      }
    }
    validateProviders(capabilityId, capability.providers);
    validatePermissions(capabilityId, capability.default_permissions);
    merged[capabilityId] = {
      ...capability,
      id: capabilityId,
      custom: true,
      verification_policy: "manual-review-required",
    };
  }

  for (const [capabilityId, providers] of Object.entries<any>(extension.providers ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const capability = merged[capabilityId];
    if (!capability) {
      throw new CliError(`Custom providers reference unknown capability "${capabilityId}".`);
    }
    validateProviders(capabilityId, providers);
    const known = new Set(capability.providers.map((entry: any) => entry.id));
    for (const provider of providers) {
      if (known.has(provider.id)) {
        throw new CliError(`Custom provider "${provider.id}" collides in capability "${capabilityId}".`);
      }
      capability.providers.push({ ...provider, custom: true, verification_policy: "manual-review-required" });
      known.add(provider.id);
    }
  }
  return { ...ctx, integrationCatalog: merged, integrationProviders: providerCatalogFromCapabilities(merged) };
}

function validateProviders(capability: string, providers: any): void {
  if (!Array.isArray(providers) || providers.length === 0) {
    throw new CliError(`Custom capability "${capability}" must declare at least one provider.`);
  }
  const ids = new Set<string>();
  for (const provider of providers) {
    assertId(provider?.id, "provider");
    if (ids.has(provider.id)) throw new CliError(`Duplicate custom provider "${provider.id}".`);
    ids.add(provider.id);
    if (!Array.isArray(provider.supported_transports) || provider.supported_transports.length === 0 ||
        provider.supported_transports.some((value: unknown) => !["native-integration", "cli", "mcp", "api"].includes(String(value)))) {
      throw new CliError(`Custom provider "${provider.id}" has invalid supported_transports.`);
    }
    if (provider.supported_bindings != null) {
      if (!provider.supported_bindings || typeof provider.supported_bindings !== "object" ||
          Array.isArray(provider.supported_bindings) || Object.keys(provider.supported_bindings).length === 0) {
        throw new CliError(`Custom provider "${provider.id}" has invalid supported_bindings.`);
      }
      for (const [agent, transports] of Object.entries<any>(provider.supported_bindings)) {
        if (!Array.isArray(transports) || transports.length === 0 ||
            transports.some((transport: unknown) => !provider.supported_transports.includes(transport))) {
          throw new CliError(
            `Custom provider "${provider.id}" has invalid compatibility for agent "${agent}".`,
          );
        }
      }
    }
  }
}

function validatePermissions(capability: string, permissions: any): void {
  if (!permissions || typeof permissions !== "object" || Array.isArray(permissions) ||
      Object.keys(permissions).length === 0 ||
      Object.values(permissions).some((value) => !["allowed", "approval-required", "prohibited"].includes(String(value)))) {
    throw new CliError(`Custom capability "${capability}" has invalid default_permissions.`);
  }
}

function rejectExecutableContent(value: unknown, rel: string, key = ""): void {
  if (Array.isArray(value)) {
    value.forEach((entry) => rejectExecutableContent(entry, rel, key));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [childKey, child] of Object.entries(value)) {
    if (/^(?:command|commands|script|scripts|hook|hooks|executable|verifier|javascript|typescript|shell)(?:_|$)/i.test(childKey) ||
        /(?:_command|_script|_hook|_verifier)$/i.test(childKey)) {
      throw new CliError(`Executable custom integration field "${childKey}" is prohibited in ${rel}.`);
    }
    if (typeof child === "string" && /\.(?:js|cjs|mjs|ts|sh|ps1|bat|cmd)$/i.test(child.trim())) {
      throw new CliError(`Executable custom integration reference "${child}" is prohibited in ${rel}.`);
    }
    rejectExecutableContent(child, rel, childKey);
  }
}

function assertId(value: unknown, kind: string): asserts value is string {
  if (typeof value !== "string" || !ID.test(value)) {
    throw new CliError(`Invalid custom ${kind} ID "${String(value)}".`);
  }
}

function validateContractPaths(extension: any, integrationRoot: string): void {
  const paths: Array<{ field: string; value: unknown }> = [];
  for (const capability of Object.values<any>(extension.capabilities ?? {})) {
    if (capability.capability_contract != null) {
      paths.push({ field: "capability_contract", value: capability.capability_contract });
    }
    for (const provider of capability.providers ?? []) {
      if (provider.provider_contract != null) {
        paths.push({ field: "provider_contract", value: provider.provider_contract });
      }
    }
  }
  for (const providers of Object.values<any>(extension.providers ?? {})) {
    for (const provider of providers ?? []) {
      if (provider.provider_contract != null) {
        paths.push({ field: "provider_contract", value: provider.provider_contract });
      }
    }
  }
  const rootReal = fs.realpathSync(integrationRoot);
  for (const contract of paths) {
    if (typeof contract.value !== "string" || path.isAbsolute(contract.value) ||
        contract.value.includes("\\") || contract.value.split("/").includes("..") ||
        !contract.value.endsWith(".md")) {
      throw new CliError(
        `Custom ${contract.field} must be a normalized relative Markdown path inside the project integration directory.`,
      );
    }
    const absolute = path.resolve(integrationRoot, contract.value);
    if (!fs.existsSync(absolute)) {
      throw new CliError(`Custom ${contract.field} does not resolve to an existing internal file: ${contract.value}.`);
    }
    // Compare canonical paths on both sides: a symlinked ancestor (e.g. macOS
    // wires os.tmpdir() /var -> /private/var) otherwise makes an in-root
    // contract look external. The syntactic guard above already rejects
    // absolute paths and ".." segments, so only real filesystem symlinks can
    // still escape, and realpath catches those.
    const stat = fs.statSync(absolute);
    const real = fs.realpathSync(absolute);
    if (!stat.isFile() || !(real === rootReal || real.startsWith(rootReal + path.sep))) {
      throw new CliError(`Custom ${contract.field} escapes the project integration directory: ${contract.value}.`);
    }
  }
}
