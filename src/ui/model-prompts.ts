import { input, select } from "@inquirer/prompts";
import { capabilityProfiles, type CapabilityProfile, type ModelMappingInput } from "../models/configuration.js";
import { poimenPromptTheme, question, selection } from "./prompt-theme.js";
import { yesNoPrompt } from "./confirmation.js";

export interface ModelMappingPrompts {
  readonly navigation?: boolean;
  agent(agents: string[], initial?: string): Promise<string>;
  capability(profiles: readonly CapabilityProfile[], initial?: CapabilityProfile): Promise<CapabilityProfile>;
  model(initial?: string): Promise<string>;
  verified(initial: boolean): Promise<boolean>;
  addAnother(initial: boolean): Promise<boolean>;
}

export const interactiveModelMappingPrompts: ModelMappingPrompts = {
  navigation: true,
  agent: (agents, initial) => select({ message: selection("Select the AI coding agent"), choices: agents.map((value) => ({ value, name: value })), default: initial, theme: poimenPromptTheme }),
  capability: (profiles, initial) => select({ message: selection("Select the capability profile"), choices: profiles.map((value) => ({ value, name: value })), default: initial, theme: poimenPromptTheme }),
  model: (initial) => input({ message: question("Locally available model ID"), default: initial, required: true, theme: poimenPromptTheme }),
  verified: (_initial) => yesNoPrompt("Has this exact model mapping been verified locally"),
  addAnother: (_initial) => yesNoPrompt("Configure another model mapping"),
};

export async function collectModelMapping(agents: string[], prompts: ModelMappingPrompts): Promise<ModelMappingInput> {
  return {
    agent: await prompts.agent(agents, undefined),
    capability: await prompts.capability(capabilityProfiles, undefined),
    model: (await prompts.model(undefined)).trim(),
    verified: await prompts.verified(false),
  };
}
