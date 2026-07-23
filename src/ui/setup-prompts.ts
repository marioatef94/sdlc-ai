import { checkbox, input, select } from "@inquirer/prompts";

export interface SetupChoice { value: string; name: string; checked?: boolean; }
export interface SetupPrompts {
  agents(choices: SetupChoice[]): Promise<string[]>;
  namespace(initial: string): Promise<string>;
  mode(initial: "standalone" | "workspace"): Promise<"standalone" | "workspace">;
  workspaceRole(initial: "root" | "member"): Promise<"root" | "member">;
  repositoryId(initial?: string): Promise<string>;
  workspaceId(initial?: string): Promise<string>;
}

export const interactiveSetupPrompts: SetupPrompts = {
  agents: (choices) => checkbox({ message: "Select the AI coding agents to enable", choices }),
  namespace: (initial) => input({ message: "Framework namespace (controls generated framework-facing names)", default: initial }),
  mode: (initial) => select({ message: "Repository mode", default: initial, choices: [
    { value: "standalone", name: "Standalone repository" },
    { value: "workspace", name: "Workspace control repository" },
  ] }),
  workspaceRole: (initial) => select({ message: "Workspace role", default: initial, choices: [
    { value: "root", name: "Workspace control repository (root)" },
    { value: "member", name: "Workspace member repository" },
  ] }),
  repositoryId: (initial) => input({ message: "Repository ID", default: initial }),
  workspaceId: (initial) => input({ message: "Workspace ID", default: initial }),
};
