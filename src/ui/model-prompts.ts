import { confirm, input, select } from "@inquirer/prompts";
import { capabilityProfiles, type CapabilityProfile, type ModelMappingInput } from "../models/configuration.js";

export interface ModelMappingPrompts {
  agent(agents: string[]): Promise<string>;
  capability(profiles: readonly CapabilityProfile[]): Promise<CapabilityProfile>;
  model(): Promise<string>;
  verified(initial: boolean): Promise<boolean>;
  addAnother(initial: boolean): Promise<boolean>;
}

export const interactiveModelMappingPrompts: ModelMappingPrompts = {
  agent: (agents) => select({ message: "AI coding agent", choices: agents.map((value) => ({ value, name: value })) }),
  capability: (profiles) => select({ message: "Capability profile", choices: profiles.map((value) => ({ value, name: value })) }),
  model: () => input({ message: "Concrete locally available model ID", required: true }),
  verified: (initial) => confirm({ message: "Has this exact model mapping been verified locally?", default: initial }),
  addAnother: (initial) => confirm({ message: "Configure another model mapping?", default: initial }),
};

export async function collectModelMapping(agents: string[], prompts: ModelMappingPrompts): Promise<ModelMappingInput> {
  return {
    agent: await prompts.agent(agents),
    capability: await prompts.capability(capabilityProfiles),
    model: (await prompts.model()).trim(),
    verified: await prompts.verified(false),
  };
}
