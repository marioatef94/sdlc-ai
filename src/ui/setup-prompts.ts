import { checkbox, input, select } from "./native-prompts.js";
import { checkboxPromptTheme, poimenPromptTheme, question, requireSelection, selection } from "./prompt-theme.js";
import { DEFAULT_NAMESPACE_ID } from "../framework/namespace.js";

export interface SetupChoice { value: string; name: string; checked?: boolean; }
export interface SetupPrompts {
  readonly navigation?: boolean;
  /** Quick Setup (defaults) or Advanced Setup (full configuration); absent means Advanced. */
  experience?(): Promise<"quick" | "advanced">;
  agents(choices: SetupChoice[]): Promise<string[]>;
  useDefaultNamespace?(initial: boolean): Promise<boolean>;
  namespace(initial: string): Promise<string>;
  mode(initial: "standalone" | "workspace"): Promise<"standalone" | "workspace">;
  workspaceRole(initial: "root" | "member"): Promise<"root" | "member">;
  repoId(initial?: string): Promise<string>;
  workspaceId(initial?: string): Promise<string>;
}

export const interactiveSetupPrompts: SetupPrompts = {
  navigation: true,
  experience: () => select({
    message: selection("Choose a setup experience"),
    default: "quick" as const,
    choices: [
      { value: "quick" as const, name: "Quick Setup — recommended: default namespace, pick your agents and repos" },
      { value: "advanced" as const, name: "Advanced Setup — custom namespace, workspace details, integrations" },
    ],
    theme: poimenPromptTheme,
  }),
  agents: (choices) => checkbox({
    message: selection("Select the AI coding agents to configure"),
    choices,
    required: true,
    validate: requireSelection,
    theme: checkboxPromptTheme(),
  }),
  useDefaultNamespace: (initial) => select({
    message: selection(`Use the default namespace "${DEFAULT_NAMESPACE_ID}"?`),
    default: initial,
    choices: [
      { value: true, name: "Yes — recommended" },
      { value: false, name: "No, customize it" },
    ],
    theme: poimenPromptTheme,
  }),
  namespace: (initial) => input({
    message: question("Custom namespace"),
    default: initial,
    theme: poimenPromptTheme,
  }),
  mode: (initial) => select({ message: selection("How is your project organized?"), default: initial, choices: [
    { value: "standalone", name: "Standalone repository — recommended for one Git repository" },
    { value: "workspace", name: "Workspace / multi-repository project — one control repository coordinates explicitly registered repos" },
  ], theme: poimenPromptTheme }),
  // New interactive setup creates workspace control repos. Existing member-mode
  // configurations remain readable and injectable prompt adapters retain the method.
  workspaceRole: async () => "root",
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
