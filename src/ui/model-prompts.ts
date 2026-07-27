import { confirm, input, select } from "@inquirer/prompts";
import { capabilityProfiles, type CapabilityProfile, type ModelMappingInput } from "../models/configuration.js";
import { poimenPromptTheme, question, selection } from "./prompt-theme.js";

export interface ModelMappingPrompts {
  agent(agents: string[]): Promise<string>;
  capability(profiles: readonly CapabilityProfile[]): Promise<CapabilityProfile>;
  model(): Promise<string>;
  verified(initial: boolean): Promise<boolean>;
  addAnother(initial: boolean): Promise<boolean>;
}

export const interactiveModelMappingPrompts: ModelMappingPrompts = {
  agent: (agents) => select({ message: selection("Select the AI coding agent"), choices: agents.map((value) => ({ value, name: value })), theme: poimenPromptTheme }),
  capability: (profiles) => select({ message: selection("Select the capability profile"), choices: profiles.map((value) => ({ value, name: value })), theme: poimenPromptTheme }),
  model: () => input({ message: question("Locally available model ID"), required: true, theme: poimenPromptTheme }),
  verified: (initial) => confirm({ message: question("Has this exact model mapping been verified locally"), default: initial, theme: poimenPromptTheme }),
  addAnother: (initial) => confirm({ message: question("Configure another model mapping"), default: initial, theme: poimenPromptTheme }),
};

export async function collectModelMapping(agents: string[], prompts: ModelMappingPrompts): Promise<ModelMappingInput> {
  return {
    agent: await prompts.agent(agents),
    capability: await prompts.capability(capabilityProfiles),
    model: (await prompts.model()).trim(),
    verified: await prompts.verified(false),
  };
}
