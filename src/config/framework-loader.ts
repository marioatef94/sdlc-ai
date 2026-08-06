import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import {
  AdapterDescriptor,
  CliError,
  CoreOutputDecl,
  FrameworkContext,
  GeneratedFileDecl,
  WorkflowCatalogEntry,
  WorkerCatalogEntry,
} from "../types/index.js";
import { FrameworkAssetContext, loadFrameworkAssets } from "../framework/asset-context.js";
import { loadGuardrailCatalog } from "../guardrails/catalog.js";

function loadYamlFile<T>(assets: FrameworkAssetContext, relPath: string): T {
  if (!fs.existsSync(assets.resolve(relPath))) throw new CliError(`Required framework file missing: ${relPath}`);
  try {
    return parseYaml(assets.readText(relPath)) as T;
  } catch (e) {
    throw new CliError(`Framework file is not valid YAML: ${relPath}: ${String(e)}`);
  }
}

function loadJsonFile(assets: FrameworkAssetContext, relPath: string): object {
  if (!fs.existsSync(assets.resolve(relPath))) throw new CliError(`Required framework file missing: ${relPath}`);
  try {
    return JSON.parse(assets.readText(relPath)) as object;
  } catch (e) {
    throw new CliError(`Framework file is not valid JSON: ${relPath}: ${String(e)}`);
  }
}

export function providerCatalogFromCapabilities(capabilities: Record<string, any>): FrameworkContext["integrationProviders"] {
  const providers: FrameworkContext["integrationProviders"] = {};
  for (const [capabilityId, capability] of Object.entries<any>(capabilities)) {
    for (const provider of capability.providers ?? []) {
      const current = providers[provider.id];
      const custom = Boolean(current?.custom || capability.custom || provider.custom);
      const permissions = Object.fromEntries(Object.entries<any>(capability.default_permissions ?? {})
        .map(([operation, value]) => [operation, /(?:write|update|create|transition|mutate|deploy|publish|invoke|delete)/.test(operation)
          ? "prohibited" : custom ? "approval-required" : value]));
      providers[provider.id] = {
        ...(current ?? {}),
        ...provider,
        id: provider.id,
        display_name: provider.display_name ?? current?.display_name ?? provider.id,
        capabilities: [...new Set([...(current?.capabilities ?? []), capabilityId])],
        purpose: [...new Set([current?.purpose, capability.purpose].filter(Boolean))].join(" "),
        default_permissions: { ...(current?.default_permissions ?? {}), ...permissions },
        default_fallback: current?.default_fallback ?? capability.default_fallback,
        custom,
      };
    }
  }
  return providers;
}

/**
 * Load and syntax-validate the framework sources the pilot consumes.
 * Assets are resolved from the installed package (never from the target
 * repo / cwd); pass `assets` explicitly to inject an isolated fixture
 * in tests.
 */
export function loadFramework(assets: FrameworkAssetContext = loadFrameworkAssets()): FrameworkContext {
  const poimen = loadYamlFile<Record<string, any>>(assets, "poimen.yaml");

  const adapterCatalog = loadYamlFile<{ adapters: Record<string, any> }>(assets, "adapters/catalog.yaml").adapters;
  const integrationCatalog = loadYamlFile<{ capabilities: Record<string, any> }>(
    assets,
    "integrations/catalog.yaml",
  ).capabilities;
  const profileCatalog = loadYamlFile<{ profiles: Record<string, any> }>(assets, "profiles/catalog.yaml").profiles;
  const roleCatalog = loadYamlFile<{ roles: Record<string, any> }>(assets, "roles/catalog.yaml").roles;
  const workflowCatalog = loadYamlFile<{ workflows: Record<string, WorkflowCatalogEntry> }>(
    assets,
    "workflows/catalog.yaml",
  ).workflows;
  const workerDocument = loadYamlFile<{ workers: Record<string, WorkerCatalogEntry>; legacy_aliases?: Record<string, import("../types/index.js").WorkerLegacyAlias> }>(
    assets,
    "workers/catalog.yaml",
  );
  const workerCatalog = workerDocument.workers;
  const coreOutputs = loadYamlFile<{ outputs: CoreOutputDecl[] }>(assets, "materialization/core.yaml").outputs;
  const guardrailCatalog = loadGuardrailCatalog(assets);
  const membershipRegistry = loadYamlFile<{ checks: Array<Record<string, unknown>> }>(
    assets,
    "validation/catalog-membership.yaml",
  );

  const schemas: Record<string, object> = {};
  const schemaDir = path.join(assets.frameworkRoot, "schemas");
  if (fs.existsSync(schemaDir)) {
    for (const f of fs.readdirSync(schemaDir)) {
      if (f.endsWith(".schema.json")) schemas[f] = loadJsonFile(assets, `schemas/${f}`);
    }
  }

  return {
    packageRoot: assets.packageRoot,
    frameworkRoot: assets.frameworkRoot,
    poimen,
    frameworkVersion: assets.frameworkVersion,
    adapterCatalog,
    integrationCatalog,
    integrationProviders: providerCatalogFromCapabilities(integrationCatalog),
    profileCatalog,
    roleCatalog,
    workflowCatalog,
    workerCatalog,
    workerLegacyAliases: workerDocument.legacy_aliases ?? {},
    coreOutputs,
    guardrailCatalog,
    membershipRegistry,
    schemas,
    readText(relPath: string): string {
      return assets.readText(relPath);
    },
    exists(relPath: string): boolean {
      return fs.existsSync(assets.resolve(relPath));
    },
  };
}

/** Load an adapter descriptor by id (must exist in the catalog). */
export function loadAdapterDescriptor(ctx: FrameworkContext, agentId: string): AdapterDescriptor {
  const entry = ctx.adapterCatalog[agentId];
  if (!entry) {
    throw new CliError(
      `Unknown AI coding agent: "${agentId}".\n` +
        `Known agents (from framework/adapters/catalog.yaml): ${Object.keys(ctx.adapterCatalog).join(", ")}`,
    );
  }
  const descriptor = parseYaml(ctx.readText(entry.descriptor)) as AdapterDescriptor;
  const gf = descriptor.generated_files;
  if (!Array.isArray(gf) || gf.length === 0) {
    throw new CliError(`Adapter descriptor declares no generated files: ${entry.descriptor}`);
  }
  for (const e of gf as GeneratedFileDecl[]) {
    for (const field of ["path", "owner", "renderer", "source_contract", "create_strategy", "reconcile_strategy", "conflict_strategy", "removal_strategy"] as const) {
      if (!(field in e)) throw new CliError(`generated_files entry for ${e.path ?? "?"} missing "${field}" in ${entry.descriptor}`);
    }
  }
  return descriptor;
}
