import { input, select } from "@inquirer/prompts";
import { poimenPromptTheme, question, selection } from "../ui/prompt-theme.js";
import { SkillAddPrompts } from "./skill-commands.js";
import { SkillScope } from "./types.js";

/**
 * Interactive `poimen skill add` prompts. Scope lists Global first, then
 * Project — with no `default` set, so an empty/enter response never
 * silently picks one; the human must actively choose.
 */
export const interactiveSkillAddPrompts: SkillAddPrompts = {
  path: () => input({
    message: question("Path to the skill (a SKILL.md/Markdown file, or a directory containing one)"),
    required: true,
    theme: poimenPromptTheme,
  }),
  name: (initial) => input({
    message: question("Skill name"),
    default: initial,
    required: true,
    theme: poimenPromptTheme,
  }),
  scope: () => select<SkillScope>({
    message: selection("Select the skill scope"),
    choices: [
      { value: "global", name: "Global (available to every Poimen-configured project for this user)" },
      { value: "project", name: "Project (owned by this repository only)" },
    ],
    theme: poimenPromptTheme,
  }),
  notes: () => input({
    message: question("Optional notes to preserve alongside the skill (leave blank for none)"),
    default: "",
    theme: poimenPromptTheme,
  }),
};
