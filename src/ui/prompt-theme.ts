import type { Theme } from "@inquirer/core";

/** One plain, log-safe presentation contract for every Poimen prompt. */
export const poimenPromptTheme: Partial<Theme> = {
  prefix: "",
};

export function question(message: string): string {
  return `${message.replace(/[?:]\s*$/, "")}?`;
}

export function selection(message: string): string {
  return `${message.replace(/[?:]\s*$/, "")}:`;
}

export const requireSelection = (choices: readonly unknown[]): boolean | string =>
  choices.length > 0 || "Select at least one AI coding agent.";

