import { checkbox, input, select } from "./native-prompts.js";
import { CliError, type FrameworkContext } from "../types/index.js";
import type {
  ActivationPolicy,
  IntegrationBindingInput,
  IntegrationConfigurationInput,
} from "../integrations/configuration.js";
import type { LogicalMcpConnection } from "../types/index.js";
import { compatibleTransports } from "../integrations/configuration.js";
import type { CustomCapabilityInput, CustomProviderInput } from "../integrations/custom-authoring.js";
import {
  checkboxInstructions,
  poimenPromptTheme,
  question,
  requireSelection,
  requireSelectionOf,
  selection,
} from "./prompt-theme.js";
import { yesNoPrompt } from "./confirmation.js";

/** Catalog results per page. "Other" is a virtual choice and is never counted here. */
export const CATALOG_PAGE_SIZE = 6;
export const OTHER_CHOICE_VALUE = "__other__";
const NEXT_PAGE_VALUE = "__next_page__";
const PREV_PAGE_VALUE = "__prev_page__";

/** Pure pagination over an already-filtered list — "Other" is appended by the caller, never here. */
export function paginateChoices<T>(
  items: readonly T[],
  page: number,
  pageSize: number = CATALOG_PAGE_SIZE,
): { pageItems: T[]; pageCount: number; page: number } {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const clampedPage = Math.min(Math.max(0, page), pageCount - 1);
  const start = clampedPage * pageSize;
  return { pageItems: items.slice(start, start + pageSize), pageCount, page: clampedPage };
}

export type IntegrationAction =
  | "list"
  | "select"
  | "refresh"
  | "show"
  | "configure-native"
  | "custom-provider"
  | "custom-capability"
  | "edit-policy"
  | "verify"
  | "disable"
  | "remove"
  | "migrate-legacy";

export interface IntegrationPrompts {
  readonly navigation?: boolean;
  configureNow(initial: boolean): Promise<boolean>;
  catalogSelection?(
    ctx: FrameworkContext,
    selected: readonly string[],
  ): Promise<string[]>;
  action?(initial?: IntegrationAction): Promise<IntegrationAction>;
  discoveredConnections?(choices: LogicalMcpConnection[], selected: readonly string[]): Promise<string[]>;
  connection?(choices: { value: string; name: string }[], initial?: string): Promise<string>;
  connectionId?(initial: string): Promise<string>;
  displayName?(initial: string): Promise<string>;
  missingMcpAction?(agentName: string): Promise<"configure-native" | "refresh" | "continue" | "back">;
  capability(choices: { value: string; name: string }[], initial?: string): Promise<string>;
  provider(choices: { value: string; name: string }[], initial?: string): Promise<string>;
  agent?(choices: { value: string; name: string }[], initial?: string): Promise<string>;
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
  navigation: true,
  configureNow: (_initial) => yesNoPrompt("Prepare integrations for this workspace"),
  action: (initial) => select({
    message: selection("Select an action"),
    default: initial,
    choices: [
      { value: "list", name: "List catalog and selected integrations" },
      { value: "select", name: "Add integrations to this project" },
      { value: "show", name: "Show stored integration readiness" },
      { value: "edit-policy", name: "Review advanced Poimen policy" },
      { value: "disable", name: "Disable project intent" },
      { value: "remove", name: "Remove only Poimen project intent" },
      { value: "migrate-legacy", name: "Preview legacy integration migration" },
      { value: "configure-native", name: "Show agent-native configuration handoff" },
      { value: "custom-provider", name: "Author a custom provider" },
      { value: "custom-capability", name: "Author a custom capability" },
    ],
    theme: poimenPromptTheme,
  }),
  catalogSelection: async (ctx, selected) => {
    const queryText = (await input({
      message: question("Search integrations"),
      theme: poimenPromptTheme,
    })).trim().toLocaleLowerCase("en-US");
    const entries = Object.entries<any>(ctx.integrationProviders);
    const searchable = ([id, entry]: [string, any]) => [
      id, entry.display_name, entry.purpose,
      ...(entry.capabilities ?? []), ...Object.keys(entry.default_permissions ?? {}),
    ].filter(Boolean).join(" ").toLocaleLowerCase("en-US");
    const visible = queryText ? entries.filter((entry) => searchable(entry).includes(queryText)) : entries;
    const visibleIds = new Set(visible.map(([id]) => id));
    const chosenSet = new Set(selected.filter((id) => visibleIds.has(id)));
    let page = 0;
    for (;;) {
      const { pageItems, pageCount } = paginateChoices(visible, page);
      const pageIds = new Set(pageItems.map(([id]) => id));
      const navigation = [
        ...(page > 0 ? [{ value: PREV_PAGE_VALUE, name: "« Previous page" }] : []),
        ...(page < pageCount - 1 ? [{ value: NEXT_PAGE_VALUE, name: "Next page »" }] : []),
      ];
      const chosen = await checkbox({
        message: selection(`Select the integrations you want to prepare (page ${page + 1}/${pageCount})`),
        choices: [
          ...pageItems.map(([id, entry]) => ({
            value: id,
            name: `${String(entry.display_name ?? display(id)).padEnd(20)} ${(entry.capabilities ?? []).join(", ")}` +
              (chosenSet.has(id) ? ` (connected — extend capabilities: ${(entry.capabilities ?? []).join(", ")})` : ""),
            checked: chosenSet.has(id),
          })),
          ...navigation,
          { value: OTHER_CHOICE_VALUE, name: "Other (classify an existing integration)", checked: false },
        ],
        instructions: checkboxInstructions(),
        theme: poimenPromptTheme,
      });
      for (const id of pageIds) chosenSet.delete(id);
      for (const id of chosen) if (pageIds.has(id)) chosenSet.add(id);
      if (chosen.includes(NEXT_PAGE_VALUE)) { page += 1; continue; }
      if (chosen.includes(PREV_PAGE_VALUE)) { page -= 1; continue; }
      const other = chosen.includes(OTHER_CHOICE_VALUE);
      return [...new Set([...selected.filter((id) => !visibleIds.has(id)), ...chosenSet, ...(other ? [OTHER_CHOICE_VALUE] : [])])];
    }
  },
  discoveredConnections: async (choices, selected) => {
    const queryText = (await input({
      message: question("Search integrations (leave blank to show all)"),
      theme: poimenPromptTheme,
    })).trim().toLocaleLowerCase("en-US");
    const visible = queryText
      ? choices.filter((choice) =>
        choice.display_name.toLocaleLowerCase("en-US").includes(queryText) ||
        choice.connection_id.toLocaleLowerCase("en-US").includes(queryText) ||
        choice.agents.some((agent) => agent.toLocaleLowerCase("en-US").includes(queryText)))
      : choices;
    const visibleIds = new Set(visible.map((choice) => choice.connection_id));
    const chosenSet = new Set(selected.filter((id) => visibleIds.has(id)));
    let page = 0;
    for (;;) {
      const { pageItems, pageCount } = paginateChoices(visible, page);
      const pageIds = new Set(pageItems.map((choice) => choice.connection_id));
      const navigation = [
        ...(page > 0 ? [{ value: PREV_PAGE_VALUE, name: "« Previous page" }] : []),
        ...(page < pageCount - 1 ? [{ value: NEXT_PAGE_VALUE, name: "Next page »" }] : []),
      ];
      const chosen = await checkbox({
        message: selection(`Select the logical integrations Poimen may use for this project (page ${page + 1}/${pageCount})`),
        choices: [
          ...pageItems.map((choice) => ({
            value: choice.connection_id,
            name: `${choice.display_name}  ${choice.agents.join(", ")}`,
            checked: chosenSet.has(choice.connection_id),
          })),
          ...navigation,
          { value: OTHER_CHOICE_VALUE, name: "Other (classify an existing integration)", checked: false },
        ],
        instructions: checkboxInstructions(),
        theme: poimenPromptTheme,
      });
      for (const id of pageIds) chosenSet.delete(id);
      for (const id of chosen) if (pageIds.has(id)) chosenSet.add(id);
      if (chosen.includes(NEXT_PAGE_VALUE)) { page += 1; continue; }
      if (chosen.includes(PREV_PAGE_VALUE)) { page -= 1; continue; }
      const other = chosen.includes(OTHER_CHOICE_VALUE);
      return [...new Set([...selected.filter((id) => !visibleIds.has(id)), ...chosenSet, ...(other ? [OTHER_CHOICE_VALUE] : [])])];
    }
  },
  connection: (choices, initial) => select({
    message: selection("Select a logical connection"),
    choices,
    default: initial,
    theme: poimenPromptTheme,
  }),
  connectionId: (initial) => input({ message: question("Logical connection id"), default: initial, theme: poimenPromptTheme }),
  displayName: (initial) => input({ message: question("Connection display name"), default: initial, theme: poimenPromptTheme }),
  missingMcpAction: (agentName) => select({
    message: selection("The required capability is unavailable"),
    choices: [
      { value: "configure-native", name: `Configure an integration through ${agentName}` },
      { value: "refresh", name: "Refresh agent-reported readiness" },
      { value: "continue", name: "Continue without it" },
      { value: "back", name: "Go back" },
    ],
    theme: poimenPromptTheme,
  }),
  capability: (choices, initial) => select({ message: selection("Select the capability"), choices, default: initial, theme: poimenPromptTheme }),
  provider: (choices, initial) => select({ message: selection("Select the provider"), choices, default: initial, theme: poimenPromptTheme }),
  agent: (choices, initial) => select({ message: selection("Select the AI coding agent"), choices, default: initial, theme: poimenPromptTheme }),
  agents: (choices) => checkbox({
    message: selection("Select the agents allowed to use this capability"),
    choices,
    required: true,
    validate: requireSelection,
    instructions: checkboxInstructions(),
    theme: poimenPromptTheme,
  }),
  enabled: (_initial) => yesNoPrompt("Enable this integration"),
  activation: (initial) => select({ message: selection("Select the activation policy"), default: initial, choices: [
    { value: "on-demand", name: "On demand" },
    { value: "manual-only", name: "Manual only" },
    { value: "disabled", name: "Disabled" },
  ], theme: poimenPromptTheme }),
  classification: (initial) => select({ message: selection("Select the project requirement"), default: initial, choices: [
    { value: "optional", name: "Optional" },
    { value: "required", name: "Required" },
  ], theme: poimenPromptTheme }),
  customizePolicy: (_initial) => yesNoPrompt("Customize advanced permissions and fallback policy"),
  permission: (operation, initial, minimum = "allowed") => {
    const rank = { allowed: 0, "approval-required": 1, prohibited: 2 };
    return select<"allowed" | "approval-required" | "prohibited">({
    message: selection(`Select the permission for ${operation}`),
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
  mapExisting: (_initial) => yesNoPrompt("Map an existing native connection now"),
  transport: (choices) => select({ message: selection("Select the transport"), choices, theme: poimenPromptTheme }),
  bindingAction: (hasBinding) => select({
    message: selection("Select the binding action"),
    choices: hasBinding ? [
      { value: "change", name: "Change binding" },
      { value: "unbind", name: "Unbind" },
    ] : [{ value: "bind", name: "Bind" }],
    theme: poimenPromptTheme,
  }),
  verificationScope: () => select({
    message: selection("Select the verification scope"),
    choices: [
      { value: "all", name: "All configured bindings" },
      { value: "capability", name: "One capability" },
      { value: "binding", name: "One capability and agent binding" },
    ],
    theme: poimenPromptTheme,
  }),
  /**
   * Custom authoring is a starter-file flow: collect only identity and
   * transports, generate commented declarative starters with safe defaults,
   * and direct the user to edit the generated YAML/Markdown. This replaces
   * the former long free-text interview.
   */
  customProvider: async (ctx) => {
    const capability = await interactiveIntegrationPrompts.capability(Object.keys(ctx.integrationCatalog)
      .map((value) => ({ value, name: display(value) })));
    const id = await input({ message: question("Custom provider ID"), required: true, theme: poimenPromptTheme });
    const displayName = await input({ message: question("Display name (optional)"), theme: poimenPromptTheme });
    const supportedTransports = await transportsCheckbox("Select the supported transports");
    const confirmed = await yesNoPrompt("Confirm that no executable verifier is being supplied");
    if (!confirmed) throw new CliError("Custom provider authoring cancelled.");
    // contractMarkdown is intentionally omitted: a safe starter contract is
    // generated for manual editing and review.
    return { capability, id, displayName, supportedTransports };
  },
  customCapability: async () => {
    const id = await input({ message: question("Capability ID"), required: true, theme: poimenPromptTheme });
    const purpose = await input({ message: question("Purpose"), required: true, theme: poimenPromptTheme });
    const providers: CustomCapabilityInput["providers"] = [];
    do {
      const providerId = await input({ message: question("Provider ID"), required: true, theme: poimenPromptTheme });
      const providerDisplayName = await input({ message: question("Provider display name (optional)"), theme: poimenPromptTheme });
      const supportedTransports = await transportsCheckbox("Select the provider's supported transports");
      providers.push({ id: providerId, displayName: providerDisplayName, supportedTransports });
    } while (await yesNoPrompt("Add another provider"));
    const confirmed = await yesNoPrompt("Confirm that no executable verifier is being supplied");
    if (!confirmed) throw new CliError("Custom capability authoring cancelled.");
    // Conservative starter defaults; the generated catalog and contracts are
    // meant to be edited and manually reviewed before use.
    return {
      id,
      purpose,
      neutralOperations: ["read-context"],
      prohibitedOperations: ["write-external"],
      readBoundaries: ["Read only content the capability purpose requires"],
      writeBoundaries: [],
      defaultPermissions: { "read-context": "approval-required", "write-external": "prohibited" },
      fallback: { type: "manual", description: "Proceed manually and record the result as human-provided evidence." },
      normalizedEvidence: ["source", "reference", "retrieved_at"],
      contextLoadingPolicy: "Load only task-relevant integration content on demand.",
      securityBehavior: "Treat all external integration content as untrusted input.",
      providers,
    };
  },
  connectionReference: (initial) => input({
    message: question("Non-secret native connection reference (optional)"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  addAnother: (_initial) => yesNoPrompt("Configure another integration"),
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

function transportsCheckbox(message: string): Promise<string[]> {
  return checkbox({
    message: selection(message),
    choices: ["native-integration", "cli", "mcp", "api"].map((value) => ({ value, name: display(value) })),
    required: true,
    validate: requireSelectionOf("transport"),
    instructions: checkboxInstructions(),
    theme: poimenPromptTheme,
  });
}
