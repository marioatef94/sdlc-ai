import { checkbox, confirm, input, select } from "@inquirer/prompts";
import type { FrameworkContext } from "../types/index.js";
import type { ActivationPolicy, IntegrationConfigurationInput } from "../integrations/configuration.js";

export interface IntegrationPrompts {
  configureNow(initial: boolean): Promise<boolean>;
  capability(choices: { value: string; name: string }[]): Promise<string>;
  provider(choices: { value: string; name: string }[]): Promise<string>;
  agents(choices: { value: string; name: string; checked?: boolean }[]): Promise<string[]>;
  enabled(initial: boolean): Promise<boolean>;
  activation(initial: ActivationPolicy): Promise<ActivationPolicy>;
  classification(initial: "required" | "optional"): Promise<"required" | "optional">;
  connectionReference(initial?: string): Promise<string>;
  connected?(initial: boolean): Promise<boolean>;
  authenticated?(initial: boolean): Promise<boolean>;
  available?(initial: boolean): Promise<boolean>;
  verified?(initial: boolean): Promise<boolean>;
  addAnother(initial: boolean): Promise<boolean>;
}

export const interactiveIntegrationPrompts: IntegrationPrompts = {
  configureNow: (initial) => confirm({ message: "Configure integrations now?", default: initial }),
  capability: (choices) => select({ message: "Capability", choices }),
  provider: (choices) => select({ message: "Provider", choices }),
  agents: (choices) => checkbox({ message: "AI coding agents allowed to use this integration", choices }),
  enabled: (initial) => confirm({ message: "Enable this integration?", default: initial }),
  activation: (initial) => select({ message: "Activation policy", default: initial, choices: [
    { value: "on-demand", name: "On demand" },
    { value: "manual-only", name: "Manual only" },
    { value: "disabled", name: "Disabled" },
  ] }),
  classification: (initial) => select({ message: "Classification", default: initial, choices: [
    { value: "optional", name: "Optional" },
    { value: "required", name: "Required" },
  ] }),
  connectionReference: (initial) => input({
    message: "Non-secret native connection reference (optional)",
    default: initial,
  }),
  connected: (initial) => confirm({ message: "Is the native connection currently connected?", default: initial }),
  authenticated: (initial) => confirm({ message: "Has native authentication been confirmed?", default: initial }),
  available: (initial) => confirm({ message: "Is the integration currently available?", default: initial }),
  verified: (initial) => confirm({ message: "Was this connection verified in the native agent?", default: initial }),
  addAnother: (initial) => confirm({ message: "Configure another integration?", default: initial }),
};

export async function collectIntegrationConfiguration(
  ctx: FrameworkContext,
  selectedAgents: readonly string[],
  prompts: IntegrationPrompts,
  includeRuntimeState = false,
  existingProject?: any,
  existingLocal?: any,
): Promise<IntegrationConfigurationInput> {
  const capability = await prompts.capability(Object.keys(ctx.integrationCatalog).map((id) => ({
    value: id,
    name: display(id),
  })));
  const provider = await prompts.provider(ctx.integrationCatalog[capability]!.providers.map(({ id }) => ({
    value: id,
    name: display(id),
  })));
  const policy = existingProject?.capabilities?.[capability] ?? {};
  const state = existingLocal?.integrations?.[capability] ?? {};
  const agents = await prompts.agents(selectedAgents.map((id) => ({
    value: id, name: id, checked: (policy.agents ?? selectedAgents).includes(id),
  })));
  const enabled = await prompts.enabled(policy.enabled ?? true);
  const activation = enabled ? await prompts.activation(policy.activation ?? "on-demand") : "disabled";
  const classification = await prompts.classification(policy.required ? "required" : "optional");
  const connectionReference = (await prompts.connectionReference(state.connection_reference ?? undefined)).trim() || null;
  const connected = includeRuntimeState ? await prompts.connected?.(state.connected ?? false) ?? false : state.connected ?? false;
  const authenticated = includeRuntimeState && connected ? await prompts.authenticated?.(state.authenticated ?? false) ?? false : false;
  const available = includeRuntimeState && authenticated ? await prompts.available?.(state.available ?? false) ?? false : false;
  const verified = includeRuntimeState && available ? await prompts.verified?.(state.verified ?? false) ?? false : false;
  return {
    capability,
    provider,
    agents,
    enabled,
    activation,
    classification,
    permissions: policy.permissions ?? {},
    connectionReference,
    connected,
    authenticated,
    available,
    verified,
    fallback: policy.fallback ?? null,
  };
}

function display(value: string): string {
  return value.split("-").map((word) => word.toUpperCase() === "AWS" ? "AWS" :
    `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`).join(" ");
}
