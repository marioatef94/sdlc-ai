import { checkbox, confirm, input, select } from "@inquirer/prompts";
import { CliError, type FrameworkContext } from "../types/index.js";
import type {
  ActivationPolicy,
  IntegrationBindingInput,
  IntegrationConfigurationInput,
} from "../integrations/configuration.js";
import { compatibleTransports } from "../integrations/configuration.js";
import type { CustomCapabilityInput, CustomProviderInput } from "../integrations/custom-authoring.js";
import { poimenPromptTheme, question, requireSelection, selection } from "./prompt-theme.js";

export type IntegrationAction =
  | "configure"
  | "custom-provider"
  | "custom-capability"
  | "edit-policy"
  | "bind"
  | "verify"
  | "disable"
  | "remove";

export interface IntegrationPrompts {
  configureNow(initial: boolean): Promise<boolean>;
  action?(): Promise<IntegrationAction>;
  capability(choices: { value: string; name: string }[]): Promise<string>;
  provider(choices: { value: string; name: string }[]): Promise<string>;
  agent?(choices: { value: string; name: string }[]): Promise<string>;
  agents(choices: { value: string; name: string; checked?: boolean }[]): Promise<string[]>;
  enabled(initial: boolean): Promise<boolean>;
  activation(initial: ActivationPolicy): Promise<ActivationPolicy>;
  classification(initial: "required" | "optional"): Promise<"required" | "optional">;
  customizePolicy?(initial: boolean): Promise<boolean>;
  permission?(
    operation: string,
    initial: "allowed" | "approval-required" | "prohibited",
    minimum?: "allowed" | "approval-required" | "prohibited",
  ): Promise<"allowed" | "approval-required" | "prohibited">;
  fallbackType?(initial?: string): Promise<string>;
  fallbackDescription?(initial?: string): Promise<string>;
  mapExisting?(initial: boolean): Promise<boolean>;
  transport?(choices: { value: string; name: string }[]): Promise<string>;
  bindingAction?(hasBinding: boolean): Promise<"bind" | "change" | "unbind">;
  verificationScope?(): Promise<"all" | "capability" | "binding">;
  customProvider?(ctx: FrameworkContext): Promise<CustomProviderInput>;
  customCapability?(ctx: FrameworkContext): Promise<CustomCapabilityInput>;
  connectionReference(initial?: string): Promise<string>;
  /** Retained in the injectable test interface only; interactive flows never ask these. */
  connected?(initial: boolean): Promise<boolean>;
  authenticated?(initial: boolean): Promise<boolean>;
  available?(initial: boolean): Promise<boolean>;
  verified?(initial: boolean): Promise<boolean>;
  addAnother(initial: boolean): Promise<boolean>;
}

export const interactiveIntegrationPrompts: IntegrationPrompts = {
  configureNow: (initial) => confirm({
    message: question("Configure optional integrations now"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  action: () => select({
    message: selection("Integration management action"),
    choices: [
      { value: "configure", name: "Configure a built-in integration" },
      { value: "custom-provider", name: "Add a custom provider" },
      { value: "custom-capability", name: "Add a custom capability" },
      { value: "edit-policy", name: "Edit integration policy" },
      { value: "bind", name: "Bind or unbind an AI coding agent" },
      { value: "verify", name: "Verify a native connection" },
      { value: "disable", name: "Disable an integration" },
      { value: "remove", name: "Remove Poimen integration configuration" },
    ],
    theme: poimenPromptTheme,
  }),
  capability: (choices) => select({ message: selection("Capability"), choices, theme: poimenPromptTheme }),
  provider: (choices) => select({ message: selection("Provider"), choices, theme: poimenPromptTheme }),
  agent: (choices) => select({ message: selection("AI coding agent"), choices, theme: poimenPromptTheme }),
  agents: (choices) => checkbox({
    message: selection("Which enabled AI coding agents may use this capability"),
    choices,
    required: true,
    validate: requireSelection,
    instructions: "↑/↓ Move  •  Space Select  •  Enter Continue",
    theme: poimenPromptTheme,
  }),
  enabled: (initial) => confirm({ message: question("Enable this integration"), default: initial, theme: poimenPromptTheme }),
  activation: (initial) => select({ message: selection("Activation policy"), default: initial, choices: [
    { value: "on-demand", name: "On demand" },
    { value: "manual-only", name: "Manual only" },
    { value: "disabled", name: "Disabled" },
  ], theme: poimenPromptTheme }),
  classification: (initial) => select({ message: selection("Project requirement"), default: initial, choices: [
    { value: "optional", name: "Optional" },
    { value: "required", name: "Required" },
  ], theme: poimenPromptTheme }),
  customizePolicy: (initial) => confirm({
    message: question("Customize advanced permissions and fallback policy"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  permission: (operation, initial, minimum = "allowed") => {
    const rank = { allowed: 0, "approval-required": 1, prohibited: 2 };
    return select<"allowed" | "approval-required" | "prohibited">({
    message: selection(`Permission for ${operation}`),
    default: initial,
    choices: [
      { value: "allowed" as const, name: "Allowed" },
      { value: "approval-required" as const, name: "Approval required" },
      { value: "prohibited" as const, name: "Prohibited" },
    ].filter((choice) => rank[choice.value as keyof typeof rank] >= rank[minimum]),
    theme: poimenPromptTheme,
    });
  },
  fallbackType: (initial) => input({
    message: question("Fallback type"),
    default: initial,
    required: true,
    theme: poimenPromptTheme,
  }),
  fallbackDescription: (initial) => input({
    message: question("Fallback description"),
    default: initial,
    required: true,
    theme: poimenPromptTheme,
  }),
  mapExisting: (initial) => confirm({
    message: question("Map an existing native connection now"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  transport: (choices) => select({ message: selection("Transport"), choices, theme: poimenPromptTheme }),
  bindingAction: (hasBinding) => select({
    message: selection("Binding action"),
    choices: hasBinding ? [
      { value: "change", name: "Change binding" },
      { value: "unbind", name: "Unbind" },
    ] : [{ value: "bind", name: "Bind" }],
    theme: poimenPromptTheme,
  }),
  verificationScope: () => select({
    message: selection("Verification scope"),
    choices: [
      { value: "all", name: "All configured bindings" },
      { value: "capability", name: "One capability" },
      { value: "binding", name: "One capability and agent binding" },
    ],
    theme: poimenPromptTheme,
  }),
  customProvider: async (ctx) => {
    const capability = await interactiveIntegrationPrompts.capability(Object.keys(ctx.integrationCatalog)
      .map((value) => ({ value, name: display(value) })));
    const id = await input({ message: question("Custom provider ID"), required: true, theme: poimenPromptTheme });
    const displayName = await input({ message: question("Display name (optional)"), theme: poimenPromptTheme });
    const supportedTransports = await checkbox({
      message: selection("Supported transports"),
      choices: ["native-integration", "cli", "mcp", "api"].map((value) => ({ value, name: display(value) })),
      required: true,
      validate: requireSelection,
      theme: poimenPromptTheme,
    });
    const contractMarkdown = await input({
      message: question("Provider contract Markdown (leave blank for a safe starter contract)"),
      theme: poimenPromptTheme,
    });
    const confirmed = await confirm({
      message: question("Confirm that no executable verifier is being supplied"),
      default: false,
      theme: poimenPromptTheme,
    });
    if (!confirmed) throw new CliError("Custom provider authoring cancelled. No files were changed.");
    return { capability, id, displayName, supportedTransports, contractMarkdown };
  },
  customCapability: async () => {
    const askList = async (label: string) => (await input({
      message: question(`${label} (comma separated)`), required: true, theme: poimenPromptTheme,
    })).split(",").map((value) => value.trim()).filter(Boolean);
    const id = await input({ message: question("Capability ID"), required: true, theme: poimenPromptTheme });
    const purpose = await input({ message: question("Purpose"), required: true, theme: poimenPromptTheme });
    const neutralOperations = await askList("Neutral operations");
    const prohibitedOperations = await askList("Prohibited operations");
    const readBoundaries = await askList("Read boundaries");
    const writeBoundaries = await askList("Write boundaries");
    const defaultPermissions: CustomCapabilityInput["defaultPermissions"] = {};
    for (const operation of [...new Set([...neutralOperations, ...prohibitedOperations])]) {
      defaultPermissions[operation] = await interactiveIntegrationPrompts.permission!(operation, "prohibited");
    }
    const fallback = {
      type: await interactiveIntegrationPrompts.fallbackType!(),
      description: await interactiveIntegrationPrompts.fallbackDescription!(),
    };
    const normalizedEvidence = await askList("Normalized evidence fields");
    const contextLoadingPolicy = await input({
      message: question("Context-loading policy"), required: true, theme: poimenPromptTheme,
    });
    const securityBehavior = await input({
      message: question("Security behavior"), required: true, theme: poimenPromptTheme,
    });
    const providers: CustomCapabilityInput["providers"] = [];
    do {
      const providerId = await input({ message: question("Provider ID"), required: true, theme: poimenPromptTheme });
      const providerDisplayName = await input({ message: question("Provider display name (optional)"), theme: poimenPromptTheme });
      const supportedTransports = await checkbox({
        message: selection("Provider supported transports"),
        choices: ["native-integration", "cli", "mcp", "api"].map((value) => ({ value, name: display(value) })),
        required: true,
        validate: requireSelection,
        theme: poimenPromptTheme,
      });
      providers.push({ id: providerId, displayName: providerDisplayName, supportedTransports });
    } while (await confirm({ message: question("Add another provider"), default: false, theme: poimenPromptTheme }));
    const confirmed = await confirm({
      message: question("Confirm that no executable verifier is being supplied"),
      default: false,
      theme: poimenPromptTheme,
    });
    if (!confirmed) throw new CliError("Custom capability authoring cancelled. No files were changed.");
    return {
      id, purpose, neutralOperations, prohibitedOperations, readBoundaries, writeBoundaries,
      defaultPermissions, fallback, normalizedEvidence, contextLoadingPolicy, securityBehavior, providers,
    };
  },
  connectionReference: (initial) => input({
    message: question("Non-secret native connection reference (optional)"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  addAnother: (initial) => confirm({ message: question("Configure another integration"), default: initial, theme: poimenPromptTheme }),
};

export async function collectIntegrationConfiguration(
  ctx: FrameworkContext,
  selectedAgents: readonly string[],
  prompts: IntegrationPrompts,
  advancedPolicy = false,
  existingProject?: any,
  existingLocal?: any,
): Promise<IntegrationConfigurationInput> {
  const capability = await prompts.capability(Object.keys(ctx.integrationCatalog).map((id) => ({
    value: id,
    name: display(id),
  })));
  const capabilityEntry = ctx.integrationCatalog[capability]!;
  const provider = await prompts.provider(capabilityEntry.providers.map(({ id }) => ({
    value: id,
    name: display(id),
  })));
  const providerEntry = capabilityEntry.providers.find(({ id }) => id === provider)!;
  const policy = existingProject?.capabilities?.[capability] ?? {};
  const state = existingLocal?.integrations?.[capability] ?? {};
  const existingAllowed = policy.allowed_agents ?? policy.agents ?? selectedAgents;
  const agents = await prompts.agents(selectedAgents.map((id) => ({
    value: id,
    name: String(ctx.adapterCatalog[id]?.product ?? id),
    checked: existingAllowed.includes(id),
  })));
  const enabled = advancedPolicy ? await prompts.enabled(policy.enabled ?? true) : true;
  const activation = enabled && advancedPolicy
    ? await prompts.activation(policy.activation ?? "on-demand")
    : enabled ? "on-demand" : "disabled";
  const classification = advancedPolicy
    ? await prompts.classification(policy.project_requirement ?? (policy.required ? "required" : "optional"))
    : "optional";
  let permissions = Object.keys(policy.permissions ?? {}).length
    ? structuredClone(policy.permissions)
    : structuredClone(capabilityEntry.default_permissions ?? {});
  let fallback = structuredClone(policy.fallback ?? capabilityEntry.default_fallback ?? null);
  if (advancedPolicy && await prompts.customizePolicy?.(false)) {
    if (prompts.permission) {
      for (const [operation, initial] of Object.entries<any>(permissions)) {
        permissions[operation] = await prompts.permission(
          operation,
          initial,
          capabilityEntry.default_permissions?.[operation] ?? initial,
        );
      }
    }
    if (prompts.fallbackType && prompts.fallbackDescription) {
      const current = typeof fallback === "object" && fallback ? fallback : {};
      fallback = {
        type: (await prompts.fallbackType(current.type)).trim(),
        description: (await prompts.fallbackDescription(current.description)).trim(),
      };
    }
  }
  const mapExisting = prompts.mapExisting
    ? await prompts.mapExisting(false)
    : true;
  const bindings: IntegrationBindingInput[] = [];
  if (mapExisting) {
    for (const agent of agents) {
      const previous = state.bindings?.[agent] ?? {};
      const bindingProvider = advancedPolicy
        ? await prompts.provider(capabilityEntry.providers.map(({ id }) => ({ value: id, name: display(id) })))
        : provider;
      const bindingProviderEntry = capabilityEntry.providers.find(({ id }) => id === bindingProvider)!;
      const transports = compatibleTransports(bindingProviderEntry, agent);
      if (!transports.length) throw new Error(`No verified compatible transport is available for ${agent}/${capability}/${bindingProvider}.`);
      const transport = prompts.transport
        ? await prompts.transport(transports.map((value: string) => ({ value, name: display(value) })))
        : previous.transport ?? transports[0]!;
      const connectionReference = (await prompts.connectionReference(previous.connection_reference ?? undefined)).trim() || null;
      bindings.push({ agent, provider: bindingProvider, transport, connectionReference });
    }
  }
  return {
    capability,
    provider,
    providers: bindings.length ? [...new Set(bindings.map((binding) => binding.provider))] : [provider],
    agents,
    enabled,
    activation,
    classification,
    permissions,
    bindings,
    fallback,
  };
}

function display(value: string): string {
  return value.split("-").map((word) => word.toUpperCase() === "AWS" ? "AWS" :
    `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`).join(" ");
}
