import { checkbox, input, select } from "@inquirer/prompts";

export interface SetupChoice { value: string; name: string; checked?: boolean; }
export interface SetupPrompts {
  agents(choices: SetupChoice[]): Promise<string[]>;
  namespace(initial: string): Promise<string>;
  mode(initial: "standalone" | "workspace"): Promise<"standalone" | "workspace">;
  workspaceRole(initial: "root" | "member"): Promise<"root" | "member">;
  repoId(initial?: string): Promise<string>;
  workspaceId(initial?: string): Promise<string>;
}

export const interactiveSetupPrompts: SetupPrompts = {
  agents: (choices) => checkbox({ message: "Select the AI coding agents to enable", choices }),
  namespace: (initial) => input({
    message: "Framework namespace — used for generated directories, skills, and framework-facing names",
    default: initial,
  }),
  mode: (initial) => select({ message: "Repo mode", default: initial, choices: [
    { value: "standalone", name: "Standalone repo" },
    { value: "workspace", name: "Workspace control repo" },
  ] }),
  workspaceRole: (initial) => select({ message: "Workspace role", default: initial, choices: [
    { value: "root", name: "Control repo" },
    { value: "member", name: "Workspace member (compatibility mode)" },
  ] }),
  repoId: (initial) => input({
    message: "Repo ID — stable ID for this repo (lower-case kebab-case)",
    default: initial,
  }),
  workspaceId: (initial) => input({
    message: "Workspace ID — stable ID shared by repos in this workspace",
    default: initial,
  }),
};
