import { checkbox, input, select } from "@inquirer/prompts";
import { poimenPromptTheme, question, requireSelection, selection } from "./prompt-theme.js";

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
  agents: (choices) => checkbox({
    message: selection("Select one or more AI coding agents"),
    choices,
    required: true,
    validate: requireSelection,
    instructions: "↑/↓ Move  •  Space Select  •  Enter Continue",
    theme: poimenPromptTheme,
  }),
  namespace: (initial) => input({
    message: question("Framework namespace — used for generated directories, skills, and framework-facing names"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  mode: (initial) => select({ message: selection("Repo mode"), default: initial, choices: [
    { value: "standalone", name: "Standalone repo" },
    { value: "workspace", name: "Workspace control repo" },
  ], theme: poimenPromptTheme }),
  workspaceRole: (initial) => select({ message: selection("Workspace role"), default: initial, choices: [
    { value: "root", name: "Control repo" },
    { value: "member", name: "Workspace member (compatibility mode)" },
  ], theme: poimenPromptTheme }),
  repoId: (initial) => input({
    message: question("Repo ID — stable ID for this repo (lower-case kebab-case)"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  workspaceId: (initial) => input({
    message: question("Workspace ID — stable ID shared by repos in this workspace"),
    default: initial,
    theme: poimenPromptTheme,
  }),
};
