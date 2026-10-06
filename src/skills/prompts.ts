import { input, select, checkbox } from "@inquirer/prompts";
import { poimenPromptTheme, question, selection } from "../ui/prompt-theme.js";
import { SkillAddPrompts } from "./skill-commands.js";
import { SkillScope } from "./types.js";
import { DELIVERY_PHASES } from "./mapping.js";
import { customizeSkillMapping } from "../commands/route-command.js";
import { interactiveRoutePrompts } from "../ui/route-prompts.js";
import { suggestionToMapping } from "../routing/skill-routing.js";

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
  routing: () => select({
    message: selection("Recommended routing"),
    choices: [
      { value: "accept" as const, name: "Accept" },
      { value: "customize" as const, name: "Customize" },
      { value: "manual" as const, name: "Manual only" },
    ],
    theme: poimenPromptTheme,
  }),
  customize: (skillId, scope, suggestion) => customizeSkillMapping(interactiveRoutePrompts, skillId, scope, suggestionToMapping(skillId, scope, { ...suggestion, activation: suggestion.activation === "manual" ? "suggest" : suggestion.activation })),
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
