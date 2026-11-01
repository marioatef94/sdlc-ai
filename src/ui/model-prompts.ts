import { input, select } from "./native-prompts.js";
import { capabilityProfiles, type CapabilityProfile, type ModelMappingInput } from "../models/configuration.js";
import { poimenPromptTheme, question, selection } from "./prompt-theme.js";
import { yesNoPrompt } from "./confirmation.js";
import { assertModelIdentifier } from "../models/configuration.js";
import type { ModelCandidate } from "../models/discovery.js";

export const CUSTOM_MODEL = "__custom_model__";
export const CANCEL_MODEL = "__cancel_model__";
export type ExistingModelAction = "change" | "verify" | "remove" | "back";

export interface ModelMappingPrompts {
  readonly navigation?: boolean;
  scope?(): Promise<"global" | "project" | "__back__">;
  agent(agents: string[], initial?: string): Promise<string>;
  capability(profiles: readonly CapabilityProfile[], initial?: CapabilityProfile): Promise<CapabilityProfile>;
  model(initial?: string): Promise<string>;
  verified(initial: boolean): Promise<boolean>;
  addAnother(initial: boolean): Promise<boolean>;
  chooseModel?(candidates: readonly ModelCandidate[], initial?: string): Promise<string>;
  existing?(current: string): Promise<ExistingModelAction>;
  switchAgent?(): Promise<boolean>;
}

export const interactiveModelMappingPrompts: ModelMappingPrompts = {
  // Shared navigation now listens to the active prompt keypress stream only.
  navigation: true,
  scope: () => select({ message: selection("Where should the model mappings apply? Project mappings always override global defaults."), choices: [
    { value: "global" as const, name: "Global — all existing and future projects on this machine" },
    { value: "project" as const, name: "Current project/workspace only — overrides global defaults" },
    { value: "__back__" as const, name: "Back" },
  ], theme: poimenPromptTheme }),
  agent: (agents, initial) => select({ message: selection("Select the AI coding agent"), choices: [...agents.map((value) => ({ value, name: value })), { value: "__back__", name: "Back" }], default: initial, theme: poimenPromptTheme }),
  capability: (profiles, initial) => select({ message: selection("Select the capability profile"), choices: [...profiles.map((value) => ({ value, name: value })), { value: "__back__" as CapabilityProfile, name: "Back" }], default: initial, theme: poimenPromptTheme }),
  model: (initial) => input({ message: question("Enter model ID manually (execution unverified)"), default: initial, required: true, validate: value => { if (!value.trim()) return "Model ID cannot be blank."; try { assertModelIdentifier(value); return true; } catch { return "Enter a valid non-secret model ID without whitespace."; } }, theme: poimenPromptTheme }),
  verified: (_initial) => yesNoPrompt("Have you verified execution of this exact model locally (records your attestation)"),
  addAnother: (_initial) => yesNoPrompt("Configure another capability"),
  chooseModel: (candidates, initial) => select({
    message: selection(candidates.length ? "Select a model" : "Choose how to continue"),
    choices: [
      ...candidates.map(candidate => ({ value: candidate.id, name: `${candidate.display_name}${candidate.display_name !== candidate.id ? ` (${candidate.id})` : ""} — ${modelCandidateStatus(candidate)}` })),
      { value: CUSTOM_MODEL, name: candidates.length ? "Custom: enter model ID manually" : "Enter model ID manually (availability cannot be discovered)" },
      { value: "__back__", name: "Back" },
      { value: CANCEL_MODEL, name: "Cancel" },
    ],
    default: initial && candidates.some(candidate => candidate.id === initial) ? initial : undefined,
    theme: poimenPromptTheme,
  }),
  existing: current => select({ message: selection(`Current mapping: ${current}`), choices: [
    { value: "change" as const, name: "Change mapping" }, { value: "verify" as const, name: "Verify mapping (attest local execution)" },
    { value: "remove" as const, name: "Remove mapping" }, { value: "back" as const, name: "Back" },
  ], theme: poimenPromptTheme }),
  switchAgent: () => select({ message: selection("Next"), choices: [{ value: true, name: "Switch coding agent" }, { value: false, name: "Finish" }], default: false, theme: poimenPromptTheme }),
};

export function modelCandidateStatus(candidate: ModelCandidate): string {
  if (candidate.source === "native-agent") return "Discovered, execution unverified";
  if (candidate.source === "documented-alias") return "Documented Claude alias, availability unverified";
  const configured = candidate.verified ? "Configured, locally attested for an existing mapping" : "Configured, unverified";
  return candidate.source === "native-agent+configured" ? `Discovered; ${configured}` : configured;
}

export async function collectModelMapping(agents: string[], prompts: ModelMappingPrompts): Promise<ModelMappingInput> {
  return {
    agent: await prompts.agent(agents, undefined),
    capability: await prompts.capability(capabilityProfiles, undefined),
    model: (await prompts.model(undefined)).trim(),
    verified: await prompts.verified(false),
  };
}
