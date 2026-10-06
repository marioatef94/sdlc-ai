import { checkbox, input, select } from "@inquirer/prompts";
import { poimenPromptTheme, question, selection } from "./prompt-theme.js";
import type { RoutePrompts } from "../commands/route-command.js";

/** Terminal implementation of the routing prompts; tests inject scripted prompts instead. */
export const interactiveRoutePrompts: RoutePrompts = {
  choose: (message, choices) => select({ message: selection(message), choices, theme: poimenPromptTheme }),
  checkbox: (message, choices, selected) => checkbox({
    message: selection(message),
    choices: choices.map((choice) => ({ ...choice, checked: selected.includes(choice.value) })),
    theme: poimenPromptTheme,
  }),
  text: (message, initial) => input({ message: question(message), default: initial, theme: poimenPromptTheme }),
};
