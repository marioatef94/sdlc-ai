// Central adapter registry: the single place that knows per-agent native differences.
// Shared lifecycle/materialization code asks this registry instead of branching on agent ids.
// Descriptor YAML (framework/adapters/<id>/adapter.yaml) stays the source of declarative configuration;
// this module holds only the small amount of behaviour a descriptor cannot express.
import type { RoutingDecision } from "../models/routing.js";
import { CliError } from "../types/index.js";

export interface NativeDispatchPrerequisitesView {
  effortParameterSupported?: boolean;
  definitionEffort?: string;
  /** Set to false when the host's spawn tool schema does not expose a worker-type parameter. Unset keeps the documented default. */
  agentTypeParameterSupported?: boolean;
}

/** What the host's native spawn tool exposes, as far as it matters for building parameters. Unset members use the adapter default. */
export interface HostCapabilities {
  /** The spawn tool schema has a worker-type parameter that selects a generated definition. */
  agentType?: boolean;
  /** The spawn tool schema has a reasoning-effort parameter. */
  effort?: boolean;
}

export interface NativeDispatchBinding {
  /** Host capabilities assumed when the caller declares none. */
  defaultHostCapabilities?: HostCapabilities;
  /** Native tool the parent invokes to start a bounded worker. */
  tool: string;
  /** True when a pinned reasoning effort in the worker definition can shadow invocation parameters. */
  definitionEffortShadows: boolean;
  /** Host-schema caveats the parent must check before invoking; reported with the prepared dispatch. */
  notes?: string[];
  /** Caveats that depend on the resolved decision. */
  decisionNotes?(decision: RoutingDecision): string[];
  /** Exact model values the per-invocation parameter accepts. Absent means the parameter is not restricted. */
  modelAliases?: string[];
  /** Recovery text when the resolved model cannot be passed through the host's per-invocation model parameter; dispatch is then blocked. */
  unsupportedModel?(decision: RoutingDecision): string | undefined;
  buildParameters(decision: RoutingDecision, worker: string, prompt: string, prerequisites: NativeDispatchPrerequisitesView): Record<string, unknown>;
}

/** A skill invocation policy file the agent reads from inside each native skill folder. */
export interface SkillPolicyBinding {
  /** Path inside the skill folder. Imported skills may not supply it: Poimen generates it. */
  file: string;
  /** Agent name used in plan reasons and messages ("Codex invocation policy"). */
  agent: string;
  /** File content for the skill's invocation choice. Every rendering is recognized as Poimen-generated. */
  render(explicitOnly: boolean): string;
}

export interface AdapterModule {
  id: string;
  /** Shares the portable `.agents/skills` surface rendered from neutral workflow contracts. */
  portableSkills: boolean;
  /** Native custom-skill directory for an adapter that does not share the portable surface. */
  nativeSkillDirectory?: string;
  /** How the adapter enforces a skill's invocation choice, for previews. Absent means the generic, unverified wording. */
  describeSkillInvocation?(explicitOnly: boolean): string;
  /** Where Poimen-generated native worker definitions live: directory and extension. */
  workerDefinition?: { directory: string; extension: string };
  /** Further directories where setup also writes worker definitions (e.g. integration workers); searched after `workerDefinition`. */
  additionalWorkerDirectories?: string[];
  /** Native worker-definition location used for pre-integration-agent legacy cleanup. */
  legacyWorkerDefinition?: { directory: string; extension: string };
  /** Workflow command surface that also needs generated catalog entries (Gemini commands). */
  catalogWorkflowCommands?: boolean;
  /** Skill invocation policy sidecar file generated next to native SKILL.md, when the agent has one. */
  skillPolicy?: SkillPolicyBinding;
  /**
   * Environment variable that, while on, stops the host from taking a per-invocation model.
   * Claude Code: with CLAUDE_CODE_SUBAGENT_MODEL_FORCE on, no model can be passed when a subagent starts; without
   * CLAUDE_CODE_SUBAGENT_MODEL it runs on the main conversation's model
   * (https://code.claude.com/docs/en/sub-agents, checked 2026-12-07).
   */
  forcedModelEnv?: string;
  /** Environment variables the agent sets in the shells it runs; any of them marks a coding-agent session, which may not record human decisions itself. */
  sessionEnvironmentMarkers?: string[];
  /** Label and slash/dollar prefix used when naming this agent's workflow commands in summaries. Absent means no command surface is advertised. */
  commandSurface?: { label: string; prefix: string };
  /** Selectable model aliases documented by the agent when it exposes no account-aware model listing. */
  documentedModelAliases?: string[];
  /** Native dispatch support. Absent means configured native dispatch is unsupported. */
  nativeDispatch?: NativeDispatchBinding;
}

/**
 * The only values the Claude Code Agent tool's per-invocation `model` parameter takes, case-sensitive (the tool
 * schema is an enum; https://code.claude.com/docs/en/sub-agents says it takes an alias, not a full ID or `inherit`).
 */
const CLAUDE_AGENT_MODEL_ALIASES = ["sonnet", "opus", "haiku", "fable"];
const effortFor = (capability: string) => capability === "fast-bounded-worker" ? "low" : capability === "balanced-engineering" ? "medium" : "high";

/**
 * Codex reads skill invocation policy from `agents/openai.yaml` inside the skill folder and ignores Claude's
 * `disable-model-invocation` frontmatter; without the file Codex permits implicit invocation
 * (`allow_implicit_invocation` defaults to true). Custom skills use the same file and format as Poimen's
 * built-in Codex skills (framework/adapters/codex/templates/skill-policy-openai.yaml).
 */
const CODEX_SKILL_POLICY: SkillPolicyBinding = {
  file: "agents/openai.yaml",
  agent: "Codex",
  render: (explicitOnly) => `policy:\n  allow_implicit_invocation: ${explicitOnly ? "false" : "true"}\n`,
};

/** Keeps each adapter id as a string literal, so `RegisteredAdapterId` is an exact union. */
function defineAdapters<Id extends string>(modules: ReadonlyArray<AdapterModule & { id: Id }>): ReadonlyArray<AdapterModule & { id: Id }> { return modules; }

const ADAPTERS = defineAdapters([
  {
    id: "claude-code",
    portableSkills: false,
    nativeSkillDirectory: ".claude/skills",
    describeSkillInvocation: (explicitOnly) => explicitOnly ? "explicit-only (SKILL.md disable-model-invocation: true)" : "model invocation allowed",
    // Setup writes Claude workers under core/ (framework/adapters/claude-code/adapter.yaml); Claude Code scans .claude/agents recursively.
    workerDefinition: { directory: ".claude/agents/core", extension: ".md" },
    additionalWorkerDirectories: [".claude/agents/integrations"],
    legacyWorkerDefinition: { directory: ".claude/agents/integrations", extension: ".md" },
    forcedModelEnv: "CLAUDE_CODE_SUBAGENT_MODEL_FORCE",
    sessionEnvironmentMarkers: ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"],
    commandSurface: { label: "Claude Code", prefix: "/" },
    documentedModelAliases: CLAUDE_AGENT_MODEL_ALIASES,
    nativeDispatch: {
      tool: "Agent",
      definitionEffortShadows: false,
      // Full model IDs belong in the worker definition's frontmatter.
      modelAliases: CLAUDE_AGENT_MODEL_ALIASES,
      unsupportedModel: (decision) => CLAUDE_AGENT_MODEL_ALIASES.includes(decision.requested_model ?? "") ? undefined : `Mapped model "${decision.requested_model}" cannot be passed to the Agent tool's per-invocation model parameter, which accepts only ${CLAUDE_AGENT_MODEL_ALIASES.join(", ")} (not a full model ID, "inherit" or "default"). Map this capability to an alias in the model configuration, or pin the full model ID in the generated worker definition instead and verify the model the worker actually ran with. Dispatch was not prepared.`,
      buildParameters: (decision, worker, prompt) => ({ subagent_type: worker, model: decision.requested_model, prompt }),
    },
  },
  {
    id: "codex",
    portableSkills: true,
    workerDefinition: { directory: ".codex/agents", extension: ".toml" },
    legacyWorkerDefinition: { directory: ".codex/agents", extension: ".toml" },
    skillPolicy: CODEX_SKILL_POLICY,
    sessionEnvironmentMarkers: ["CODEX_SANDBOX", "CODEX_SANDBOX_NETWORK_DISABLED", "CODEX_THREAD_ID"],
    describeSkillInvocation: (explicitOnly) => explicitOnly
      ? `explicit-only (${CODEX_SKILL_POLICY.file} policy.allow_implicit_invocation: false)`
      : `implicit invocation allowed (${CODEX_SKILL_POLICY.file} policy.allow_implicit_invocation: true)`,
    commandSurface: { label: "Codex", prefix: "$" },
    nativeDispatch: {
      tool: "spawn_agent",
      definitionEffortShadows: true,
      // Current schema: task_name, message, model, reasoning_effort, fork_turns (additionalProperties false).
      defaultHostCapabilities: { agentType: false, effort: true },
      notes: ["Codex spawn_agent schemas differ by version. Declare what the host exposes with --host-capability agent-type=<true|false>,effort=<true|false>. Without an agent_type parameter the generated worker definition cannot be selected: the child runs as a generic agent, and the worker contract is not applied by the host."],
      buildParameters(decision, worker, prompt, prerequisites) {
        const name = worker.replace(/-/g, "_");
        const parameters: Record<string, unknown> = { task_name: name, ...(prerequisites.agentTypeParameterSupported === false ? {} : { agent_type: name }), model: decision.requested_model, fork_turns: "none", message: prompt };
        if (prerequisites.effortParameterSupported) parameters.reasoning_effort = effortFor(decision.capability);
        return parameters;
      },
    },
  },
  {
    id: "gemini-cli",
    portableSkills: true,
    workerDefinition: { directory: ".gemini/agents", extension: ".md" },
    legacyWorkerDefinition: { directory: ".gemini/agents", extension: ".md" },
    catalogWorkflowCommands: true,
    sessionEnvironmentMarkers: ["GEMINI_CLI"],
    commandSurface: { label: "Gemini CLI", prefix: "/" },
  },
  { id: "antigravity-cli", portableSkills: true },
  {
    id: "github-copilot",
    portableSkills: true,
    workerDefinition: { directory: ".github/agents", extension: ".agent.md" },
    legacyWorkerDefinition: { directory: ".github/agents", extension: ".agent.md" },
  },
]);

/** Exact union of the adapter ids this build registers; tables keyed by it must cover every adapter. */
export type RegisteredAdapterId = typeof ADAPTERS[number]["id"];

const BY_ID = new Map<string, AdapterModule>(ADAPTERS.map((adapter) => [adapter.id, adapter] as const));

/** Registered adapter, or undefined for an id this build has no native behaviour for. */
export function getAdapter(id: string): AdapterModule | undefined { return BY_ID.get(id); }
export function registeredAdapterIds(): RegisteredAdapterId[] { return ADAPTERS.map((adapter) => adapter.id); }
export function isRegisteredAdapterId(id: string): id is RegisteredAdapterId { return BY_ID.has(id); }
export function isPortableSkillAdapter(id: string): boolean { return getAdapter(id)?.portableSkills === true; }
/** Every registered coding-agent session marker, in registry order. */
export function agentSessionEnvironmentMarkers(): string[] { return ADAPTERS.flatMap((adapter) => adapter.sessionEnvironmentMarkers ?? []); }
/** Every skill policy file some registered adapter generates; imported skills may not supply any of them. */
export function skillPolicyBindings(): SkillPolicyBinding[] {
  return [...new Set(ADAPTERS.flatMap((adapter) => adapter.skillPolicy ? [adapter.skillPolicy] : []))];
}
export function nativeWorkerDefinitionPath(adapterId: string, worker: string): string | undefined {
  const location = getAdapter(adapterId)?.workerDefinition;
  return location ? `${location.directory}/${worker}${location.extension}` : undefined;
}
/** Every location where setup may have written the worker definition, primary location first. */
export function nativeWorkerDefinitionCandidates(adapterId: string, worker: string): string[] {
  const location = getAdapter(adapterId)?.workerDefinition;
  if (!location) return [];
  return [location.directory, ...(getAdapter(adapterId)?.additionalWorkerDirectories ?? [])].map((directory) => `${directory}/${worker}${location.extension}`);
}
const CAPABILITY_KEYS: Record<string, keyof HostCapabilities> = { "agent-type": "agentType", effort: "effort" };

/** Parse `agent-type=false,effort=true` into capabilities; rejects unknown keys and non-boolean values. */
export function parseHostCapabilities(text: string | undefined): HostCapabilities {
  const result: HostCapabilities = {};
  for (const part of (text ?? "").split(",").map((item) => item.trim()).filter(Boolean)) {
    const [key, value, ...rest] = part.split("=");
    const mapped = key ? CAPABILITY_KEYS[key] : undefined;
    if (!mapped || rest.length || (value !== "true" && value !== "false")) {
      throw new CliError(`Invalid --host-capability entry "${part}". Use agent-type=<true|false> and effort=<true|false>.`);
    }
    result[mapped] = value === "true";
  }
  return result;
}

/** Declared capabilities override the adapter's verified defaults. */
export function resolveHostCapabilities(adapterId: string, declared: HostCapabilities = {}): HostCapabilities {
  return { ...(getAdapter(adapterId)?.nativeDispatch?.defaultHostCapabilities ?? {}), ...declared };
}
export function forcedModelPresent(adapterId: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const adapter = getAdapter(adapterId);
  const name = adapter?.forcedModelEnv;
  const value = name ? env[name]?.trim().toLowerCase() : undefined;
  return Boolean(value) && !["0", "false", "no", "off"].includes(value!);
}

/** Shown when a mapping is saved or listed, so a value dispatch would block is not discovered only at phase time. */
export function modelMappingWarning(adapterId: string, model: string): string | undefined {
  const aliases = getAdapter(adapterId)?.nativeDispatch?.modelAliases;
  if (!aliases || aliases.includes(model.trim())) return undefined;
  return `Warning: ${adapterId} model "${model.trim()}" cannot be used for native dispatch; routed phases will be blocked. Use one of: ${aliases.join(", ")}.`;
}
