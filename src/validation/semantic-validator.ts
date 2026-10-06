import { AdapterDescriptor, FrameworkContext, ValidationFailure } from "../types/index.js";
import { compatibleTransports } from "../integrations/configuration.js";
import { externalSourceProblems } from "../knowledge/external-sources.js";

/**
 * Layer 3: cross-document semantic validation, implementing the checks of
 * .poimen/validation/catalog-membership.yaml that apply at bootstrap time.
 * Unknown identifiers fail BEFORE any write.
 */

export function validateProjectMembership(ctx: FrameworkContext, project: any): void {
  const problems: string[] = [];
  for (const [connectionId, connection] of Object.entries<any>(project.integrations?.connections ?? {})) {
    const providerId = connection.provider;
    const provider = ctx.integrationProviders[providerId];
    if (!provider) {
      if ((connection.capabilities ?? []).length !== 0 || connection.classification_source === "poimen-catalog") {
        problems.push(`project-integration-provider-membership: connection "${connectionId}" names unknown provider "${providerId}"`);
      }
    } else {
      for (const capability of connection.capabilities ?? []) {
        if (!provider.capabilities.includes(capability)) {
          problems.push(`project-integration-capability-membership: provider "${providerId}" does not advertise "${capability}"`);
        }
      }
    }
    for (const agent of connection.allowed_agents ?? []) {
      if (!project.ai_agents?.[agent]?.enabled) {
        problems.push(`project-integration-agent-membership: agent "${agent}" is not enabled for connection "${connectionId}"`);
      }
    }
  }
  for (const agentId of Object.keys(project?.ai_agents ?? {})) {
    if (!ctx.adapterCatalog[agentId]) {
      problems.push(`project-agent-membership: unknown agent "${agentId}" (catalog: .poimen/adapters/catalog.yaml)`);
    }
  }
  for (const [capId, cap] of Object.entries<any>(project?.capabilities ?? {})) {
    const catalogCap = ctx.integrationCatalog[capId];
    if (!catalogCap) {
      problems.push(`project-capability-membership: unknown capability "${capId}"`);
    } else {
      const providers = (catalogCap.providers ?? []).map((p: { id: string }) => p.id);
      for (const provider of cap?.providers ?? (cap?.provider != null ? [cap.provider] : [])) {
        if (!providers.includes(provider)) {
          problems.push(`project-provider-membership: unknown provider "${provider}" for capability "${capId}"`);
        }
      }
      for (const agent of cap?.allowed_agents ?? cap?.agents ?? []) {
        if (!project.ai_agents?.[agent]?.enabled) {
          problems.push(`project-integration-agent-membership: agent "${agent}" is not enabled for capability "${capId}"`);
        }
      }
      const defaults = catalogCap.default_permissions ?? {};
      const permissions = cap?.permissions ?? {};
      for (const operation of Object.keys(permissions)) {
        if (!(operation in defaults)) {
          problems.push(`project-integration-permission-membership: unknown operation "${operation}" for capability "${capId}"`);
        }
      }
      for (const [operation, baseline] of Object.entries<string>(defaults)) {
        const value = permissions[operation];
        const rank: Record<string, number> = { allowed: 0, "approval-required": 1, prohibited: 2 };
        if (value == null) {
          problems.push(`project-integration-permission-membership: required operation "${operation}" is missing for capability "${capId}"`);
        } else if ((rank[value] ?? -1) < (rank[baseline] ?? -1)) {
          problems.push(`project-integration-permission-non-weakening: permission "${operation}" cannot be weakened from "${baseline}" to "${value}"`);
        }
      }
    }
  }
  for (const profId of project?.profiles?.enabled ?? []) {
    if (!ctx.profileCatalog[profId]) {
      problems.push(`project-profile-membership: unknown profile "${profId}"`);
    }
  }
  problems.push(...externalSourceProblems(project));
  if (problems.length) throw new ValidationFailure(problems, "Semantic validation failed for project configuration");
}

/**
 * Task-manifest guardrail-reference membership (checks
 * task-guardrail-category-membership / task-guardrail-rule-membership).
 * Validates the OPTIONAL guardrails block against the loaded categorized
 * catalog; an absent block is valid. Profile (e.g. CDK-###) and project
 * (e.g. PRJ-###) rule ids resolve outside the canonical catalog and are
 * checked only for id shape here — their resolution happens against the
 * enabled profiles / project guardrails file, which exist only in an
 * adopting repo.
 */
export function validateTaskGuardrailReferences(ctx: FrameworkContext, manifest: any): void {
  const block = manifest?.guardrails;
  if (block == null) return;
  const problems: string[] = [];
  const catalog = ctx.guardrailCatalog;

  const categories = Array.isArray(block.selected_categories) ? block.selected_categories : [];
  for (const cat of categories) {
    if (!catalog.categories.has(cat)) {
      problems.push(`task-guardrail-category-membership: unknown category "${cat}" (catalog: .poimen/guardrails/catalog.yaml)`);
    }
  }
  const kernelCategory = catalog.index.find((e) => e.kernel)?.id;
  if (kernelCategory && !categories.includes(kernelCategory)) {
    problems.push(
      `task-guardrail-category-membership: selected_categories must include the kernel category "${kernelCategory}" (the Core Guardrail Kernel is unconditional)`,
    );
  }

  for (const ruleId of (Array.isArray(block.selected_rules) ? block.selected_rules : []) as string[]) {
    if (ruleId.startsWith("PG-") && !catalog.rules.has(ruleId)) {
      problems.push(`task-guardrail-rule-membership: unknown canonical rule "${ruleId}" (catalog_version ${catalog.catalogVersion})`);
    }
  }

  if (typeof block.catalog_hash === "string" && block.catalog_hash.length > 0 && block.catalog_hash !== catalog.catalogHash) {
    problems.push(
      `task-guardrail-rule-membership: recorded catalog_hash does not match the installed catalog — the selection must be recomputed at the next explicit lifecycle execution (recorded ${block.catalog_hash.slice(0, 12)}…, installed ${catalog.catalogHash.slice(0, 12)}…)`,
    );
  }

  if (problems.length) throw new ValidationFailure(problems, "Semantic validation failed for task guardrail references");
}

export function validateLocalMembership(ctx: FrameworkContext, local: any): void {
  const problems: string[] = [];
  const profiles = new Set(["frontier-long-horizon", "deep-reasoning", "balanced-engineering", "fast-bounded-worker"]);
  for (const [agentId, agent] of Object.entries<any>(local?.agents ?? {})) {
    if (!ctx.adapterCatalog[agentId]) problems.push(`local-agent-membership: unknown agent "${agentId}"`);
    for (const key of Object.keys(agent?.model_mapping ?? {})) {
      if (!profiles.has(key)) problems.push(`local-model-mapping-profile-membership: unknown capability profile "${key}"`);
    }
  }
  for (const [capability, routes] of Object.entries<any>(local?.model_routing?.capabilities ?? {})) {
    if (!profiles.has(capability)) problems.push(`local-model-routing-capability-membership: unknown capability profile "${capability}"`);
    const seen = new Set<string>();
    for (const route of Array.isArray(routes) ? routes : []) {
      if (!ctx.adapterCatalog[route?.agent]) problems.push(`local-model-routing-agent-membership: unknown agent "${route?.agent}" in ${capability} routes`);
      const key = `${route?.agent}\u0000${route?.model}`;
      if (seen.has(key)) problems.push(`local-model-routing-duplicate: ${route?.agent} → ${route?.model} appears twice in ${capability} routes`);
      seen.add(key);
    }
  }
  for (const [capId, integration] of Object.entries<any>(local?.integrations ?? {})) {
    const capability = ctx.integrationCatalog[capId];
    if (!capability) {
      problems.push(`local-integration-membership: unknown capability "${capId}"`);
      continue;
    }
    for (const [agentId, binding] of Object.entries<any>(integration?.bindings ?? {})) {
      if (!ctx.adapterCatalog[agentId]) {
        problems.push(`local-integration-agent-membership: unknown agent "${agentId}" for capability "${capId}"`);
      }
      const provider = capability.providers?.find((entry: any) => entry.id === binding.provider);
      if (!provider) {
        problems.push(`local-integration-provider-membership: unknown provider "${binding.provider}" for capability "${capId}"`);
      } else if (!(provider.supported_transports ?? []).includes(binding.transport)) {
        problems.push(`local-integration-transport-membership: unsupported transport "${binding.transport}" for "${capId}/${binding.provider}"`);
      } else if (!compatibleTransports(provider, agentId).includes(binding.transport)) {
        problems.push(`local-integration-binding-membership: unsupported combination "${agentId}/${capId}/${binding.provider}/${binding.transport}"`);
      }
      if (binding.verification_status === "passed" &&
          (!binding.connected || !binding.authenticated || !binding.available ||
            binding.verification_source !== "automated" || !binding.verified_at)) {
        problems.push(`local-integration-verification-integrity: passed binding "${capId}/${agentId}" lacks automated evidence`);
      }
      if (binding.connection_reference && /(?:token|password|secret|api[_-]?key)\s*[:=]|(?:ghp|github_pat|sk-|xox[baprs])-?[A-Za-z0-9_-]{8,}/i.test(binding.connection_reference)) {
        problems.push(`local-integration-secret-rejection: connection reference for "${capId}/${agentId}" looks like credential material`);
      }
    }
  }
  if (problems.length) throw new ValidationFailure(problems, "Semantic validation failed for local configuration");
}

/** Validate explicit task repo scope against a workspace control registry. */
export function validateTaskRepoReferences(project: any, task: any): void {
  if (project?.mode !== "workspace" || project?.workspace?.role !== "root") return;
  const registered = new Set<string>((project.workspace.repos ?? []).map((entry: any) => entry.id));
  const primary = task?.repos?.primary;
  const affected = (task?.repos?.affected ?? []).map((entry: any) => entry.name);
  const problems: string[] = [];
  if (!primary) problems.push("workspace task requires an explicit primary repo ID");
  else if (!registered.has(primary)) problems.push(`unknown primary repo ID "${primary}"`);
  for (const id of affected) if (!registered.has(id)) problems.push(`unknown affected repo ID "${id}"`);
  if (new Set(affected).size !== affected.length) problems.push("affected repo IDs must be unique");
  if (problems.length) throw new ValidationFailure(problems, "Task repo scope validation failed");
}

const CORE_ROLE_IDS = new Set(
  ["requirements-analyst", "repo-analyst", "solution-architect", "senior-engineer", "test-engineer", "independent-reviewer"],
);
const ROLE_LEGACY_ALIASES: Record<string, string> = { "repository-analyst": "repo-analyst" };

/**
 * Framework-source role-catalog reference checks (role-contract-resolution,
 * role-workflow-membership): every contract file exists and every
 * applicable_workflows entry resolves in the workflow catalog.
 */
export function validateRoleReferences(ctx: FrameworkContext): void {
  const problems: string[] = [];
  const contractPaths = new Map<string, string>();
  for (const [roleId, role] of Object.entries(ctx.roleCatalog)) {
    if (!ctx.exists(`roles/${role.contract_path}`)) {
      problems.push(`role-contract-resolution: missing roles/${role.contract_path} (role ${roleId})`);
    }
    const existing = contractPaths.get(role.contract_path);
    if (existing) problems.push(`role-contract-resolution: contract_path "${role.contract_path}" is used by both "${existing}" and "${roleId}"`);
    else contractPaths.set(role.contract_path, roleId);
    for (const workflowId of role.applicable_workflows) {
      if (!ctx.workflowCatalog[workflowId]) {
        problems.push(`role-workflow-membership: role "${roleId}" references unknown workflow "${workflowId}"`);
      }
    }
    if (role.type === "core" && role.binding !== "required") {
      problems.push(`role-binding: core role "${roleId}" must be binding: required`);
    }
  }
  if (problems.length) throw new ValidationFailure(problems, "Semantic validation failed for role catalog references");
}

/**
 * Cross-catalog validation for an optional project-scoped role catalog
 * (project-role-membership, role-core-immutability, role-legacy-alias).
 * A project catalog is additive only: it may never declare a core lifecycle
 * role id, and it may never mark a non-core role `binding: required`.
 */
export function validateProjectRoleCatalog(ctx: FrameworkContext, projectRoleCatalog: any): void {
  const problems: string[] = [];
  const roles = projectRoleCatalog?.roles ?? {};
  const seenIds = new Set<string>();
  const seenPaths = new Map<string, string>();
  for (const [key, role] of Object.entries<any>(roles)) {
    const roleId = role?.id ?? key;
    const legacyTarget = ROLE_LEGACY_ALIASES[roleId];
    if (legacyTarget) {
      problems.push(`role-legacy-alias: "${roleId}" is deprecated — treat as "${legacyTarget}" (migrate this project role catalog entry)`);
    }
    if (CORE_ROLE_IDS.has(roleId)) {
      problems.push(`role-core-immutability: project role catalog cannot replace mandatory core role "${roleId}"`);
    }
    if (seenIds.has(roleId)) problems.push(`role-duplicate-id: duplicate project role id "${roleId}"`);
    seenIds.add(roleId);
    if (typeof role?.contract_path === "string") {
      const existingOwner = seenPaths.get(role.contract_path);
      if (existingOwner) problems.push(`role-duplicate-contract-path: "${role.contract_path}" is used by both "${existingOwner}" and "${roleId}"`);
      seenPaths.set(role.contract_path, roleId);
    }
    if (role?.type && !["core", "specialist", "governance-owner"].includes(role.type)) {
      problems.push(`role-invalid-type: role "${roleId}" has invalid type "${role.type}"`);
    }
    if (role?.type && role.type !== "core" && role?.binding === "required") {
      problems.push(`role-invalid-binding: non-core role "${roleId}" cannot be binding: required`);
    }
    for (const workflowId of role?.applicable_workflows ?? []) {
      if (!ctx.workflowCatalog[workflowId]) {
        problems.push(`project-role-membership: role "${roleId}" references unknown workflow "${workflowId}"`);
      }
    }
  }
  if (problems.length) throw new ValidationFailure(problems, "Semantic validation failed for project role catalog");
}

/** Framework-source reference checks for one adapter (renderers, source contracts, ownership). */
export function validateAdapterReferences(ctx: FrameworkContext, descriptor: AdapterDescriptor): void {
  const problems: string[] = [];
  const corePaths = new Set(ctx.coreOutputs.map((o) => o.path));
  for (const e of descriptor.generated_files) {
    if (!ctx.exists(e.source_contract)) {
      problems.push(`adapter-source-contract-resolution: missing ${e.source_contract} (for ${e.path})`);
    }
    if (!ctx.exists(e.renderer)) {
      problems.push(`adapter-renderer-resolution: missing renderer ${e.renderer} (for ${e.path})`);
    }
    if (corePaths.has(e.path)) {
      problems.push(`ownership-overlap: "${e.path}" is declared by both core and adapter ${descriptor.adapter.id}`);
    }
    // Namespace tokens ({{...}}) are legitimate; any brace surviving their removal is a pseudo-path.
    if (/[{}]/.test(e.path.replace(/\{\{[a-zA-Z0-9_.]+\}\}/g, ""))) {
      problems.push(`exact-path: brace pseudo-path in declaration: ${e.path}`);
    }
  }
  for (const o of ctx.coreOutputs) {
    if (!ctx.exists(o.source_template)) {
      problems.push(`materialization-source-template-resolution: missing ${o.source_template} (for ${o.path})`);
    }
  }
  for (const [wid, w] of Object.entries(ctx.workflowCatalog)) {
    if (!ctx.exists(w.contract)) problems.push(`workflow-reference: missing contract ${w.contract} (workflow ${wid})`);
  }
  for (const [kid, k] of Object.entries(ctx.workerCatalog)) {
    if (!ctx.exists(k.contract)) problems.push(`worker-reference: missing contract ${k.contract} (worker ${kid})`);
    if (!k.group || !k.default_capability || !k.write_mode) problems.push(`worker-routing: ${kid} is missing required routing fields`);
    if (!k.allowed_phases?.length) problems.push(`worker-routing: ${kid} has no allowed phases`);
    for (const phase of k.allowed_phases ?? []) {
      if (!ctx.workflowCatalog[phase]) problems.push(`worker-routing: ${kid} references unknown phase ${phase}`);
      const policy = k.activation?.[phase];
      if (!policy || !["mandatory", "conditional", "optional", "not-permitted"].includes(policy.mode)) problems.push(`worker-routing: ${kid} has invalid activation for ${phase}`);
    }
    for (const phase of Object.keys(k.activation ?? {})) if (!k.allowed_phases.includes(phase)) problems.push(`worker-routing: ${kid} activation ${phase} is not allowed`);
    if (!["required", "not-required"].includes(k.await_policy)) problems.push(`worker-routing: ${kid} has invalid await_policy`);
    if (!["independent-read", "serialized-write", "not-parallel"].includes(k.parallelism)) problems.push(`worker-routing: ${kid} has invalid parallelism`);
    if (!["parent-execution", "blocked", "human-required"].includes(k.fallback)) problems.push(`worker-routing: ${kid} has invalid fallback`);
    for (const adapter of Object.keys(k.adapter_support ?? {})) if (!ctx.adapterCatalog[adapter]) problems.push(`worker-routing: ${kid} references unknown adapter ${adapter}`);
  }
  for (const [legacyId, alias] of Object.entries(ctx.workerLegacyAliases)) {
    if (ctx.workerCatalog[legacyId]) problems.push(`worker-alias: deprecated id ${legacyId} is still active`);
    if (!ctx.workerCatalog[alias.target]) problems.push(`worker-alias: ${legacyId} targets unknown worker ${alias.target}`);
  }
  if (problems.length) throw new ValidationFailure(problems, "Semantic validation failed for framework references");
}
