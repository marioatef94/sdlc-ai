import { input, select, checkbox } from "../ui/native-prompts.js";
import { poimenPromptTheme, question, selection } from "../ui/prompt-theme.js";
import { SkillAddPrompts } from "./skill-commands.js";
import { SkillScope } from "./types.js";
import { DELIVERY_PHASES } from "./mapping.js";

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
  policy: () => select({
    message: selection("How should Poimen use this skill in this project?"),
    choices: [
      { value: "on-demand" as const, name: "Available on demand (default)" },
      { value: "suggest" as const, name: "Suggest when task conditions match" },
      { value: "unavailable" as const, name: "Require when task conditions match (unavailable: invocation cannot be verified)", disabled: true },
    ],
    theme: poimenPromptTheme,
  }) as Promise<"on-demand" | "suggest">,
  phases: () => checkbox({
    message: selection("Applicable lifecycle phases"),
    choices: DELIVERY_PHASES.map((phase) => ({ value: phase, name: phase })),
    required: true,
    theme: poimenPromptTheme,
  }),
  conditions: async () => {
    const paths = await input({ message: question("Repository path prefixes (comma-separated; blank for none)"), theme: poimenPromptTheme });
    const topics = await input({ message: question("Task topics (comma-separated; blank for none)"), theme: poimenPromptTheme });
    return { pathPrefix: paths.split(",").map((v) => v.trim()).filter(Boolean), topic: topics.split(",").map((v) => v.trim()).filter(Boolean) };
  },
};
