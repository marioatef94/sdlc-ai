import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { FrameworkContext, Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { CliError } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath, projectPath } from "../framework/paths.js";
import { serializeProjectConfig } from "../config/project-config.js";
import { serializeLocalConfig } from "../config/local-config.js";
import { readTextIfExists } from "../utils/filesystem.js";

export type ActivationPolicy = "on-demand" | "manual-only" | "disabled";

export interface IntegrationConfigurationInput {
  capability: string;
  provider: string;
  agents: string[];
  enabled: boolean;
  activation: ActivationPolicy;
  classification: "required" | "optional";
  permissions: Record<string, "allowed" | "approval-required" | "prohibited">;
  connectionReference?: string | null;
  connected?: boolean;
  authenticated?: boolean;
  available?: boolean;
  verified?: boolean;
  fallback?: string | null;
}

export interface IntegrationComposition {
  plan: Plan;
  project: any;
  local: any;
  configured: IntegrationConfigurationInput[];
}

export function composeIntegrationConfiguration(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
  plan: Plan,
  inputs: readonly IntegrationConfigurationInput[],
  now: string,
): IntegrationComposition {
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const project = effectiveDocument(target, plan, projectRel);
  const local = effectiveDocument(target, plan, localRel);
  const nextProject = structuredClone(project);
  const nextLocal = structuredClone(local);
  nextProject.capabilities ??= {};
  nextLocal.integrations ??= {};
  const enabledAgents = new Set(Object.entries<any>(nextProject.ai_agents ?? {})
    .filter(([, state]) => state?.enabled).map(([id]) => id));

  for (const raw of inputs) {
    const capability = raw.capability.trim();
    const provider = raw.provider.trim();
    const catalog = ctx.integrationCatalog[capability];
    if (!catalog) throw new CliError(`Unknown integration capability "${capability}". No files were changed.`);
    if (!catalog.providers.some((entry) => entry.id === provider)) {
      throw new CliError(`Provider "${provider}" does not support capability "${capability}". No files were changed.`);
    }
    if (!["on-demand", "manual-only", "disabled"].includes(raw.activation)) {
      throw new CliError(`Invalid activation policy "${raw.activation}". No files were changed.`);
    }
    if (!["required", "optional"].includes(raw.classification)) {
      throw new CliError(`Invalid integration classification "${raw.classification}". No files were changed.`);
    }
    const agents = [...new Set(raw.agents)];
    if (!agents.length || agents.some((id) => !enabledAgents.has(id))) {
      throw new CliError(`Integration "${capability}" must reference one or more enabled AI coding agents. No files were changed.`);
    }
    const reference = raw.connectionReference?.trim() || null;
    if (reference && looksSecret(reference)) {
      throw new CliError("Connection reference looks like credential material. Store only a non-secret native connection name. No files were changed.");
    }
    const verified = raw.verified === true;
    const available = raw.available === true;
    const connected = raw.connected === true;
    const authenticated = raw.authenticated === true;
    if (verified && (!connected || !authenticated || !available)) {
      throw new CliError(`Integration "${capability}" cannot be verified unless it is connected, authenticated, and available. No files were changed.`);
    }
    nextProject.capabilities[capability] = {
      configured: true,
      enabled: raw.enabled,
      activation: raw.enabled ? raw.activation : "disabled",
      required: raw.classification === "required",
      provider,
      agents,
      fallback: raw.fallback?.trim() || null,
      permissions: raw.permissions,
    };
    nextLocal.integrations[capability] = {
      connected,
      authenticated,
      available,
      verified,
      verified_at: verified ? now : null,
      connection_reference: reference,
    };
  }

  return {
    plan: {
      entries: plan.entries.map((entry) => entry.path === projectRel
        ? updatedEntry(target, entry, serializeProjectConfig(nextProject), "integration capability policy")
        : entry.path === localRel
          ? updatedEntry(target, entry, serializeLocalConfig(nextLocal), "non-secret integration connection state")
          : entry),
    },
    project: nextProject,
    local: nextLocal,
    configured: [...inputs],
  };
}

function effectiveDocument(target: TargetRepoContext, plan: Plan, relPath: string): any {
  const entry = plan.entries.find((candidate) => candidate.path === relPath);
  const text = entry?.desiredContent ?? readTextIfExists(path.join(target.root, relPath));
  if (!text) throw new CliError(`Configuration plan is missing ${relPath}. No files were changed.`);
  return parseYaml(text);
}

function updatedEntry(target: TargetRepoContext, original: PlanEntry, desiredContent: string, reason: string): PlanEntry {
  const current = readTextIfExists(path.join(target.root, original.path));
  const action = current === undefined ? "CREATE" : current === desiredContent ? "NO_CHANGE" : "UPDATE";
  return { ...original, action, reason, ...(action === "NO_CHANGE" ? { desiredContent: undefined } : { desiredContent }) };
}

function looksSecret(value: string): boolean {
  return /(?:token|password|secret|api[_-]?key)\s*[:=]|(?:ghp|github_pat|sk-|xox[baprs])-?[A-Za-z0-9_-]{8,}/i.test(value);
}
