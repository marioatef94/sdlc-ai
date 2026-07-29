import { checkbox, input, select } from "@inquirer/prompts";
import { checkboxInstructions, poimenPromptTheme, question, requireSelection, selection } from "./prompt-theme.js";

export interface SetupChoice { value: string; name: string; checked?: boolean; }
export interface SetupPrompts {
  readonly navigation?: boolean;
  agents(choices: SetupChoice[]): Promise<string[]>;
  namespace(initial: string): Promise<string>;
  mode(initial: "standalone" | "workspace"): Promise<"standalone" | "workspace">;
  workspaceRole(initial: "root" | "member"): Promise<"root" | "member">;
  repoId(initial?: string): Promise<string>;
  workspaceId(initial?: string): Promise<string>;
}

export const interactiveSetupPrompts: SetupPrompts = {
  navigation: true,
  agents: (choices) => checkbox({
    message: selection("Select the AI coding agents to configure"),
    choices,
    required: true,
    validate: requireSelection,
    instructions: checkboxInstructions(),
    theme: poimenPromptTheme,
  }),
  namespace: (initial) => input({
    message: question("Namespace"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  mode: (initial) => select({ message: selection("Select the repo mode"), default: initial, choices: [
    { value: "standalone", name: "Standalone repo" },
    { value: "workspace", name: "Workspace control repo" },
  ], theme: poimenPromptTheme }),
  workspaceRole: (initial) => select({ message: selection("Select the workspace role"), default: initial, choices: [
    { value: "root", name: "Control repo" },
    { value: "member", name: "Workspace member (compatibility mode)" },
  ], theme: poimenPromptTheme }),
  repoId: (initial) => input({
    message: question("Repo ID"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  workspaceId: (initial) => input({
    message: question("Workspace ID"),
    default: initial,
    theme: poimenPromptTheme,
  }),
};
